import { GamePlayer, PersonalizeContext } from '../../games/types';
import { CLASSIC_LINES, findWinningLine } from '../shared/board';
import { assignMarks, xPlayerIndex } from '../shared/marks';
import { Cell, Mark } from '../shared/types';
import { UltimatePublicState, UltimateResult, UltimateSession } from './types';

const BOARDS = 9;
const CELLS_PER_BOARD = 9;

function clone(session: UltimateSession): UltimateSession {
  return {
    ...session,
    players: session.players.map((player) => ({ ...player })),
    board: session.board.slice(),
    winningLine: session.winningLine ? session.winningLine.slice() : null,
    localWinners: session.localWinners.slice(),
    localLines: session.localLines.map((line) => (line ? line.slice() : null)),
  };
}

function current(session: UltimateSession) {
  return session.players[session.currentPlayerIndex]!;
}

function isOver(session: UltimateSession): boolean {
  return session.winnerId !== null || session.draw;
}

function localCells(session: UltimateSession, board: number): Cell[] {
  return session.board.slice(board * CELLS_PER_BOARD, board * CELLS_PER_BOARD + CELLS_PER_BOARD);
}

/** A local board is decided once claimed, or once full with no line. */
export function isLocalDecided(session: UltimateSession, board: number): boolean {
  if (session.localWinners[board] !== null) {
    return true;
  }
  return localCells(session, board).every((cell) => cell !== null);
}

function allDecided(session: UltimateSession): boolean {
  for (let board = 0; board < BOARDS; board++) {
    if (!isLocalDecided(session, board)) {
      return false;
    }
  }
  return true;
}

export function createGame(players: GamePlayer[], random: () => number): UltimateSession {
  if (players.length !== 2) {
    throw new Error('Ultimate Tic Tac Toe needs exactly two players.');
  }
  const seated = assignMarks(players, random);
  const startIndex = xPlayerIndex(seated);
  const starter = seated[startIndex]!;
  return {
    variant: 'ultimate',
    players: seated,
    board: Array.from({ length: BOARDS * CELLS_PER_BOARD }, () => null),
    size: 9,
    currentPlayerIndex: startIndex,
    winnerId: null,
    draw: false,
    winningLine: null,
    status: `${starter.name} (${starter.mark}) starts.`,
    localWinners: Array.from({ length: BOARDS }, () => null),
    localLines: Array.from({ length: BOARDS }, () => null),
    activeBoard: null,
  };
}

export function placeMark(
  session: UltimateSession,
  playerId: string,
  board: number,
  cell: number
): UltimateResult {
  if (isOver(session)) {
    return { ok: false, reason: 'Game is over.' };
  }
  const actor = current(session);
  if (actor.id !== playerId) {
    return { ok: false, reason: 'Not your turn.' };
  }
  if (
    !Number.isInteger(board) || board < 0 || board >= BOARDS ||
    !Number.isInteger(cell) || cell < 0 || cell >= CELLS_PER_BOARD
  ) {
    return { ok: false, reason: 'Invalid cell.' };
  }
  if (session.activeBoard !== null && board !== session.activeBoard) {
    return { ok: false, reason: 'You must play in the highlighted board.' };
  }
  if (isLocalDecided(session, board)) {
    return { ok: false, reason: 'That board is already decided.' };
  }
  const index = board * CELLS_PER_BOARD + cell;
  if (session.board[index] !== null) {
    return { ok: false, reason: 'Cell is taken.' };
  }

  const next = clone(session);
  next.board[index] = actor.mark;

  // Claim the local board if this move completes a line inside it.
  const localLine = findWinningLine(localCells(next, board), CLASSIC_LINES);
  if (localLine && localCells(next, board)[localLine[0]!] === actor.mark) {
    next.localWinners[board] = actor.mark;
    next.localLines[board] = localLine;
  }

  // Then the meta board: three claimed boards in a row wins the game.
  const metaLine = findWinningLine(next.localWinners as Cell[], CLASSIC_LINES);
  if (metaLine && next.localWinners[metaLine[0]!] === actor.mark) {
    next.winningLine = metaLine;
    next.winnerId = actor.id;
    next.activeBoard = null;
    next.status = `${actor.name} wins!`;
    return { ok: true, session: next };
  }

  if (allDecided(next)) {
    next.draw = true;
    next.activeBoard = null;
    next.status = 'Draw!';
    return { ok: true, session: next };
  }

  // The played cell sends the opponent to the matching local board —
  // unless that board is decided, in which case they get a free move.
  next.activeBoard = isLocalDecided(next, cell) ? null : cell;
  next.currentPlayerIndex = (next.currentPlayerIndex + 1) % next.players.length;
  const other = current(next);
  next.status = `${other.name}'s turn (${other.mark}).`;
  return { ok: true, session: next };
}

/** Opponent wins by forfeit when a seat leaves mid-game. */
export function dropPlayer(session: UltimateSession, playerId: string): UltimateSession {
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
export function forcePassTurn(session: UltimateSession): UltimateSession {
  return session;
}

function legalCells(session: UltimateSession, playerId: string): number[] {
  if (isOver(session) || current(session).id !== playerId) {
    return [];
  }
  const cells: number[] = [];
  const boardsToPlay =
    session.activeBoard !== null
      ? [session.activeBoard]
      : Array.from({ length: BOARDS }, (_, board) => board).filter(
          (board) => !isLocalDecided(session, board)
        );
  for (const board of boardsToPlay) {
    if (isLocalDecided(session, board)) {
      continue;
    }
    for (let cell = 0; cell < CELLS_PER_BOARD; cell++) {
      const index = board * CELLS_PER_BOARD + cell;
      if (session.board[index] === null) {
        cells.push(index);
      }
    }
  }
  return cells;
}

export function personalize(
  session: UltimateSession,
  playerId: string,
  context: PersonalizeContext
): UltimatePublicState {
  const you = session.players.find((player) => player.id === playerId);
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
    legalCells: legalCells(session, playerId),
    winningLine: session.winningLine ? session.winningLine.slice() : null,
    status: session.status,
    winnerId: session.winnerId,
    draw: session.draw,
    turnDeadline: context.turnDeadline,
    activeBoard: session.activeBoard,
    localWinners: session.localWinners.slice(),
    localLines: session.localLines.map((line) => (line ? line.slice() : null)),
  };
}

export function winnerOf(session: UltimateSession): { id: string; name: string } | null {
  if (!session.winnerId) {
    return null;
  }
  const player = session.players.find((item) => item.id === session.winnerId);
  return { id: session.winnerId, name: player?.name ?? 'Someone' };
}

export function isDrawn(session: UltimateSession): boolean {
  return session.draw;
}

export function currentPlayerId(session: UltimateSession): string {
  return session.players[session.currentPlayerIndex]?.id ?? '';
}

export function setStatus(session: UltimateSession, status: string): UltimateSession {
  return { ...session, status };
}

export function playerIds(session: UltimateSession): string[] {
  return session.players.map((player) => player.id);
}

/** Test helper: build a mid-game session with fixed boards and meta state. */
export function makeTestSession(
  partial: Partial<UltimateSession> & { players: UltimateSession['players'] }
): UltimateSession {
  return {
    variant: 'ultimate',
    board: Array.from({ length: BOARDS * CELLS_PER_BOARD }, () => null),
    size: 9,
    currentPlayerIndex: xPlayerIndex(partial.players),
    winnerId: null,
    draw: false,
    winningLine: null,
    status: 'test',
    localWinners: Array.from({ length: BOARDS }, () => null),
    localLines: Array.from({ length: BOARDS }, () => null),
    activeBoard: null,
    ...partial,
  };
}
