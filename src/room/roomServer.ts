import * as http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { DEFAULT_GAME_ID, getGame, roomSeatCap } from '../games/registry';
import { GameAction, GameModule, GameOptions, PersonalizeContext } from '../games/types';
import { formatJoinUrls, getLanIPv4s, DEFAULT_ROOM_PORT } from './lan';
import {
  ClientMessage,
  LobbyPlayer,
  MatchScore,
  parseClientMessage,
  ReactionKind,
  ServerMessage,
} from './protocol';
import {
  appendRoomToken,
  extractRoomTokenFromUrl,
  generateRoomToken,
  tokensEqual,
} from './urlAuth';

interface Seat {
  id: string;
  name: string;
  isHost: boolean;
  ws: WebSocket | null;
  resumeToken: string;
  connected: boolean;
}

interface Waiter {
  name: string;
  ws: WebSocket;
}

type Phase = 'lobby' | 'playing' | 'finished' | 'closed';

const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_SOCKETS = 8;
const IDLE_JOIN_MS = 5000;
const RATE_WINDOW_MS = 1000;
const RATE_MAX_MESSAGES = 20;
const DEFAULT_HEARTBEAT_MS = 15_000;
const DEFAULT_RETURN_TO_LOBBY_MS = 4000;
const DEFAULT_RECONNECT_MS = 120_000;
const DEFAULT_TURN_MS = 45_000;
const CLOSE_UNAUTHORIZED = 4001;
const CLOSE_CAPACITY = 4002;
const CLOSE_IDLE = 4003;
const CLOSE_RATE = 4004;

export interface RoomServerOptions {
  port?: number;
  /** Interface to bind (default 0.0.0.0). */
  bindHost?: string;
  /**
   * When true, the host leaving the lobby promotes another seat and the process stays up.
   * A win returns to the lobby either way.
   */
  persistent?: boolean;
  /** Preferred host in join URLs (e.g. EC2 public IP / DNS). Sole advertised host when set. */
  publicHost?: string;
  /**
   * Full public join base (`ws://` or `wss://`, optional port and path).
   * When set, this is the only advertised URL and `publicHost` is ignored.
   */
  publicUrl?: string;
  /** Shared secret embedded as `?t=` on join URLs. Generated if omitted. */
  roomToken?: string;
  /** Ping interval. `0` disables. Dead sockets are terminated after a missed pong. */
  heartbeatMs?: number;
  /** How long the winner stays on screen before the same seats return to the lobby. */
  returnToLobbyMs?: number;
  /** How long a dropped seat is held. `0` removes it immediately. */
  reconnectMs?: number;
  /** How long the current player has before the server applies a timeout. `0` disables. */
  turnMs?: number;
  /** Inbound messages allowed per socket each second. `0` disables. */
  maxMessageRate?: number;
}

export class RoomServer {
  private readonly httpServer: http.Server;
  private readonly wss: WebSocketServer;
  private readonly seats = new Map<string, Seat>();
  private readonly bySocket = new Map<WebSocket, string>();
  private readonly waiting = new Map<WebSocket, Waiter>();
  private readonly graceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly intentionalLeave = new WeakSet<WebSocket>();
  private readonly pending = new Set<WebSocket>();
  private readonly idleTimers = new Map<WebSocket, ReturnType<typeof setTimeout>>();
  private readonly rateBuckets = new Map<WebSocket, { count: number; windowStart: number }>();
  private readonly persistent: boolean;
  private readonly roomToken: string;
  private readonly heartbeatMs: number;
  private readonly returnToLobbyMs: number;
  private readonly reconnectMs: number;
  private readonly turnMs: number;
  private maxMessageRate = RATE_MAX_MESSAGES;
  private readonly alive = new WeakSet<WebSocket>();
  private phase: Phase = 'lobby';
  private selectedGameId = DEFAULT_GAME_ID;
  private lastStartOptions: GameOptions = {};
  private matchWins = new Map<string, number>();
  private matchDraws = 0;
  private matchGames = 0;
  private active: GameModule | null = null;
  private session: unknown = null;
  private nextId = 1;
  private port = 0;
  private joinUrl = '';
  private joinUrls: string[] = [];
  private disposed = false;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private returnTimer: ReturnType<typeof setTimeout> | null = null;
  private turnTimer: ReturnType<typeof setTimeout> | null = null;
  private turnDeadline: number | null = null;
  private turnToken = 0;
  /** Per-seat last reaction timestamp for a light spam throttle. */
  private lastReactAt = new Map<string, number>();

  private constructor(
    httpServer: http.Server,
    wss: WebSocketServer,
    persistent: boolean,
    roomToken: string,
    heartbeatMs: number,
    returnToLobbyMs: number,
    reconnectMs: number,
    turnMs: number
  ) {
    this.httpServer = httpServer;
    this.wss = wss;
    this.persistent = persistent;
    this.roomToken = roomToken;
    this.heartbeatMs = heartbeatMs;
    this.returnToLobbyMs = returnToLobbyMs;
    this.reconnectMs = reconnectMs;
    this.turnMs = turnMs;

    this.wss.on('connection', (ws, req) => {
      this.onConnection(ws, req);
    });
    this.startHeartbeat();
  }

  static async start(options: RoomServerOptions = {}): Promise<RoomServer> {
    const port = options.port ?? DEFAULT_ROOM_PORT;
    const bindHost = options.bindHost?.trim() || '0.0.0.0';
    const persistent = options.persistent === true;
    const roomToken = options.roomToken?.trim() || generateRoomToken();

    const httpServer = http.createServer((_req, res) => {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    });

    const wss = new WebSocketServer({ server: httpServer, maxPayload: MAX_MESSAGE_BYTES });
    // `ws` re-emits HTTP server errors here. Without a listener that emit throws
    // before the listen() rejection runs, and start() never settles.
    wss.on('error', () => undefined);

    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (err: Error): void => {
          httpServer.removeListener('error', onError);
          reject(err);
        };
        httpServer.once('error', onError);
        httpServer.listen(port, bindHost, () => {
          httpServer.removeListener('error', onError);
          resolve();
        });
      });
    } catch (err) {
      await closeListeners(wss, httpServer);
      throw err;
    }

    const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
    const returnToLobbyMs = options.returnToLobbyMs ?? DEFAULT_RETURN_TO_LOBBY_MS;
    const reconnectMs = options.reconnectMs ?? DEFAULT_RECONNECT_MS;
    const turnMs = options.turnMs ?? DEFAULT_TURN_MS;
    const room = new RoomServer(
      httpServer,
      wss,
      persistent,
      roomToken,
      heartbeatMs,
      returnToLobbyMs,
      reconnectMs,
      turnMs
    );
    room.maxMessageRate = options.maxMessageRate ?? RATE_MAX_MESSAGES;
    const addr = httpServer.address();
    room.port = typeof addr === 'object' && addr ? addr.port : port;
    room.joinUrls = advertiseJoinUrls(room.port, roomToken, options.publicUrl, options.publicHost);
    room.joinUrl = room.joinUrls[0] ?? appendRoomToken(`ws://127.0.0.1:${room.port}`, roomToken);
    return room;
  }

  getJoinUrl(): string {
    return this.joinUrl;
  }

  getJoinUrls(): string[] {
    return this.joinUrls.slice();
  }

  getPort(): number {
    return this.port;
  }

  getRoomToken(): string {
    return this.roomToken;
  }

  async dispose(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.phase = 'closed';
    this.active = null;
    this.session = null;

    this.clearReturnTimer();
    this.clearTurnClock();
    this.clearAllGrace();
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const timer of this.idleTimers.values()) {
      clearTimeout(timer);
    }
    this.idleTimers.clear();
    this.rateBuckets.clear();

    const seats = [...this.seats.values()];
    const pending = [...this.pending];
    const waiting = [...this.waiting.keys()];
    this.seats.clear();
    this.bySocket.clear();
    this.pending.clear();
    this.waiting.clear();
    for (const seat of seats) {
      this.send(seat.ws, { type: 'ended', reason: 'Host closed the room.' });
    }
    for (const ws of waiting) {
      this.send(ws, { type: 'ended', reason: 'Host closed the room.' });
    }
    const openSockets = new Set<WebSocket>([
      ...seats.flatMap((seat) => (seat.ws ? [seat.ws] : [])),
      ...pending,
      ...waiting,
      ...this.wss.clients,
    ]);
    for (const ws of openSockets) {
      ws.terminate();
    }

    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
    if (this.httpServer.listening) {
      await new Promise<void>((resolve) => {
        this.httpServer.close(() => resolve());
        this.httpServer.closeAllConnections();
      });
    }
  }

  private socketCount(): number {
    let count = this.pending.size + this.waiting.size;
    for (const seat of this.seats.values()) {
      if (seat.ws) {
        count += 1;
      }
    }
    return count;
  }

  private seatFor(ws: WebSocket): Seat | undefined {
    const id = this.bySocket.get(ws);
    if (!id) {
      return undefined;
    }
    return this.seats.get(id);
  }

  private onConnection(ws: WebSocket, req: http.IncomingMessage): void {
    if (this.disposed || this.phase === 'closed') {
      ws.close(CLOSE_UNAUTHORIZED, 'Room closed');
      return;
    }

    const provided = extractRoomTokenFromUrl(req.url ?? '/');
    if (!tokensEqual(this.roomToken, provided)) {
      ws.close(CLOSE_UNAUTHORIZED, 'Unauthorized');
      return;
    }

    if (this.socketCount() >= MAX_SOCKETS) {
      ws.close(CLOSE_CAPACITY, 'Room at capacity');
      return;
    }

    this.pending.add(ws);
    this.attachSocket(ws);
  }

  private clearIdle(ws: WebSocket): void {
    const timer = this.idleTimers.get(ws);
    if (timer) {
      clearTimeout(timer);
      this.idleTimers.delete(ws);
    }
  }

  private startHeartbeat(): void {
    if (this.heartbeatMs <= 0) {
      return;
    }
    this.heartbeatTimer = setInterval(() => {
      for (const ws of this.wss.clients) {
        if (ws.readyState !== WebSocket.OPEN) {
          continue;
        }
        if (!this.alive.has(ws)) {
          ws.terminate();
          continue;
        }
        this.alive.delete(ws);
        ws.ping();
      }
    }, this.heartbeatMs);
    this.heartbeatTimer.unref?.();
  }

  private markAlive(ws: WebSocket): void {
    this.alive.add(ws);
  }

  private clearReturnTimer(): void {
    if (this.returnTimer) {
      clearTimeout(this.returnTimer);
      this.returnTimer = null;
    }
  }

  private attachSocket(ws: WebSocket): void {
    this.markAlive(ws);
    ws.on('pong', () => {
      this.markAlive(ws);
    });
    ws.on('error', () => {
      // 'close' follows. An unhandled 'error' event would crash the extension host.
    });

    const idleTimer = setTimeout(() => {
      if (this.pending.has(ws) && !this.bySocket.has(ws) && !this.waiting.has(ws)) {
        this.send(ws, { type: 'error', reason: 'Join timed out.' });
        ws.close(CLOSE_IDLE, 'Join timed out');
      }
    }, IDLE_JOIN_MS);
    this.idleTimers.set(ws, idleTimer);

    ws.on('message', (data) => {
      this.markAlive(ws);
      if (!this.allowMessage(ws)) {
        this.send(ws, { type: 'error', reason: 'Too many messages.' });
        ws.close(CLOSE_RATE, 'Rate limited');
        return;
      }
      const text = typeof data === 'string' ? data : data.toString('utf8');
      const msg = parseClientMessage(text);
      if (!msg) {
        this.send(ws, { type: 'error', reason: 'Invalid message.' });
        return;
      }
      try {
        this.handleMessage(ws, msg);
      } catch {
        this.send(ws, { type: 'error', reason: 'Room error.' });
      }
    });

    ws.on('close', () => {
      this.clearIdle(ws);
      this.pending.delete(ws);
      this.rateBuckets.delete(ws);
      this.handleDisconnect(ws);
    });
  }

  private allowMessage(ws: WebSocket): boolean {
    if (this.maxMessageRate <= 0) {
      return true;
    }
    const now = Date.now();
    let bucket = this.rateBuckets.get(ws);
    if (!bucket || now - bucket.windowStart >= RATE_WINDOW_MS) {
      bucket = { count: 0, windowStart: now };
      this.rateBuckets.set(ws, bucket);
    }
    bucket.count += 1;
    return bucket.count <= this.maxMessageRate;
  }

  private handleMessage(ws: WebSocket, msg: ClientMessage): void {
    switch (msg.type) {
      case 'join':
        this.handleJoin(ws, msg.name);
        break;
      case 'setGame':
        this.handleSetGame(ws, msg.game);
        break;
      case 'start':
        this.handleStart(ws, msg.options ?? {});
        break;
      case 'restart':
        this.handleRestart(ws);
        break;
      case 'action':
        this.handleAction(ws, msg.action);
        break;
      case 'react':
        this.handleReact(ws, msg.kind);
        break;
      case 'leave':
        this.intentionalLeave.add(ws);
        ws.close();
        break;
      case 'resume':
        this.handleResume(ws, msg.token);
        break;
    }
  }

  private handleJoin(ws: WebSocket, name: string): void {
    if (this.phase === 'closed' || this.disposed) {
      this.send(ws, { type: 'error', reason: 'Room is closed.' });
      ws.close();
      return;
    }
    if (this.seatFor(ws) || this.waiting.has(ws)) {
      this.send(ws, { type: 'error', reason: 'Already joined.' });
      return;
    }
    if (this.phase !== 'lobby') {
      this.enqueueWaiter(ws, name);
      return;
    }
    if (this.seats.size >= this.seatLimit()) {
      this.send(ws, { type: 'error', reason: `Room is full (max ${this.seatLimit()}).` });
      ws.close();
      return;
    }

    this.clearIdle(ws);
    this.pending.delete(ws);
    this.addSeat(ws, name);
    this.broadcastLobby();
  }

  private enqueueWaiter(ws: WebSocket, name: string): void {
    if (this.seats.size + this.waiting.size >= this.seatLimit()) {
      this.send(ws, { type: 'error', reason: `Room is full (max ${this.seatLimit()}).` });
      ws.close();
      return;
    }
    this.clearIdle(ws);
    this.pending.delete(ws);
    this.waiting.set(ws, { name, ws });
    this.send(ws, { type: 'waiting', status: "You'll join when this hand ends." });
  }

  private handleResume(ws: WebSocket, token: string): void {
    const seat = [...this.seats.values()].find((item) => tokensEqual(item.resumeToken, token));
    if (!seat || seat.connected) {
      this.send(ws, { type: 'error', reason: seat ? 'Already connected.' : 'Resume expired.' });
      ws.close();
      return;
    }

    this.clearIdle(ws);
    this.pending.delete(ws);
    this.clearGrace(seat.id);
    const previous = seat.ws;
    if (previous && previous !== ws) {
      this.bySocket.delete(previous);
    }
    seat.ws = ws;
    seat.connected = true;
    this.bySocket.set(ws, seat.id);
    if (previous && previous !== ws) {
      previous.close();
    }

    if (this.phase === 'lobby') {
      this.broadcastLobby();
      return;
    }
    if (this.phase === 'playing' && this.active && this.session != null) {
      this.session = this.active.setStatus(this.session, `${seat.name} reconnected.`);
      this.broadcastGame();
      return;
    }
    if (this.phase === 'finished') {
      this.broadcastGameOver();
    }
  }

  private addSeat(ws: WebSocket, name: string): Seat {
    const seat: Seat = {
      id: `p${this.nextId++}`,
      name,
      isHost: this.seats.size === 0,
      ws,
      resumeToken: generateRoomToken(),
      connected: true,
    };
    this.seats.set(seat.id, seat);
    this.bySocket.set(ws, seat.id);
    return seat;
  }

  private handleSetGame(ws: WebSocket, gameId: string): void {
    const seat = this.seatFor(ws);
    if (!seat) {
      this.send(ws, { type: 'error', reason: 'Join first.' });
      return;
    }
    if (!seat.isHost) {
      this.send(ws, { type: 'error', reason: 'Only the host can choose the game.' });
      return;
    }
    if (this.phase !== 'lobby') {
      this.send(ws, { type: 'error', reason: 'Game already started.' });
      return;
    }
    if (!getGame(gameId)) {
      this.send(ws, {
        type: 'error',
        reason: `Unknown game "${gameId}". Restart the remote server on this Anshin build.`,
      });
      return;
    }
    this.selectedGameId = gameId;
    this.broadcastLobby();
  }

  private handleStart(ws: WebSocket, options: GameOptions = {}): void {
    const seat = this.seatFor(ws);
    if (!seat) {
      this.send(ws, { type: 'error', reason: 'Join first.' });
      return;
    }
    if (!seat.isHost) {
      this.send(ws, { type: 'error', reason: 'Only the host can start.' });
      return;
    }
    if (this.phase !== 'lobby') {
      this.send(ws, { type: 'error', reason: 'Game already started.' });
      return;
    }
    // Start may carry the lobby selection so a late setGame (common on remote RTT)
    // cannot leave selectedGameId stuck on the default Uno.
    const requested =
      typeof options.game === 'string' ? options.game.trim() : '';
    if (requested) {
      if (!getGame(requested)) {
        this.send(ws, {
          type: 'error',
          reason: `Unknown game "${requested}". Restart the remote server on this Anshin build.`,
        });
        return;
      }
      this.selectedGameId = requested;
    }
    const module = getGame(this.selectedGameId);
    if (!module) {
      this.send(ws, {
        type: 'error',
        reason: `Unknown game "${this.selectedGameId}". Restart the remote server on this Anshin build.`,
      });
      return;
    }
    const seated = [...this.seats.values()];
    const connected = seated.filter((item) => item.connected).length;
    if (seated.length < module.minPlayers || seated.length > module.maxPlayers) {
      this.send(ws, {
        type: 'error',
        reason: `${module.label} needs ${module.minPlayers}-${module.maxPlayers} players.`,
      });
      return;
    }
    if (connected < module.minPlayers) {
      this.send(ws, { type: 'error', reason: `Need at least ${module.minPlayers} players.` });
      return;
    }

    try {
      this.session = module.create(
        seated.map((item) => ({ id: item.id, name: item.name })),
        Math.random,
        options
      );
    } catch (err) {
      this.session = null;
      this.active = null;
      this.send(ws, {
        type: 'error',
        reason: err instanceof Error ? err.message : 'Could not start.',
      });
      return;
    }
    this.active = module;
    this.lastStartOptions = { ...options };
    // Starting from the lobby begins a new series; restarts keep the score.
    this.matchWins.clear();
    this.matchDraws = 0;
    this.matchGames = 0;
    this.phase = 'playing';
    this.broadcastGame();
  }

  private scoreSnapshot(): MatchScore {
    const wins: Record<string, number> = {};
    if (this.active && this.session != null) {
      for (const id of this.active.playerIds(this.session)) {
        wins[id] = this.matchWins.get(id) ?? 0;
      }
    }
    for (const [id, count] of this.matchWins) {
      wins[id] = count;
    }
    return { gamesPlayed: this.matchGames, draws: this.matchDraws, wins };
  }

  /**
   * Deal a fresh match with the same seats after a rematchable game ended.
   * Either player in the finished match may restart; marks are dealt again.
   */
  private handleRestart(ws: WebSocket): void {
    const seat = this.seatFor(ws);
    if (!seat) {
      this.send(ws, { type: 'error', reason: 'Join first.' });
      return;
    }
    if (this.phase !== 'finished' || !this.active || this.session == null) {
      this.send(ws, { type: 'error', reason: 'The game is not over yet.' });
      return;
    }
    if (!this.active.rematch) {
      this.send(ws, { type: 'error', reason: 'Restart is not available for this game.' });
      return;
    }
    const playerIds = this.active.playerIds(this.session);
    if (!playerIds.includes(seat.id)) {
      this.send(ws, { type: 'error', reason: 'Only players in the finished game can restart.' });
      return;
    }
    const participants = playerIds.map((id) => this.seats.get(id));
    if (participants.some((participant) => !participant)) {
      this.send(ws, { type: 'error', reason: 'Not enough players to restart.' });
      return;
    }
    // Restarting while an opponent is in reconnect grace would deal a game
    // that instantly ends as a forfeit win (and counts in the score) when
    // their grace expires. Wait for them to actually be back.
    if (participants.some((participant) => !participant!.connected)) {
      this.send(ws, { type: 'error', reason: 'Waiting for your opponent to reconnect.' });
      return;
    }
    try {
      this.session = this.active.create(
        participants.map((participant) => ({ id: participant!.id, name: participant!.name })),
        Math.random,
        { ...this.lastStartOptions }
      );
    } catch (err) {
      this.send(ws, {
        type: 'error',
        reason: err instanceof Error ? err.message : 'Could not restart.',
      });
      return;
    }
    this.clearReturnTimer();
    this.clearTurnClock();
    this.phase = 'playing';
    this.broadcastGame();
  }

  private handleAction(ws: WebSocket, action: GameAction): void {
    const seat = this.seatFor(ws);
    if (!seat || !this.active || this.session == null || this.phase !== 'playing') {
      this.send(ws, { type: 'error', reason: 'No active game.' });
      return;
    }
    const result = this.active.apply(this.session, seat.id, action);
    if (!result.ok) {
      this.send(ws, { type: 'error', reason: result.reason });
      return;
    }
    this.session = result.session;
    if (this.finishIfWon()) {
      return;
    }
    this.broadcastGame();
  }

  private handleReact(ws: WebSocket, kind: ReactionKind): void {
    const seat = this.seatFor(ws);
    if (!seat || this.phase !== 'playing' || this.active?.id !== 'bluff') {
      return;
    }
    const now = Date.now();
    const last = this.lastReactAt.get(seat.id) ?? 0;
    if (now - last < 1000) {
      return;
    }
    this.lastReactAt.set(seat.id, now);
    const msg: ServerMessage = {
      type: 'reaction',
      playerId: seat.id,
      playerName: seat.name,
      kind,
      at: now,
    };
    for (const other of this.seats.values()) {
      this.send(other.ws, msg);
    }
  }

  private handleDisconnect(ws: WebSocket): void {
    if (this.waiting.delete(ws)) {
      return;
    }
    if (this.disposed || this.phase === 'closed') {
      this.bySocket.delete(ws);
      return;
    }
    const seat = this.seatFor(ws);
    this.bySocket.delete(ws);
    if (!seat || seat.ws !== ws) {
      return;
    }
    seat.ws = null;
    if (!this.intentionalLeave.has(ws) && this.reconnectMs > 0) {
      seat.connected = false;
      this.armGrace(seat);
      this.announceDisconnect(seat);
      return;
    }
    this.removeSeat(seat, this.intentionalLeave.has(ws));
  }

  private announceDisconnect(seat: Seat): void {
    const text = `${seat.name} disconnected. Reconnecting…`;
    if (this.phase === 'lobby') {
      this.broadcastLobby();
      return;
    }
    if (this.active && this.session != null) {
      this.session = this.active.setStatus(this.session, text);
    }
    if (this.phase === 'playing') {
      this.broadcastGame();
      return;
    }
    if (this.phase === 'finished') {
      this.broadcastGameOver();
    }
  }

  private armGrace(seat: Seat): void {
    this.clearGrace(seat.id);
    const timer = setTimeout(() => {
      this.graceTimers.delete(seat.id);
      const current = this.seats.get(seat.id);
      if (!current || current.connected) {
        return;
      }
      this.removeSeat(current, false);
    }, this.reconnectMs);
    timer.unref?.();
    this.graceTimers.set(seat.id, timer);
  }

  private clearGrace(id: string): void {
    const timer = this.graceTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.graceTimers.delete(id);
    }
  }

  private clearAllGrace(): void {
    for (const timer of this.graceTimers.values()) {
      clearTimeout(timer);
    }
    this.graceTimers.clear();
  }

  private removeSeat(seat: Seat, intentional: boolean): void {
    this.clearGrace(seat.id);
    if (seat.ws) {
      this.bySocket.delete(seat.ws);
    }
    this.seats.delete(seat.id);

    if (this.phase === 'lobby') {
      if (seat.isHost && intentional && !this.persistent) {
        this.closeRoom('Host left the lobby.');
        return;
      }
      if (seat.isHost) {
        this.promoteHost();
      }
      this.seatWaiters();
      this.ensureHost();
      if (this.seats.size > 0) {
        this.broadcastLobby();
      }
      return;
    }

    if (this.phase === 'finished') {
      // A rematch needs every player from the finished match; once one is
      // gone, send the rest back to the lobby instead of leaving them stuck.
      const missingPlayer =
        this.active?.rematch && this.session != null
          ? this.active.playerIds(this.session).some((id) => !this.seats.has(id))
          : false;
      if (this.seats.size === 0 || missingPlayer) {
        this.returnSeatsToLobby();
      }
      return;
    }

    if (!this.active || this.session == null) {
      return;
    }
    this.session = this.active.dropPlayer(this.session, seat.id);
    if (this.active.playerIds(this.session).length === 0) {
      this.clearSession();
      this.clearTurnClock();
      this.phase = 'lobby';
      this.seatWaiters();
      this.ensureHost();
      if (this.seats.size > 0) {
        this.broadcastLobby();
      }
      return;
    }
    if (this.finishIfWon()) {
      return;
    }
    this.broadcastGame();
  }

  private matchSettled(): boolean {
    if (!this.active || this.session == null) {
      return false;
    }
    if (this.active.winner(this.session)) {
      return true;
    }
    return this.active.drawn?.(this.session) === true;
  }

  private finishIfWon(): boolean {
    if (!this.matchSettled()) {
      return false;
    }
    this.clearTurnClock();
    this.phase = 'finished';
    // Count each settled match once, when it first finishes.
    this.matchGames += 1;
    const winner = this.active?.winner(this.session);
    if (winner) {
      this.matchWins.set(winner.id, (this.matchWins.get(winner.id) ?? 0) + 1);
    } else {
      this.matchDraws += 1;
    }
    this.broadcastGameOver();
    // Rematchable games stay on the finished screen until a player
    // restarts (or everyone leaves); everyone else returns to the lobby.
    if (!this.active?.rematch) {
      this.scheduleReturnToLobby();
    }
    return true;
  }

  private seatWaiters(): void {
    while (this.waiting.size > 0 && this.seats.size < this.seatLimit()) {
      const next = this.waiting.entries().next().value as [WebSocket, Waiter] | undefined;
      if (!next) {
        return;
      }
      const [ws, waiter] = next;
      this.waiting.delete(ws);
      this.addSeat(ws, waiter.name);
    }
  }

  private ensureHost(): void {
    if ([...this.seats.values()].some((seat) => seat.isHost)) {
      return;
    }
    this.promoteHost();
  }

  private clearTurnClock(): void {
    if (this.turnTimer) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    this.turnToken += 1;
    this.turnDeadline = null;
  }

  private armTurnClock(): void {
    this.clearTurnClock();
    if (!this.active || this.session == null || this.phase !== 'playing') {
      return;
    }
    if (this.matchSettled()) {
      return;
    }

    const timed = this.turnMs > 0 && this.active.turnClock !== false;
    const maxSkips = this.active.playerIds(this.session).length;
    for (let i = 0; i < maxSkips; i++) {
      if (!this.active || this.session == null || this.phase !== 'playing') {
        return;
      }
      if (this.matchSettled()) {
        return;
      }
      const playerId = this.active.currentPlayerId(this.session);
      const seat = playerId ? this.seats.get(playerId) : undefined;
      if (seat?.connected) {
        if (!timed) {
          return;
        }
        this.turnDeadline = Date.now() + this.turnMs;
        const token = this.turnToken;
        const timer = setTimeout(() => {
          if (token !== this.turnToken) {
            return;
          }
          this.onTurnTimeout(playerId);
        }, this.turnMs);
        timer.unref?.();
        this.turnTimer = timer;
        return;
      }
      this.session = this.active.forcePassTurn(this.session);
      if (this.finishIfWon()) {
        return;
      }
    }
  }

  private onTurnTimeout(playerId: string): void {
    if (!this.active || this.session == null || this.phase !== 'playing') {
      return;
    }
    if (this.matchSettled() || this.active.currentPlayerId(this.session) !== playerId) {
      this.armTurnClock();
      return;
    }
    const seat = this.seats.get(playerId);
    if (!seat?.connected) {
      this.armTurnClock();
      return;
    }
    this.session = this.active.onTimeout(this.session, playerId, Math.random);
    if (this.finishIfWon()) {
      return;
    }
    this.broadcastGame();
  }

  private promoteHost(): void {
    let promoted: Seat | undefined;
    for (const seat of this.seats.values()) {
      if (!promoted) {
        promoted = seat;
        seat.isHost = true;
      } else {
        seat.isHost = false;
      }
    }
  }

  /** After a win, keep the same seats and show the lobby again. */
  private scheduleReturnToLobby(): void {
    this.clearReturnTimer();
    this.returnTimer = setTimeout(() => {
      this.returnTimer = null;
      if (this.disposed || this.phase !== 'finished') {
        return;
      }
      this.returnSeatsToLobby();
    }, this.returnToLobbyMs);
  }

  private returnSeatsToLobby(): void {
    this.clearTurnClock();
    this.clearSession();
    this.phase = 'lobby';
    this.seatWaiters();
    this.ensureHost();
    if (this.seats.size > 0) {
      this.broadcastLobby();
    }
  }

  /** Kick remaining seats and return to an empty lobby (HTTP/WS stay up). */
  private resetToLobby(reason: string): void {
    this.clearReturnTimer();
    this.clearTurnClock();
    this.clearAllGrace();
    this.clearSession();
    this.phase = 'lobby';
    this.endSockets(reason);
    this.seatWaiters();
    this.ensureHost();
    if (this.seats.size > 0) {
      this.broadcastLobby();
    }
  }

  private closeRoom(reason: string): void {
    if (this.persistent) {
      this.resetToLobby(reason);
      return;
    }
    this.clearReturnTimer();
    this.clearTurnClock();
    this.clearAllGrace();
    this.phase = 'closed';
    this.clearSession();
    this.endSockets(reason);
  }

  private endSockets(reason: string): void {
    const seats = [...this.seats.values()];
    const waiting = [...this.waiting.keys()];
    this.seats.clear();
    this.bySocket.clear();
    this.waiting.clear();
    for (const seat of seats) {
      this.send(seat.ws, { type: 'ended', reason });
      seat.ws?.close();
    }
    for (const ws of waiting) {
      this.send(ws, { type: 'ended', reason });
      ws.close();
    }
  }

  private broadcastLobby(): void {
    const module = getGame(this.selectedGameId);
    const connected = [...this.seats.values()].filter((seat) => seat.connected).length;
    const seated = this.seats.size;
    const players: LobbyPlayer[] = [...this.seats.values()].map((s) => ({
      id: s.id,
      name: s.name,
      isHost: s.isHost,
      connected: s.connected,
    }));
    const canStart = !!module &&
      connected >= module.minPlayers &&
      connected <= module.maxPlayers &&
      seated >= module.minPlayers &&
      seated <= module.maxPlayers;

    for (const seat of this.seats.values()) {
      const msg: ServerMessage = {
        type: 'lobby',
        players,
        joinUrl: this.joinUrl,
        joinUrls: this.joinUrls,
        canStart,
        youAreHost: seat.isHost,
        yourPlayerId: seat.id,
        game: this.selectedGameId,
        resumeToken: seat.resumeToken,
      };
      this.send(seat.ws, msg);
    }
  }

  private broadcastGame(): void {
    if (!this.active || this.session == null) {
      return;
    }
    this.armTurnClock();
    if (this.phase !== 'playing' || !this.active || this.session == null) {
      return;
    }
    const ids = new Set(this.active.playerIds(this.session));
    for (const seat of this.seats.values()) {
      if (!ids.has(seat.id)) {
        continue;
      }
      this.send(seat.ws, {
        type: 'state',
        game: this.active.id,
        state: this.active.personalize(this.session, seat.id, this.personalizeContext()),
        ...(this.active.rematch ? { score: this.scoreSnapshot() } : {}),
        resumeToken: seat.resumeToken,
      });
    }
  }

  private broadcastGameOver(): void {
    if (!this.active || this.session == null) {
      return;
    }
    if (!this.matchSettled()) {
      return;
    }
    const winner = this.active.winner(this.session);
    const ids = new Set(this.active.playerIds(this.session));
    for (const seat of this.seats.values()) {
      if (!ids.has(seat.id)) {
        continue;
      }
      this.send(seat.ws, {
        type: 'gameOver',
        game: this.active.id,
        state: this.active.personalize(this.session, seat.id, this.personalizeContext()),
        ...(this.active.rematch ? { score: this.scoreSnapshot() } : {}),
        winnerId: winner?.id ?? null,
        winnerName: winner?.name ?? null,
        resumeToken: seat.resumeToken,
      });
    }
  }

  private personalizeContext(): PersonalizeContext {
    return {
      turnDeadline: this.turnDeadline,
      connected: (id: string) => this.seats.get(id)?.connected !== false,
    };
  }

  private clearSession(): void {
    this.active = null;
    this.session = null;
    this.lastReactAt.clear();
  }

  private seatLimit(): number {
    return getGame(this.selectedGameId)?.maxPlayers ?? roomSeatCap();
  }

  private send(ws: WebSocket | null, msg: ServerMessage): void {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }
}

function advertiseJoinUrls(
  port: number,
  roomToken: string,
  publicUrl: string | undefined,
  publicHost: string | undefined
): string[] {
  const explicit = publicUrl?.trim();
  if (explicit) {
    return [appendRoomToken(explicit, roomToken)];
  }
  const host = publicHost?.trim();
  if (host) {
    return [appendRoomToken(`ws://${host}:${port}`, roomToken)];
  }
  return formatJoinUrls(port, getLanIPv4s()).map((url) => appendRoomToken(url, roomToken));
}

async function closeListeners(wss: WebSocketServer, httpServer: http.Server): Promise<void> {
  await new Promise<void>((resolve) => {
    wss.close(() => resolve());
  });
  if (!httpServer.listening) {
    return;
  }
  await new Promise<void>((resolve) => {
    httpServer.close(() => resolve());
  });
}
