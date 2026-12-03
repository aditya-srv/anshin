import assert from 'assert';
import crypto from 'crypto';
import net from 'net';
import { describe, it } from 'node:test';
import WebSocket from 'ws';
import { canPlay } from '../uno/engine';
import { PersonalizedState } from '../uno/types';
import { ServerMessage } from './protocol';
import { RoomServer } from './roomServer';

const TOKEN = 'room-token-test';

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function send(ws: WebSocket, msg: unknown): void {
  ws.send(JSON.stringify(msg));
}

function connect(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

class Inbox {
  private readonly queue: ServerMessage[] = [];
  private readonly waiters: Array<(msg: ServerMessage) => void> = [];

  constructor(ws: WebSocket) {
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString()) as ServerMessage;
      const waiter = this.waiters.shift();
      if (waiter) {
        waiter(msg);
      } else {
        this.queue.push(msg);
      }
    });
  }

  next(timeoutMs = 2000): Promise<ServerMessage> {
    const queued = this.queue.shift();
    if (queued) {
      return Promise.resolve(queued);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('message timeout')), timeoutMs);
      this.waiters.push((msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
    });
  }

  async until(type: ServerMessage['type'], timeoutMs = 2000): Promise<ServerMessage> {
    const start = Date.now();
    for (;;) {
      const left = timeoutMs - (Date.now() - start);
      if (left <= 0) {
        throw new Error(`timeout waiting for ${type}`);
      }
      const msg = await this.next(left);
      if (msg.type === type) {
        return msg;
      }
    }
  }
}

async function started(options: {
  persistent?: boolean;
  publicHost?: string;
  publicUrl?: string;
  heartbeatMs?: number;
  returnToLobbyMs?: number;
  reconnectMs?: number;
  turnMs?: number;
  port?: number;
}): Promise<RoomServer> {
  return RoomServer.start({
    port: options.port ?? 0,
    bindHost: '127.0.0.1',
    roomToken: TOKEN,
    persistent: options.persistent,
    // Default the advertised host to loopback. The listener is 127.0.0.1, so a LAN URL would not connect.
    publicHost: options.publicHost ?? (options.publicUrl ? undefined : '127.0.0.1'),
    publicUrl: options.publicUrl,
    heartbeatMs: options.heartbeatMs ?? 0,
    returnToLobbyMs: options.returnToLobbyMs,
    reconnectMs: options.reconnectMs ?? 0,
    turnMs: options.turnMs ?? 0,
    // A scripted hand can send more than the human rate cap in one second.
    maxMessageRate: 0,
  });
}

function unoState(msg: ServerMessage): PersonalizedState {
  if (msg.type !== 'state' && msg.type !== 'gameOver') {
    throw new Error(`expected a hand snapshot, got ${msg.type}`);
  }
  return msg.state as PersonalizedState;
}

function openSilentSocket(port: number, token: string): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const socket = net.connect({ host: '127.0.0.1', port }, () => {
      socket.write(
        `GET /?t=${token} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${port}\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${key}\r\n` +
          `Sec-WebSocket-Version: 13\r\n` +
          `\r\n`
      );
    });
    const onData = (): void => {
      socket.off('data', onData);
      resolve(socket);
    };
    socket.on('data', onData);
    socket.once('error', reject);
  });
}

describe('RoomServer', () => {
  it('closes a wrong token with 4001', async () => {
    const server = await started({});
    try {
      const ws = new WebSocket(`ws://127.0.0.1:${server.getPort()}/?t=wrong`);
      ws.on('error', () => undefined);
      const closed = await new Promise<{ code: number; reason: string }>((resolve) => {
        ws.once('close', (code, reason) => {
          resolve({ code, reason: reason.toString() });
        });
      });
      assert.strictEqual(closed.code, 4001);
      assert.strictEqual(closed.reason, 'Unauthorized');
    } finally {
      await server.dispose();
    }
  });

  it('rejects when the port is already in use', async () => {
    const first = await started({});
    try {
      await assert.rejects(
        () =>
          withTimeout(
            RoomServer.start({
              port: first.getPort(),
              bindHost: '127.0.0.1',
              roomToken: TOKEN,
              heartbeatMs: 0,
            }),
            2000
          ),
        (err: unknown) => {
          assert.strictEqual((err as NodeJS.ErrnoException).code, 'EADDRINUSE');
          return true;
        }
      );
    } finally {
      await first.dispose();
    }
  });

  it('dispose finishes while a socket has not joined', async () => {
    const server = await started({});
    const ws = await connect(server.getJoinUrl());
    ws.on('error', () => undefined);
    const closed = new Promise<void>((resolve) => {
      if (ws.readyState === WebSocket.CLOSED) {
        resolve();
        return;
      }
      ws.once('close', () => resolve());
    });
    try {
      await withTimeout(server.dispose(), 2000);
      await withTimeout(closed, 2000);
      assert.notStrictEqual(ws.readyState, WebSocket.OPEN);
    } finally {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.terminate();
      }
    }
  });

  it('advertises only the public host or public URL', async () => {
    const byHost = await started({ publicHost: '203.0.113.10' });
    try {
      const urls = byHost.getJoinUrls();
      assert.strictEqual(urls.length, 1);
      assert.match(urls[0], /^ws:\/\/203\.0\.113\.10:\d+\/\?t=room-token-test$/);
    } finally {
      await byHost.dispose();
    }

    const byUrl = await started({ publicUrl: 'wss://uno.example.com/room', publicHost: '203.0.113.10' });
    try {
      const urls = byUrl.getJoinUrls();
      assert.deepStrictEqual(urls, ['wss://uno.example.com/room?t=room-token-test']);
    } finally {
      await byUrl.dispose();
    }
  });

  it('terminates a socket that never answers a ping', async () => {
    const server = await started({ heartbeatMs: 40 });
    try {
      const socket = await openSilentSocket(server.getPort(), TOKEN);
      await withTimeout(
        new Promise<void>((resolve) => {
          socket.once('close', () => resolve());
          socket.once('error', () => resolve());
        }),
        2000
      );
    } finally {
      await server.dispose();
    }
  });

  it('promotes another seat when the persistent host leaves the lobby', async () => {
    const server = await started({ persistent: true });
    try {
      const host = await connect(server.getJoinUrl());
      const guest = await connect(server.getJoinUrl());
      const hostBox = new Inbox(host);
      const guestBox = new Inbox(guest);
      send(host, { type: 'join', name: 'Ada' });
      const first = await hostBox.until('lobby');
      assert.strictEqual(first.type, 'lobby');
      if (first.type === 'lobby') {
        assert.strictEqual(first.youAreHost, true);
      }
      send(guest, { type: 'join', name: 'Bea' });
      const both = await hostBox.until('lobby');
      assert.strictEqual(both.type, 'lobby');
      if (both.type === 'lobby') {
        assert.strictEqual(both.players.length, 2);
      }
      await guestBox.until('lobby');
      send(host, { type: 'leave' });
      const promoted = await guestBox.until('lobby');
      assert.strictEqual(promoted.type, 'lobby');
      if (promoted.type === 'lobby') {
        assert.strictEqual(promoted.youAreHost, true);
        assert.strictEqual(promoted.players.length, 1);
        assert.strictEqual(promoted.players[0].name, 'Bea');
      }
      guest.close();
    } finally {
      await server.dispose();
    }
  });

  it('shows the winner then returns the same seats to the persistent lobby', async () => {
    const server = await started({ persistent: true, returnToLobbyMs: 30 });
    let host: WebSocket | undefined;
    let guest: WebSocket | undefined;
    try {
      host = await connect(server.getJoinUrl());
      guest = await connect(server.getJoinUrl());
      host.on('error', () => undefined);
      guest.on('error', () => undefined);
      const hostBox = new Inbox(host);
      const guestBox = new Inbox(guest);
      send(host, { type: 'join', name: 'Ada' });
      await hostBox.until('lobby');
      send(guest, { type: 'join', name: 'Bea' });
      await hostBox.until('lobby');
      await guestBox.until('lobby');
      send(host, { type: 'start', options: { guaranteeSpecial: false, cardsPerPlayer: 1 } });

      let [left, right] = await Promise.all([hostBox.next(), guestBox.next()]);
      let winnerName = '';
      for (let step = 0; step < 400; step++) {
        if (left.type === 'gameOver' || right.type === 'gameOver') {
          const over = left.type === 'gameOver' ? left : right;
          assert.strictEqual(over.type, 'gameOver');
          if (over.type === 'gameOver') {
            winnerName = over.winnerName ?? '';
          }
          break;
        }
        if (left.type !== 'state' || right.type !== 'state') {
          const reason = left.type === 'error' ? left.reason : right.type === 'error' ? right.reason : left.type;
          throw new Error(`unexpected message: ${reason}`);
        }
        const leftState = unoState(left);
        const rightState = unoState(right);
        const state = leftState.currentPlayerId === leftState.yourPlayerId ? leftState : rightState;
        const ws = leftState.currentPlayerId === leftState.yourPlayerId ? host : guest;
        if (state.awaitingWildColor) {
          send(ws, { type: 'action', action: { type: 'chooseColor', color: 'red' } });
        } else {
          const card = state.hand.find((item) => canPlay(item, state.discard, state.currentColor));
          if (card && (card.value === 'wild' || card.value === 'wild4')) {
            send(ws, { type: 'action', action: { type: 'play', cardId: card.id, wildColor: 'red' } });
          } else if (card) {
            send(ws, { type: 'action', action: { type: 'play', cardId: card.id } });
          } else {
            send(ws, { type: 'action', action: { type: 'draw' } });
          }
        }
        [left, right] = await Promise.all([hostBox.next(), guestBox.next()]);
      }
      if (!winnerName && (left.type === 'gameOver' || right.type === 'gameOver')) {
        const over = left.type === 'gameOver' ? left : right;
        if (over.type === 'gameOver') {
          winnerName = over.winnerName ?? '';
        }
      }
      assert.ok(winnerName, 'game did not finish');

      const lobby = await hostBox.until('lobby', 2000);
      assert.strictEqual(lobby.type, 'lobby');
      if (lobby.type === 'lobby') {
        assert.strictEqual(lobby.players.length, 2);
      }
      assert.strictEqual(host.readyState, WebSocket.OPEN);
      assert.strictEqual(guest.readyState, WebSocket.OPEN);
    } finally {
      host?.close();
      guest?.close();
      await server.dispose();
    }
  });

  it('resumes the same player after a dropped socket', async () => {
    const server = await started({ persistent: true, reconnectMs: 400 });
    const host = await connect(server.getJoinUrl());
    const guest = await connect(server.getJoinUrl());
    try {
      const hostBox = new Inbox(host);
      const guestBox = new Inbox(guest);
      send(host, { type: 'join', name: 'Ada' });
      await hostBox.until('lobby');
      send(guest, { type: 'join', name: 'Bea' });
      const joined = await guestBox.until('lobby');
      assert.strictEqual(joined.type, 'lobby');
      const token = joined.type === 'lobby' ? joined.resumeToken ?? '' : '';
      const playerId = joined.type === 'lobby' ? joined.yourPlayerId : '';
      assert.ok(token);
      send(host, { type: 'start', options: { guaranteeSpecial: false, cardsPerPlayer: 1 } });
      await hostBox.until('state');
      const before = await guestBox.until('state');
      assert.strictEqual(before.type, 'state');
      const handIds = before.type === 'state' ? unoState(before).hand.map((card) => card.id) : [];
      guest.close();
      const away = await hostBox.until('state');
      assert.strictEqual(away.type, 'state');
      if (away.type === 'state') {
        assert.strictEqual(unoState(away).opponents[0]?.connected, false);
      }

      const again = await connect(server.getJoinUrl());
      const againBox = new Inbox(again);
      send(again, { type: 'resume', token });
      const restored = await againBox.until('state');
      assert.strictEqual(restored.type, 'state');
      if (restored.type === 'state') {
        assert.strictEqual(unoState(restored).yourPlayerId, playerId);
        assert.deepStrictEqual(unoState(restored).hand.map((card) => card.id), handIds);
      }
      again.close();
    } finally {
      host.close();
      guest.close();
      await server.dispose();
    }
  });

  it('drops a seat when the grace period ends and continues with two players', async () => {
    const server = await started({ persistent: true, reconnectMs: 40 });
    const sockets = await Promise.all([connect(server.getJoinUrl()), connect(server.getJoinUrl()), connect(server.getJoinUrl())]);
    try {
      const boxes = sockets.map((ws) => new Inbox(ws));
      send(sockets[0], { type: 'join', name: 'Ada' });
      await boxes[0].until('lobby');
      send(sockets[1], { type: 'join', name: 'Bea' });
      await boxes[0].until('lobby');
      send(sockets[2], { type: 'join', name: 'Cy' });
      await boxes[0].until('lobby');
      send(sockets[0], { type: 'start', options: { guaranteeSpecial: false, cardsPerPlayer: 1 } });
      await boxes[0].until('state');
      sockets[2].close();
      let players = 3;
      const deadline = Date.now() + 1000;
      while (players > 2 && Date.now() < deadline) {
        const msg = await boxes[0].until('state', 1000);
        if (msg.type === 'state') {
          players = unoState(msg).playerCount;
        }
      }
      assert.strictEqual(players, 2);
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('awards the hand when grace leaves a single player', async () => {
    const server = await started({ persistent: true, reconnectMs: 40 });
    const host = await connect(server.getJoinUrl());
    const guest = await connect(server.getJoinUrl());
    try {
      const hostBox = new Inbox(host);
      const guestBox = new Inbox(guest);
      send(host, { type: 'join', name: 'Ada' });
      await hostBox.until('lobby');
      send(guest, { type: 'join', name: 'Bea' });
      await guestBox.until('lobby');
      send(host, { type: 'start', options: { guaranteeSpecial: false, cardsPerPlayer: 1 } });
      await hostBox.until('state');
      guest.close();
      const over = await hostBox.until('gameOver', 1000);
      assert.strictEqual(over.type, 'gameOver');
      if (over.type === 'gameOver') {
        assert.strictEqual(over.winnerName, 'Ada');
      }
    } finally {
      host.close();
      guest.close();
      await server.dispose();
    }
  });

  it('removes a seat immediately on leave', async () => {
    const server = await started({ persistent: true, reconnectMs: 500 });
    const host = await connect(server.getJoinUrl());
    const guest = await connect(server.getJoinUrl());
    try {
      const hostBox = new Inbox(host);
      const guestBox = new Inbox(guest);
      send(host, { type: 'join', name: 'Ada' });
      await hostBox.until('lobby');
      send(guest, { type: 'join', name: 'Bea' });
      await guestBox.until('lobby');
      const startedAt = Date.now();
      send(host, { type: 'leave' });
      const promoted = await guestBox.until('lobby');
      assert.ok(Date.now() - startedAt < 400);
      assert.strictEqual(promoted.type, 'lobby');
      if (promoted.type === 'lobby') {
        assert.strictEqual(promoted.youAreHost, true);
        assert.strictEqual(promoted.players.length, 1);
      }
    } finally {
      host.close();
      guest.close();
      await server.dispose();
    }
  });

  it('draws for a player when the turn clock expires', async () => {
    const server = await started({ persistent: true, turnMs: 40 });
    const host = await connect(server.getJoinUrl());
    const guest = await connect(server.getJoinUrl());
    try {
      const hostBox = new Inbox(host);
      const guestBox = new Inbox(guest);
      send(host, { type: 'join', name: 'Ada' });
      await hostBox.until('lobby');
      send(guest, { type: 'join', name: 'Bea' });
      await guestBox.until('lobby');
      send(host, { type: 'start', options: { guaranteeSpecial: false, cardsPerPlayer: 1 } });
      let timedOut = false;
      const deadline = Date.now() + 1000;
      while (!timedOut && Date.now() < deadline) {
        const msg = await hostBox.next(1000);
        if (msg.type === 'state' && unoState(msg).status.includes('timed out')) {
          timedOut = true;
        }
      }
      assert.strictEqual(timedOut, true);
    } finally {
      host.close();
      guest.close();
      await server.dispose();
    }
  });

  it('seats a mid-game join when the hand ends', async () => {
    const server = await started({ persistent: true, returnToLobbyMs: 30 });
    const host = await connect(server.getJoinUrl());
    const guest = await connect(server.getJoinUrl());
    const late = await connect(server.getJoinUrl());
    try {
      const hostBox = new Inbox(host);
      const guestBox = new Inbox(guest);
      const lateBox = new Inbox(late);
      send(host, { type: 'join', name: 'Ada' });
      await hostBox.until('lobby');
      send(guest, { type: 'join', name: 'Bea' });
      await hostBox.until('lobby');
      await guestBox.until('lobby');
      send(host, { type: 'start', options: { guaranteeSpecial: false, cardsPerPlayer: 1 } });
      let [left, right] = await Promise.all([hostBox.next(), guestBox.next()]);
      send(late, { type: 'join', name: 'Cy' });
      const waiting = await lateBox.until('waiting');
      assert.strictEqual(waiting.type, 'waiting');

      let finished = left.type === 'gameOver' || right.type === 'gameOver';
      for (let step = 0; step < 400 && !finished; step++) {
        if (left.type !== 'state' || right.type !== 'state') {
          throw new Error('unexpected message before the hand ended');
        }
        const leftState = unoState(left);
        const rightState = unoState(right);
        const state = leftState.currentPlayerId === leftState.yourPlayerId ? leftState : rightState;
        const ws = leftState.currentPlayerId === leftState.yourPlayerId ? host : guest;
        if (state.awaitingWildColor) {
          send(ws, { type: 'action', action: { type: 'chooseColor', color: 'red' } });
        } else {
          const card = state.hand.find((item) => canPlay(item, state.discard, state.currentColor));
          if (card && (card.value === 'wild' || card.value === 'wild4')) {
            send(ws, { type: 'action', action: { type: 'play', cardId: card.id, wildColor: 'red' } });
          } else if (card) {
            send(ws, { type: 'action', action: { type: 'play', cardId: card.id } });
          } else {
            send(ws, { type: 'action', action: { type: 'draw' } });
          }
        }
        [left, right] = await Promise.all([hostBox.next(), guestBox.next()]);
        finished = left.type === 'gameOver' || right.type === 'gameOver';
      }
      assert.strictEqual(finished, true);
      const seated = await lateBox.until('lobby', 2000);
      assert.strictEqual(seated.type, 'lobby');
      if (seated.type === 'lobby') {
        assert.strictEqual(seated.players.length, 3);
        assert.ok(seated.players.some((player) => player.name === 'Cy'));
      }
    } finally {
      host.close();
      guest.close();
      late.close();
      await server.dispose();
    }
  });

  it('returns a non-persistent room to the lobby and seats a late join', async () => {
    const server = await started({ persistent: false, returnToLobbyMs: 30 });
    const host = await connect(server.getJoinUrl());
    const guest = await connect(server.getJoinUrl());
    const late = await connect(server.getJoinUrl());
    try {
      const hostBox = new Inbox(host);
      const guestBox = new Inbox(guest);
      const lateBox = new Inbox(late);
      send(host, { type: 'join', name: 'Ada' });
      await hostBox.until('lobby');
      send(guest, { type: 'join', name: 'Bea' });
      await hostBox.until('lobby');
      await guestBox.until('lobby');
      send(host, { type: 'start', options: { guaranteeSpecial: false, cardsPerPlayer: 1 } });
      let [left, right] = await Promise.all([hostBox.next(), guestBox.next()]);
      send(late, { type: 'join', name: 'Cy' });
      const waiting = await lateBox.until('waiting');
      assert.strictEqual(waiting.type, 'waiting');

      let finished = left.type === 'gameOver' || right.type === 'gameOver';
      for (let step = 0; step < 400 && !finished; step++) {
        if (left.type !== 'state' || right.type !== 'state') {
          throw new Error('unexpected message before the hand ended');
        }
        const leftState = unoState(left);
        const rightState = unoState(right);
        const state = leftState.currentPlayerId === leftState.yourPlayerId ? leftState : rightState;
        const ws = leftState.currentPlayerId === leftState.yourPlayerId ? host : guest;
        if (state.awaitingWildColor) {
          send(ws, { type: 'action', action: { type: 'chooseColor', color: 'red' } });
        } else {
          const card = state.hand.find((item) => canPlay(item, state.discard, state.currentColor));
          if (card && (card.value === 'wild' || card.value === 'wild4')) {
            send(ws, { type: 'action', action: { type: 'play', cardId: card.id, wildColor: 'red' } });
          } else if (card) {
            send(ws, { type: 'action', action: { type: 'play', cardId: card.id } });
          } else {
            send(ws, { type: 'action', action: { type: 'draw' } });
          }
        }
        [left, right] = await Promise.all([hostBox.next(), guestBox.next()]);
        finished = left.type === 'gameOver' || right.type === 'gameOver';
      }
      assert.strictEqual(finished, true);
      const lobby = await hostBox.until('lobby', 2000);
      assert.strictEqual(lobby.type, 'lobby');
      if (lobby.type === 'lobby') {
        assert.deepStrictEqual(
          lobby.players.map((player) => player.name).sort(),
          ['Ada', 'Bea', 'Cy']
        );
      }
      assert.strictEqual(host.readyState, WebSocket.OPEN);
      assert.strictEqual(guest.readyState, WebSocket.OPEN);
    } finally {
      host.close();
      guest.close();
      late.close();
      await server.dispose();
    }
  });

  it('follows the selected game when the host starts', async () => {
    const server = await started({ persistent: true });
    const sockets = await Promise.all(
      ['Ada', 'Bea', 'Cy', 'Dee', 'Eve'].map(() => connect(server.getJoinUrl()))
    );
    try {
      const boxes = sockets.map((ws) => new Inbox(ws));
      for (let i = 0; i < sockets.length; i++) {
        send(sockets[i], { type: 'join', name: ['Ada', 'Bea', 'Cy', 'Dee', 'Eve'][i] });
        await boxes[0].until('lobby');
      }
      send(sockets[1], { type: 'setGame', game: 'ludo' });
      const denied = await boxes[1].until('error');
      assert.strictEqual(denied.type, 'error');

      send(sockets[0], { type: 'setGame', game: 'ludo' });
      const full = await boxes[0].until('lobby');
      assert.strictEqual(full.type, 'lobby');
      if (full.type === 'lobby') {
        assert.strictEqual(full.game, 'ludo');
        assert.strictEqual(full.canStart, false);
      }
      send(sockets[0], { type: 'start' });
      const rejected = await boxes[0].until('error');
      assert.strictEqual(rejected.type, 'error');
      if (rejected.type === 'error') {
        assert.match(rejected.reason, /Ludo needs 2-4/);
      }

      sockets[4].close();
      sockets[3].close();
      let trimmed = await boxes[0].until('lobby');
      const deadline = Date.now() + 1000;
      while (trimmed.type === 'lobby' && trimmed.players.length > 3 && Date.now() < deadline) {
        trimmed = await boxes[0].until('lobby');
      }
      assert.strictEqual(trimmed.type, 'lobby');
      if (trimmed.type === 'lobby') {
        assert.strictEqual(trimmed.game, 'ludo');
        assert.strictEqual(trimmed.players.length, 3);
        assert.strictEqual(trimmed.canStart, true);
      }
      send(sockets[0], { type: 'start' });
      const startedHand = await boxes[0].until('state');
      assert.strictEqual(startedHand.type, 'state');
      if (startedHand.type === 'state') {
        assert.strictEqual(startedHand.game, 'ludo');
        const state = startedHand.state as { awaiting: string; currentPlayerId: string };
        assert.strictEqual(state.awaiting, 'roll');
        send(sockets[0], { type: 'action', action: { type: 'roll' } });
      }
      const after = await boxes[0].until('state');
      assert.strictEqual(after.type, 'state');
      if (after.type === 'state') {
        const state = after.state as { dice: number | null; awaiting: string };
        // Yard-only: a 6 opens move with dice kept; 1–5 passes and clears dice.
        assert.ok(
          (state.awaiting === 'move' && state.dice === 6) ||
            (state.awaiting === 'roll' && state.dice === null)
        );
      }
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('starts Bluff from the start payload without a prior setGame', async () => {
    const server = await started({ persistent: true });
    const sockets = await Promise.all([
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
    ]);
    try {
      const boxes = sockets.map((ws) => new Inbox(ws));
      send(sockets[0], { type: 'join', name: 'Ada' });
      await boxes[0].until('lobby');
      send(sockets[1], { type: 'join', name: 'Bea' });
      await boxes[0].until('lobby');

      send(sockets[0], { type: 'start', options: { game: 'bluff' } });
      const startedHand = await boxes[0].until('state');
      assert.strictEqual(startedHand.type, 'state');
      if (startedHand.type === 'state') {
        assert.strictEqual(startedHand.game, 'bluff');
        const state = startedHand.state as {
          canChallenge: boolean;
          discardCount: number;
          hand: unknown[];
        };
        assert.strictEqual(typeof state.canChallenge, 'boolean');
        assert.strictEqual(state.discardCount, 0);
        assert.ok(Array.isArray(state.hand));
        assert.ok(state.hand.length > 0);
      }
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('starts Bluff with two decks when deckCount is 2', async () => {
    const server = await started({ persistent: true });
    const sockets = await Promise.all([
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
    ]);
    try {
      const boxes = sockets.map((ws) => new Inbox(ws));
      send(sockets[0], { type: 'join', name: 'Ada' });
      await boxes[0].until('lobby');
      send(sockets[1], { type: 'join', name: 'Bea' });
      await boxes[0].until('lobby');

      send(sockets[0], { type: 'start', options: { game: 'bluff', deckCount: 2 } });
      const startedHand = await boxes[0].until('state');
      assert.strictEqual(startedHand.type, 'state');
      if (startedHand.type === 'state') {
        assert.strictEqual(startedHand.game, 'bluff');
        const state = startedHand.state as { hand: unknown[]; opponents: { cardCount: number }[] };
        assert.strictEqual(state.hand.length + state.opponents[0].cardCount, 108);
      }
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('fans out table reactions during an active Bluff game', async () => {
    const server = await started({ persistent: true });
    const sockets = await Promise.all([
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
    ]);
    try {
      const boxes = sockets.map((ws) => new Inbox(ws));
      send(sockets[0], { type: 'join', name: 'Ada' });
      await boxes[0].until('lobby');
      send(sockets[1], { type: 'join', name: 'Bea' });
      await boxes[0].until('lobby');

      send(sockets[0], { type: 'start', options: { game: 'bluff' } });
      await boxes[0].until('state');
      await boxes[1].until('state');

      send(sockets[0], { type: 'react', kind: 'nice' });
      const a = await boxes[0].until('reaction');
      const b = await boxes[1].until('reaction');
      assert.strictEqual(a.type, 'reaction');
      assert.strictEqual(b.type, 'reaction');
      if (a.type === 'reaction' && b.type === 'reaction') {
        assert.strictEqual(a.kind, 'nice');
        assert.strictEqual(b.kind, 'nice');
        assert.strictEqual(a.playerName, 'Ada');
        assert.strictEqual(b.playerName, 'Ada');
      }
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('ignores table reactions when the active game is not Bluff', async () => {
    const server = await started({ persistent: true, turnMs: 5_000 });
    const sockets = await Promise.all([
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
    ]);
    try {
      const boxes = sockets.map((ws) => new Inbox(ws));
      send(sockets[0], { type: 'join', name: 'Ada' });
      await boxes[0].until('lobby');
      send(sockets[1], { type: 'join', name: 'Bea' });
      await boxes[0].until('lobby');

      send(sockets[0], { type: 'start', options: { game: 'uno' } });
      await boxes[0].until('state');
      await boxes[1].until('state');

      send(sockets[0], { type: 'react', kind: 'laugh' });
      await assert.rejects(boxes[0].until('reaction', 200), /timeout/);
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('force-passes the current Bluff seat when the turn clock expires', async () => {
    const server = await started({ persistent: true, turnMs: 40 });
    const sockets = await Promise.all([
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
    ]);
    try {
      const boxes = sockets.map((ws) => new Inbox(ws));
      send(sockets[0], { type: 'join', name: 'Ada' });
      const lobby0 = await boxes[0].until('lobby');
      assert.strictEqual(lobby0.type, 'lobby');
      send(sockets[1], { type: 'join', name: 'Bea' });
      await boxes[0].until('lobby');

      send(sockets[0], { type: 'start', options: { game: 'bluff' } });
      const first = await boxes[0].until('state');
      assert.strictEqual(first.type, 'state');
      if (first.type !== 'state') {
        return;
      }
      const before = first.state as {
        currentPlayerId: string;
        yourPlayerId: string;
        turnDeadline: number | null;
      };
      assert.ok(typeof before.turnDeadline === 'number');

      const timed = await boxes[0].until('state', 2000);
      assert.strictEqual(timed.type, 'state');
      if (timed.type !== 'state') {
        return;
      }
      const after = timed.state as { currentPlayerId: string; status: string };
      assert.notStrictEqual(after.currentPlayerId, before.currentPlayerId);
      assert.match(after.status, /timed out|passed|turn/i);
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('skips a disconnected current seat and arms the next connected turn', async () => {
    const server = await started({ persistent: true, reconnectMs: 500, turnMs: 5_000 });
    const sockets = await Promise.all([
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
    ]);
    try {
      const boxes = sockets.map((ws) => new Inbox(ws));
      send(sockets[0], { type: 'join', name: 'Ada' });
      const lobby0 = await boxes[0].until('lobby');
      assert.strictEqual(lobby0.type, 'lobby');
      const hostId = lobby0.type === 'lobby' ? lobby0.yourPlayerId : '';
      send(sockets[1], { type: 'join', name: 'Bea' });
      await boxes[0].until('lobby');
      send(sockets[2], { type: 'join', name: 'Cy' });
      await boxes[0].until('lobby');
      send(sockets[0], { type: 'setGame', game: 'ludo' });
      await boxes[0].until('lobby');
      send(sockets[0], { type: 'start' });
      const startedHand = await boxes[1].until('state');
      assert.strictEqual(startedHand.type, 'state');
      sockets[0].close();
      const after = await boxes[1].until('state');
      assert.strictEqual(after.type, 'state');
      if (after.type === 'state') {
        const state = after.state as {
          currentPlayerId: string;
          turnDeadline: number | null;
          yourPlayerId: string;
        };
        assert.notStrictEqual(state.currentPlayerId, hostId);
        assert.ok(typeof state.turnDeadline === 'number');
        assert.ok((state.turnDeadline ?? 0) > Date.now());
      }
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('keeps the hand playable after the current player leaves mid-game', async () => {
    const server = await started({ persistent: true, turnMs: 5_000 });
    const sockets = await Promise.all([
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
    ]);
    try {
      const boxes = sockets.map((ws) => new Inbox(ws));
      send(sockets[0], { type: 'join', name: 'Ada' });
      await boxes[0].until('lobby');
      send(sockets[1], { type: 'join', name: 'Bea' });
      await boxes[0].until('lobby');
      send(sockets[2], { type: 'join', name: 'Cy' });
      await boxes[0].until('lobby');
      send(sockets[0], { type: 'setGame', game: 'ludo' });
      await boxes[0].until('lobby');
      send(sockets[0], { type: 'start' });
      await boxes[1].until('state');
      send(sockets[0], { type: 'leave' });
      const after = await boxes[1].until('state');
      assert.strictEqual(after.type, 'state');
      if (after.type === 'state') {
        const state = after.state as {
          awaiting: string;
          currentPlayerId: string;
          yourPlayerId: string;
          turnDeadline: number | null;
          players: { id: string }[];
        };
        assert.strictEqual(state.players.length, 2);
        assert.strictEqual(state.awaiting, 'roll');
        assert.ok(typeof state.turnDeadline === 'number');
        if (state.currentPlayerId === state.yourPlayerId) {
          send(sockets[1], { type: 'action', action: { type: 'roll' } });
          const rolled = await boxes[1].until('state');
          assert.strictEqual(rolled.type, 'state');
        }
      }
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('plays Classic Tic Tac Toe to a win and supports draws', async () => {
    const server = await started({ persistent: true, returnToLobbyMs: 50 });
    const sockets = await Promise.all([
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
    ]);
    try {
      const hostBox = new Inbox(sockets[0]);
      const guestBox = new Inbox(sockets[1]);
      send(sockets[0], { type: 'join', name: 'Ada' });
      await hostBox.until('lobby');
      send(sockets[1], { type: 'join', name: 'Bea' });
      await hostBox.until('lobby');

      send(sockets[0], { type: 'setGame', game: 'tictactoe' });
      await hostBox.until('lobby');
      send(sockets[0], { type: 'start', options: { game: 'tictactoe', variant: 'classic' } });

      const first = await hostBox.until('state');
      assert.strictEqual(first.type, 'state');
      if (first.type !== 'state') {
        return;
      }
      assert.strictEqual(first.game, 'tictactoe');
      const startState = first.state as {
        yourPlayerId: string;
        currentPlayerId: string;
        yourMark: string;
        board: (string | null)[];
      };
      assert.strictEqual(startState.board.length, 9);

      // Force a quick X win on the top row by driving whichever seat is X.
      const hostState = startState;
      await guestBox.until('state');
      const xIsHost = hostState.yourMark === 'X';
      const xBox = xIsHost ? hostBox : guestBox;
      const oBox = xIsHost ? guestBox : hostBox;
      const xWs = xIsHost ? sockets[0] : sockets[1];
      const oWs = xIsHost ? sockets[1] : sockets[0];

      send(xWs, { type: 'action', action: { type: 'place', cell: 0 } });
      await Promise.all([xBox.until('state'), oBox.until('state')]);
      send(oWs, { type: 'action', action: { type: 'place', cell: 3 } });
      await Promise.all([xBox.until('state'), oBox.until('state')]);
      send(xWs, { type: 'action', action: { type: 'place', cell: 1 } });
      await Promise.all([xBox.until('state'), oBox.until('state')]);
      send(oWs, { type: 'action', action: { type: 'place', cell: 4 } });
      await Promise.all([xBox.until('state'), oBox.until('state')]);
      send(xWs, { type: 'action', action: { type: 'place', cell: 2 } });

      const over = await xBox.until('gameOver');
      assert.strictEqual(over.type, 'gameOver');
      if (over.type === 'gameOver') {
        assert.ok(over.winnerName);
        assert.strictEqual(over.game, 'tictactoe');
        const state = over.state as { winningLine: number[] | null; draw: boolean };
        assert.deepStrictEqual(state.winningLine, [0, 1, 2]);
        assert.strictEqual(state.draw, false);
        // The win is counted exactly once in the series score.
        assert.strictEqual(over.score?.gamesPlayed, 1);
        assert.strictEqual(over.score?.draws, 0);
        assert.strictEqual(over.score?.wins[over.winnerId ?? ''], 1);
      }
      await oBox.until('gameOver');

      // Rematchable games must NOT be bounced back to the lobby when
      // returnToLobbyMs (50ms here) elapses — the finished board stays up.
      await new Promise((resolve) => setTimeout(resolve, 90));

      // Either player can restart: the guest deals a fresh game.
      send(sockets[1], { type: 'restart' });
      const freshHost = await hostBox.next();
      const freshGuest = await guestBox.next();
      assert.strictEqual(freshHost.type, 'state');
      assert.strictEqual(freshGuest.type, 'state');
      if (freshHost.type === 'state') {
        const fresh = freshHost.state as {
          board: (string | null)[];
          winnerId: string | null;
          draw: boolean;
        };
        assert.deepStrictEqual(fresh.board, Array(9).fill(null));
        assert.strictEqual(fresh.winnerId, null);
        assert.strictEqual(fresh.draw, false);
        // Score survives the restart.
        assert.strictEqual(freshHost.score?.gamesPlayed, 1);
      }

      // Play the rematch to a draw and check the score again.
      if (freshHost.type === 'state' && freshGuest.type === 'state') {
        const hostFresh = freshHost.state as { yourMark: string };
        const xIsHost2 = hostFresh.yourMark === 'X';
        const xBox2 = xIsHost2 ? hostBox : guestBox;
        const oBox2 = xIsHost2 ? guestBox : hostBox;
        const xWs2 = xIsHost2 ? sockets[0] : sockets[1];
        const oWs2 = xIsHost2 ? sockets[1] : sockets[0];
        const drawMoves: Array<[WebSocket, number]> = [
          [xWs2, 0], [oWs2, 1], [xWs2, 2], [oWs2, 4], [xWs2, 3],
          [oWs2, 5], [xWs2, 7], [oWs2, 6], [xWs2, 8],
        ];
        let drawn: ServerMessage | undefined;
        for (const [ws2, cell] of drawMoves) {
          send(ws2, { type: 'action', action: { type: 'place', cell } });
          // Each move broadcasts exactly one message to each client.
          const pair = await Promise.all([xBox2.next(), oBox2.next()]);
          drawn = pair[0];
        }
        assert.ok(drawn);
        assert.strictEqual(drawn.type, 'gameOver');
        if (drawn.type === 'gameOver') {
          assert.strictEqual(drawn.winnerId, null);
          assert.strictEqual(drawn.score?.gamesPlayed, 2);
          assert.strictEqual(drawn.score?.draws, 1);
          const totalWins = Object.values(drawn.score?.wins ?? {}).reduce((a, b) => a + b, 0);
          assert.strictEqual(totalWins, 1);
        }
      }
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('plays Infinite Tic Tac Toe: oldest vanishes, win counts, restart deals fresh queues', async () => {
    const server = await started({ persistent: true, returnToLobbyMs: 50 });
    const sockets = await Promise.all([
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
    ]);
    try {
      const hostBox = new Inbox(sockets[0]);
      const guestBox = new Inbox(sockets[1]);
      send(sockets[0], { type: 'join', name: 'Ada' });
      await hostBox.until('lobby');
      send(sockets[1], { type: 'join', name: 'Bea' });
      await hostBox.until('lobby');

      send(sockets[0], { type: 'setGame', game: 'tictactoe' });
      await hostBox.until('lobby');
      send(sockets[0], { type: 'start', options: { game: 'tictactoe', variant: 'infinite' } });

      const first = await hostBox.until('state');
      assert.strictEqual(first.type, 'state');
      if (first.type !== 'state') {
        return;
      }
      assert.strictEqual(first.game, 'tictactoe');
      const startState = first.state as {
        variant: string;
        yourMark: string;
        board: (string | null)[];
        fadingCells?: number[];
      };
      assert.strictEqual(startState.variant, 'infinite');
      await guestBox.until('state');

      const xIsHost = startState.yourMark === 'X';
      const xBox = xIsHost ? hostBox : guestBox;
      const oBox = xIsHost ? guestBox : hostBox;
      const xWs = xIsHost ? sockets[0] : sockets[1];
      const oWs = xIsHost ? sockets[1] : sockets[0];

      // X: 6,3,4 and O: 0,1,8 — after six moves both oldest marks fade.
      const setupMoves: Array<[WebSocket, number]> = [
        [xWs, 6], [oWs, 0], [xWs, 3], [oWs, 1], [xWs, 4], [oWs, 8],
      ];
      let lastState: ServerMessage | undefined;
      for (const [ws, cell] of setupMoves) {
        send(ws, { type: 'action', action: { type: 'place', cell } });
        const pair = await Promise.all([xBox.next(), oBox.next()]);
        lastState = pair[0];
      }
      assert.strictEqual(lastState?.type, 'state');
      if (lastState?.type === 'state') {
        const mid = lastState.state as { fadingCells?: number[] };
        assert.deepStrictEqual(mid.fadingCells?.slice().sort(), [0, 6]);
      }

      // X plays 5: oldest (6) vanishes, 3-4-5 wins across the middle.
      send(xWs, { type: 'action', action: { type: 'place', cell: 5 } });
      const over = await xBox.until('gameOver');
      assert.strictEqual(over.type, 'gameOver');
      if (over.type === 'gameOver') {
        assert.ok(over.winnerName);
        const state = over.state as { board: (string | null)[]; winningLine: number[] | null };
        assert.strictEqual(state.board[6], null);
        assert.deepStrictEqual(state.winningLine, [3, 4, 5]);
        assert.strictEqual(over.score?.gamesPlayed, 1);
      }
      await oBox.until('gameOver');

      // Restart deals a clean Infinite game (empty board, nothing fading).
      send(sockets[1], { type: 'restart' });
      const fresh = await hostBox.next();
      assert.strictEqual(fresh.type, 'state');
      if (fresh.type === 'state') {
        const freshState = fresh.state as {
          variant: string;
          board: (string | null)[];
          fadingCells?: number[];
        };
        assert.strictEqual(freshState.variant, 'infinite');
        assert.deepStrictEqual(freshState.board, Array(9).fill(null));
        assert.deepStrictEqual(freshState.fadingCells, []);
        assert.strictEqual(fresh.score?.gamesPlayed, 1);
      }
      await guestBox.next();
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('plays Ultimate Tic Tac Toe: server enforces the send rule', async () => {
    const server = await started({ persistent: true, returnToLobbyMs: 50 });
    const sockets = await Promise.all([
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
    ]);
    try {
      const hostBox = new Inbox(sockets[0]);
      const guestBox = new Inbox(sockets[1]);
      send(sockets[0], { type: 'join', name: 'Ada' });
      await hostBox.until('lobby');
      send(sockets[1], { type: 'join', name: 'Bea' });
      await hostBox.until('lobby');

      send(sockets[0], { type: 'setGame', game: 'tictactoe' });
      await hostBox.until('lobby');
      send(sockets[0], { type: 'start', options: { game: 'tictactoe', variant: 'ultimate' } });

      const first = await hostBox.until('state');
      assert.strictEqual(first.type, 'state');
      if (first.type !== 'state') {
        return;
      }
      const startState = first.state as {
        variant: string;
        yourMark: string;
        board: (string | null)[];
        activeBoard: number | null;
        localWinners: (string | null)[];
      };
      assert.strictEqual(startState.variant, 'ultimate');
      assert.strictEqual(startState.board.length, 81);
      assert.strictEqual(startState.activeBoard, null);
      assert.deepStrictEqual(startState.localWinners, Array(9).fill(null));
      await guestBox.until('state');

      const xIsHost = startState.yourMark === 'X';
      const xBox = xIsHost ? hostBox : guestBox;
      const oBox = xIsHost ? guestBox : hostBox;
      const xWs = xIsHost ? sockets[0] : sockets[1];
      const oWs = xIsHost ? sockets[1] : sockets[0];

      // X opens in board 4, cell 0 — O is sent to board 0.
      send(xWs, { type: 'action', action: { type: 'place', board: 4, cell: 0 } });
      const afterOpen = await oBox.until('state');
      assert.strictEqual(afterOpen.type, 'state');
      if (afterOpen.type === 'state') {
        const s = afterOpen.state as { activeBoard: number | null; legalCells: number[] };
        assert.strictEqual(s.activeBoard, 0);
        assert.deepStrictEqual(s.legalCells, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
      }
      await xBox.until('state');

      // O trying any other board is rejected by the server.
      send(oWs, { type: 'action', action: { type: 'place', board: 5, cell: 0 } });
      const rejected = await oBox.until('error');
      assert.strictEqual(rejected.type, 'error');

      // O plays legally in board 0, cell 4 — X is sent back to board 4.
      send(oWs, { type: 'action', action: { type: 'place', board: 0, cell: 4 } });
      const afterReply = await xBox.until('state');
      assert.strictEqual(afterReply.type, 'state');
      if (afterReply.type === 'state') {
        const s = afterReply.state as {
          activeBoard: number | null;
          localWinners: (string | null)[];
          legalCells: number[];
        };
        assert.strictEqual(s.activeBoard, 4);
        assert.deepStrictEqual(s.localWinners, Array(9).fill(null));
        assert.ok(s.legalCells.every((index) => index >= 36 && index < 45));
      }
      await oBox.until('state');
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      await server.dispose();
    }
  });

  it('refuses restart while the opponent is in reconnect grace, then allows it', async () => {
    const server = await started({ persistent: true, returnToLobbyMs: 50, reconnectMs: 60_000 });
    const sockets = await Promise.all([
      connect(server.getJoinUrl()),
      connect(server.getJoinUrl()),
    ]);
    let guestAgain: WebSocket | undefined;
    try {
      const hostBox = new Inbox(sockets[0]);
      const guestBox = new Inbox(sockets[1]);
      send(sockets[0], { type: 'join', name: 'Ada' });
      await hostBox.until('lobby');
      send(sockets[1], { type: 'join', name: 'Bea' });
      const guestJoined = await guestBox.until('lobby');
      const guestToken = guestJoined.type === 'lobby' ? guestJoined.resumeToken ?? '' : '';
      assert.ok(guestToken);
      await hostBox.until('lobby');

      send(sockets[0], { type: 'setGame', game: 'tictactoe' });
      await hostBox.until('lobby');
      send(sockets[0], { type: 'start', options: { game: 'tictactoe', variant: 'classic' } });

      const first = await hostBox.until('state');
      assert.strictEqual(first.type, 'state');
      if (first.type !== 'state') {
        return;
      }
      const startState = first.state as { yourMark: string };
      await guestBox.until('state');
      const xIsHost = startState.yourMark === 'X';
      const xBox = xIsHost ? hostBox : guestBox;
      const oBox = xIsHost ? guestBox : hostBox;
      const xWs = xIsHost ? sockets[0] : sockets[1];
      const oWs = xIsHost ? sockets[1] : sockets[0];

      const moves: Array<[WebSocket, number]> = [
        [xWs, 0], [oWs, 3], [xWs, 1], [oWs, 4], [xWs, 2],
      ];
      for (const [ws, cell] of moves) {
        send(ws, { type: 'action', action: { type: 'place', cell } });
        await Promise.all([xBox.next(), oBox.next()]);
      }
      // The final move's broadcasts were consumed above as gameOver for both.

      // Guest drops: seat is held in grace, host is told via a fresh gameOver.
      sockets[1].close();
      await hostBox.until('gameOver');

      // Restart must be refused while the opponent is away.
      send(sockets[0], { type: 'restart' });
      const refused = await hostBox.until('error');
      assert.strictEqual(refused.type, 'error');
      if (refused.type === 'error') {
        assert.match(refused.reason, /reconnect/i);
      }

      // Guest resumes into the finished game; both get a fresh gameOver.
      guestAgain = await connect(server.getJoinUrl());
      const againBox = new Inbox(guestAgain);
      send(guestAgain, { type: 'resume', token: guestToken });
      await againBox.until('gameOver');
      await hostBox.until('gameOver');

      // Now restart deals a fresh game to both.
      send(sockets[0], { type: 'restart' });
      const freshHost = await hostBox.next();
      const freshGuest = await againBox.next();
      assert.strictEqual(freshHost.type, 'state');
      assert.strictEqual(freshGuest.type, 'state');
      if (freshHost.type === 'state') {
        const fresh = freshHost.state as { board: (string | null)[] };
        assert.deepStrictEqual(fresh.board, Array(9).fill(null));
      }
    } finally {
      for (const ws of sockets) {
        ws.close();
      }
      guestAgain?.close();
      await server.dispose();
    }
  });
});
