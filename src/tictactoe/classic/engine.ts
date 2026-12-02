import { GamePlayer, PersonalizeContext } from '../../games/types';
import { boardFull, CLASSIC_LINES, emptyBoard, emptyCells, findWinningLine } from '../shared/board';
import { assignMarks, xPlayerIndex } from '../shared/marks';
import { ClassicPublicState, ClassicResult, ClassicSession } from './types';

const SIZE = 3;

function clone(session: ClassicSession): ClassicSession {
  return {
    ...session,
    players: session.players.map((player) => ({ ...player })),
    board: session.board.slice(),
    winningLine: session.winningLine ? session.winningLine.slice() : null,
  };
}

function current(session: ClassicSession) {
  return session.players[session.currentPlayerIndex]!;
}

function isOver(session: ClassicSession): boolean {
  return session.winnerId !== null || session.draw;
}

export function createGame(players: GamePlayer[], random: () => number): ClassicSession {
  if (players.length !== 2) {
    throw new Error('Classic Tic Tac Toe needs exactly two players.');
  }
  const seated = assignMarks(players, random);
  const startIndex = xPlayerIndex(seated);
  const starter = seated[startIndex]!;
  return {
    variant: 'classic',
    players: seated,
    board: emptyBoard(SIZE),
    size: SIZE,
    currentPlayerIndex: startIndex,
    winnerId: null,
    draw: false,
    winningLine: null,
    status: `${starter.name} (${starter.mark}) starts.`,
  };
}

export function placeMark(session: ClassicSession, playerId: string, cell: number): ClassicResult {
  if (isOver(session)) {
    return { ok: false, reason: 'Game is over.' };
  }
  const actor = current(session);
  if (actor.id !== playerId) {
    return { ok: false, reason: 'Not your turn.' };
  }
  if (!Number.isInteger(cell) || cell < 0 || cell >= session.board.length) {
    return { ok: false, reason: 'Invalid cell.' };
  }
  if (session.board[cell] !== null) {
    return { ok: false, reason: 'Cell is taken.' };
  }

  const next = clone(session);
  next.board[cell] = actor.mark;

  const line = findWinningLine(next.board, CLASSIC_LINES);
  if (line) {
    next.winningLine = line;
    next.winnerId = actor.id;
    next.status = `${actor.name} wins!`;
    return { ok: true, session: next };
  }

  if (boardFull(next.board)) {
    next.draw = true;
    next.status = 'Draw!';
    return { ok: true, session: next };
  }

  next.currentPlayerIndex = (next.currentPlayerIndex + 1) % next.players.length;
  const other = current(next);
  next.status = `${other.name}'s turn (${other.mark}).`;
  return { ok: true, session: next };
}

/** Opponent wins by forfeit when a seat leaves mid-game. */
export function dropPlayer(session: ClassicSession, playerId: string): ClassicSession {
  const next = clone(session);
  if (isOver(next)) {
    return next;
  }
  const index = next.players.findIndex((player) => player.id === playerId);
  if (index === -1) {
    return next;
  }
  const remaining = next.players.filter((player) => player.id !== playerId);
  if (remaining.length === 0) {
    next.players = [];
    next.currentPlayerIndex = 0;
    next.status = 'Everyone left.';
    return next;
  }
  if (remaining.length === 1) {
    const winner = remaining[0]!;
    next.winnerId = winner.id;
    next.status = `${winner.name} wins — opponent left.`;
    return next;
  }
  return next;
}

/**
 * No-op: with turnClock off, room still may call this when a seat is disconnected.
 * Advancing would steal a turn during reconnect grace — keep the seat.
 */
export function forcePassTurn(session: ClassicSession): ClassicSession {
  return session;
}

export function personalize(
  session: ClassicSession,
  playerId: string,
  context: PersonalizeContext
): ClassicPublicState {
  const you = session.players.find((player) => player.id === playerId);
  const over = isOver(session);
  const myTurn = !over && current(session).id === playerId;
  return {
    variant: session.variant,
    players: session.players.map((player) => ({
      id: player.id,
      name: player.name,
      mark: player.mark,
      connected: context.connected(player.id),
    })),
    board: session.board.slice(),
    size: session.size,
    currentPlayerId: session.players[session.currentPlayerIndex]?.id ?? '',
    yourPlayerId: playerId,
    yourMark: you?.mark ?? null,
    legalCells: myTurn ? emptyCells(session.board) : [],
    winningLine: session.winningLine ? session.winningLine.slice() : null,
    status: session.status,
    winnerId: session.winnerId,
    draw: session.draw,
    turnDeadline: context.turnDeadline,
  };
}

export function winnerOf(session: ClassicSession): { id: string; name: string } | null {
  if (!session.winnerId) {
    return null;
  }
  const player = session.players.find((item) => item.id === session.winnerId);
  return { id: session.winnerId, name: player?.name ?? 'Someone' };
}

export function isDrawn(session: ClassicSession): boolean {
  return session.draw;
}

export function currentPlayerId(session: ClassicSession): string {
  return session.players[session.currentPlayerIndex]?.id ?? '';
}

export function setStatus(session: ClassicSession, status: string): ClassicSession {
  return { ...session, status };
}

export function playerIds(session: ClassicSession): string[] {
  return session.players.map((player) => player.id);
}

/** Test helper: build a mid-game session with a fixed board. */
export function makeTestSession(
  partial: Partial<ClassicSession> & { players: ClassicSession['players'] }
): ClassicSession {
  return {
    variant: 'classic',
    board: emptyBoard(SIZE),
    size: SIZE,
    currentPlayerIndex: xPlayerIndex(partial.players),
    winnerId: null,
    draw: false,
    winningLine: null,
    status: 'test',
    ...partial,
  };
}
