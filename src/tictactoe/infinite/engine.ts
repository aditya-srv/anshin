import { GamePlayer, PersonalizeContext } from '../../games/types';
import { CLASSIC_LINES, emptyBoard, emptyCells, findWinningLine } from '../shared/board';
import { assignMarks, xPlayerIndex } from '../shared/marks';
import { InfinitePublicState, InfiniteResult, InfiniteSession } from './types';

const SIZE = 3;

/** Each player keeps at most this many marks on the board. */
export const MAX_MARKS = 3;

/** No winner after this many successful placements is a draw (win checked first). */
export const MAX_MOVES = 80;

function clone(session: InfiniteSession): InfiniteSession {
  return {
    ...session,
    players: session.players.map((player) => ({ ...player })),
    board: session.board.slice(),
    winningLine: session.winningLine ? session.winningLine.slice() : null,
    queues: {
      X: session.queues.X.slice(),
      O: session.queues.O.slice(),
    },
  };
}

function current(session: InfiniteSession) {
  return session.players[session.currentPlayerIndex]!;
}

function isOver(session: InfiniteSession): boolean {
  return session.winnerId !== null || session.draw;
}

/**
 * Cells whose mark vanishes on its owner's next move: the oldest mark of
 * each player already holding MAX_MARKS. Public information for both
 * players; empty once the game is over (nothing vanishes anymore).
 */
export function fadingCells(session: InfiniteSession): number[] {
  if (isOver(session)) {
    return [];
  }
  const cells: number[] = [];
  for (const player of session.players) {
    const queue = session.queues[player.mark];
    if (queue.length >= MAX_MARKS && queue[0] !== undefined) {
      cells.push(queue[0]);
    }
  }
  return cells;
}

export function createGame(players: GamePlayer[], random: () => number): InfiniteSession {
  if (players.length !== 2) {
    throw new Error('Infinite Tic Tac Toe needs exactly two players.');
  }
  const seated = assignMarks(players, random);
  const startIndex = xPlayerIndex(seated);
  const starter = seated[startIndex]!;
  return {
    variant: 'infinite',
    players: seated,
    board: emptyBoard(SIZE),
    size: SIZE,
    currentPlayerIndex: startIndex,
    winnerId: null,
    draw: false,
    winningLine: null,
    status: `${starter.name} (${starter.mark}) starts.`,
    queues: { X: [], O: [] },
    moveCount: 0,
  };
}

export function placeMark(session: InfiniteSession, playerId: string, cell: number): InfiniteResult {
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
  // Occupied includes the mover's own fading cell: it frees up only after this move.
  if (session.board[cell] !== null) {
    return { ok: false, reason: 'Cell is taken.' };
  }

  const next = clone(session);
  // Place, then remove the mover's oldest mark, then check the win — in
  // that order, so a line completed through the removed mark does not win.
  next.board[cell] = actor.mark;
  const queue = next.queues[actor.mark];
  queue.push(cell);
  if (queue.length > MAX_MARKS) {
    const oldest = queue.shift()!;
    next.board[oldest] = null;
  }
  next.moveCount += 1;

  const line = findWinningLine(next.board, CLASSIC_LINES);
  if (line) {
    next.winningLine = line;
    next.winnerId = actor.id;
    next.status = `${actor.name} wins!`;
    return { ok: true, session: next };
  }

  if (next.moveCount >= MAX_MOVES) {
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
export function dropPlayer(session: InfiniteSession, playerId: string): InfiniteSession {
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
export function forcePassTurn(session: InfiniteSession): InfiniteSession {
  return session;
}

export function personalize(
  session: InfiniteSession,
  playerId: string,
  context: PersonalizeContext
): InfinitePublicState {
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
    fadingCells: fadingCells(session),
    status: session.status,
    winnerId: session.winnerId,
    draw: session.draw,
    turnDeadline: context.turnDeadline,
  };
}

export function winnerOf(session: InfiniteSession): { id: string; name: string } | null {
  if (!session.winnerId) {
    return null;
  }
  const player = session.players.find((item) => item.id === session.winnerId);
  return { id: session.winnerId, name: player?.name ?? 'Someone' };
}

export function isDrawn(session: InfiniteSession): boolean {
  return session.draw;
}

export function currentPlayerId(session: InfiniteSession): string {
  return session.players[session.currentPlayerIndex]?.id ?? '';
}

export function setStatus(session: InfiniteSession, status: string): InfiniteSession {
  return { ...session, status };
}

export function playerIds(session: InfiniteSession): string[] {
  return session.players.map((player) => player.id);
}

/** Test helper: build a mid-game session with fixed queues and move count. */
export function makeTestSession(
  partial: Partial<InfiniteSession> & { players: InfiniteSession['players'] }
): InfiniteSession {
  return {
    variant: 'infinite',
    board: emptyBoard(SIZE),
    size: SIZE,
    currentPlayerIndex: xPlayerIndex(partial.players),
    winnerId: null,
    draw: false,
    winningLine: null,
    status: 'test',
    queues: { X: [], O: [] },
    moveCount: 0,
    ...partial,
  };
}
