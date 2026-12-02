import assert from 'assert';
import { describe, it } from 'node:test';
import { ticTacToeModule } from '../module';
import { assignMarks } from '../shared/marks';
import { Cell, Mark } from '../shared/types';
import {
  createGame,
  dropPlayer,
  isDrawn,
  isLocalDecided,
  makeTestSession,
  personalize,
  placeMark,
} from './engine';
import { UltimateSession } from './types';

const PLAYERS = [
  { id: 'a', name: 'Ada' },
  { id: 'b', name: 'Bea' },
];

function fixed(values: number[]): () => number {
  let i = 0;
  return () => values[i++] ?? 0;
}

function mustPlace(
  session: UltimateSession,
  playerId: string,
  board: number,
  cell: number
): UltimateSession {
  const result = placeMark(session, playerId, board, cell);
  if (!result.ok) {
    assert.fail(result.reason);
  }
  return result.session;
}

function marksOf(session: UltimateSession) {
  const x = session.players.find((p) => p.mark === 'X')!;
  const o = session.players.find((p) => p.mark === 'O')!;
  return { x, o };
}

function boardWith(entries: Array<[number, Mark, number[]]>): Cell[] {
  const board: Cell[] = Array.from({ length: 81 }, () => null);
  for (const [boardIndex, mark, cells] of entries) {
    for (const cell of cells) {
      board[boardIndex * 9 + cell] = mark;
    }
  }
  return board;
}

function sessionWith(
  partial: Partial<UltimateSession> & { currentMark: Mark }
): UltimateSession {
  const players = assignMarks(PLAYERS, fixed([0.9]));
  const { currentMark, ...rest } = partial;
  return makeTestSession({
    players,
    currentPlayerIndex: players.findIndex((p) => p.mark === currentMark),
    ...rest,
  });
}

const DRAWN_LOCAL: Mark[] = ['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X'];

function withLocal(board: Cell[], boardIndex: number, cells: Mark[]): Cell[] {
  const next = board.slice();
  cells.forEach((mark, cell) => {
    next[boardIndex * 9 + cell] = mark;
  });
  return next;
}

describe('ultimate engine', () => {
  it('lets X open anywhere and sends the opponent to the matching board', () => {
    const game = createGame(PLAYERS, fixed([0.9]));
    const { x, o } = marksOf(game);
    const s = mustPlace(game, x.id, 4, 0);
    assert.strictEqual(s.activeBoard, 0);
    const ctx = { turnDeadline: null, connected: () => true };
    const forO = personalize(s, o.id, ctx);
    assert.deepStrictEqual(forO.legalCells, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    assert.strictEqual(forO.activeBoard, 0);
    assert.deepStrictEqual(personalize(s, x.id, ctx).legalCells, []);
  });

  it('rejects moves in the wrong board, decided boards, and taken cells', () => {
    const game = createGame(PLAYERS, fixed([0.9]));
    const { x, o } = marksOf(game);
    const s = mustPlace(game, x.id, 4, 0); // O is sent to board 0
    assert.strictEqual(placeMark(s, o.id, 1, 0).ok, false);
    const s2 = mustPlace(s, o.id, 0, 4); // X is sent to board 4
    assert.strictEqual(placeMark(s2, x.id, 4, 0).ok, false); // occupied
    assert.strictEqual(placeMark(s2, x.id, 4, 99).ok, false); // out of range
  });

  it('claims a local board and closes it even with empty cells left', () => {
    const s = sessionWith({
      currentMark: 'X',
      activeBoard: 0,
      board: boardWith([
        [0, 'X', [0, 1]],
        [0, 'O', [3, 4]],
      ]),
    });
    const { x, o } = marksOf(s);
    const next = mustPlace(s, x.id, 0, 2);
    assert.strictEqual(next.localWinners[0], 'X');
    assert.deepStrictEqual(next.localLines[0], [0, 1, 2]);
    assert.strictEqual(isLocalDecided(next, 0), true);
    // Empty cells in a claimed board are never legal again.
    const ctx = { turnDeadline: null, connected: () => true };
    const forO = personalize(next, o.id, ctx);
    assert.ok(forO.legalCells.every((index) => index >= 9));
    // And playing there directly is rejected on a free move.
    const free = makeTestSession({ ...next, activeBoard: null, currentPlayerIndex: 1 });
    assert.strictEqual(placeMark(free, o.id, 0, 5).ok, false);
  });

  it('gives a free move when sent to a won board', () => {
    const s = sessionWith({
      currentMark: 'X',
      activeBoard: null,
      localWinners: ['X', null, null, null, null, null, null, null, null],
      localLines: [[0, 1, 2], null, null, null, null, null, null, null, null],
      board: boardWith([[0, 'X', [0, 1, 2]]]),
    });
    const { x } = marksOf(s);
    // Playing cell 0 sends O to board 0, which X already won.
    const next = mustPlace(s, x.id, 1, 0);
    assert.strictEqual(next.activeBoard, null);
    const ctx = { turnDeadline: null, connected: () => true };
    const { o } = marksOf(next);
    const forO = personalize(next, o.id, ctx);
    assert.ok(forO.legalCells.length > 9);
    assert.ok(forO.legalCells.every((index) => index >= 9));
  });

  it('gives a free move when sent to a full (drawn) board, which counts for nobody', () => {
    let board = boardWith([]);
    board = withLocal(board, 1, DRAWN_LOCAL);
    const s = sessionWith({ currentMark: 'X', activeBoard: null, board });
    const { x } = marksOf(s);
    assert.strictEqual(isLocalDecided(s, 1), true);
    assert.strictEqual(s.localWinners[1], null);
    // Playing cell 1 sends O to the full board 1.
    const next = mustPlace(s, x.id, 0, 1);
    assert.strictEqual(next.activeBoard, null);
    assert.strictEqual(next.localWinners[1], null);
  });

  it('turns a self-send into a just-won board into a free move', () => {
    const s = sessionWith({
      currentMark: 'X',
      activeBoard: 4,
      board: boardWith([[4, 'X', [3, 5]]]),
    });
    const { x } = marksOf(s);
    // Board 4, cell 4 completes the middle row and would send O to board 4.
    const next = mustPlace(s, x.id, 4, 4);
    assert.strictEqual(next.localWinners[4], 'X');
    assert.strictEqual(next.activeBoard, null);
  });

  it('wins the game with three claimed boards in a meta row', () => {
    const s = sessionWith({
      currentMark: 'X',
      activeBoard: 2,
      localWinners: ['X', 'X', null, 'O', 'O', null, null, null, null],
      board: boardWith([
        [2, 'X', [0, 1]],
        [2, 'O', [3, 4]],
      ]),
    });
    const { x } = marksOf(s);
    const next = mustPlace(s, x.id, 2, 2);
    assert.strictEqual(next.localWinners[2], 'X');
    assert.strictEqual(next.winnerId, x.id);
    assert.deepStrictEqual(next.winningLine, [0, 1, 2]);
    assert.strictEqual(next.activeBoard, null);
    assert.strictEqual(isDrawn(next), false);
  });

  it('draws when the last open board fills with no meta line', () => {
    let board = boardWith([]);
    board = withLocal(board, 8, ['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X']);
    board[8 * 9 + 8] = null; // one cell left, X to fill it without a line
    const s = sessionWith({
      currentMark: 'X',
      activeBoard: 8,
      localWinners: ['X', 'O', 'O', 'O', 'X', 'X', 'X', 'X', null],
      board,
    });
    const { x } = marksOf(s);
    const next = mustPlace(s, x.id, 8, 8);
    assert.strictEqual(next.winnerId, null);
    assert.strictEqual(next.draw, true);
    assert.strictEqual(isDrawn(next), true);
  });

  it('lets a meta win on the final board beat the draw', () => {
    const s = sessionWith({
      currentMark: 'X',
      activeBoard: 2,
      localWinners: ['X', 'X', null, 'O', 'O', 'X', 'O', 'X', 'O'],
      board: boardWith([
        [2, 'X', [0, 1]],
        [2, 'O', [3, 4]],
      ]),
    });
    const { x } = marksOf(s);
    const next = mustPlace(s, x.id, 2, 2);
    assert.strictEqual(next.winnerId, x.id);
    assert.strictEqual(next.draw, false);
  });

  it('scopes legal cells to open boards on a free move', () => {
    const s = sessionWith({
      currentMark: 'O',
      activeBoard: null,
      localWinners: ['X', null, null, null, null, null, null, null, null],
      board: boardWith([[0, 'X', [0, 1, 2]]]),
    });
    const { o } = marksOf(s);
    const ctx = { turnDeadline: null, connected: () => true };
    const view = personalize(s, o.id, ctx);
    assert.strictEqual(view.legalCells.length, 72);
    assert.ok(view.legalCells.every((index) => index >= 9));
  });

  it('forfeits to the remaining player on drop', () => {
    const game = createGame(PLAYERS, fixed([0.9]));
    const { x, o } = marksOf(game);
    const after = dropPlayer(mustPlace(game, x.id, 4, 4), x.id);
    assert.strictEqual(after.winnerId, o.id);
  });
});

describe('ticTacToeModule ultimate routing', () => {
  it('creates an ultimate session and applies board/cell moves', () => {
    const session = ticTacToeModule.create(PLAYERS, fixed([0.9]), { variant: 'ultimate' });
    assert.strictEqual(session.variant, 'ultimate');
    if (session.variant !== 'ultimate') {
      assert.fail('expected ultimate session');
    }
    const x = session.players.find((p) => p.mark === 'X')!;
    const result = ticTacToeModule.apply(session, x.id, { type: 'place', board: 7, cell: 2 });
    assert.ok(result.ok);
    if (result.ok) {
      assert.strictEqual(result.session.board[7 * 9 + 2], 'X');
    }
    // Classic-shaped actions (no board) are rejected for Ultimate.
    assert.strictEqual(ticTacToeModule.apply(session, x.id, { type: 'place', cell: 2 }).ok, false);
  });

  it('reports ultimate draws through drawn()', () => {
    let board = boardWith([]);
    board = withLocal(board, 8, ['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X']);
    board[8 * 9 + 8] = null;
    const players = assignMarks(PLAYERS, fixed([0.9]));
    const x = players.find((p) => p.mark === 'X')!;
    const s = makeTestSession({
      players,
      currentPlayerIndex: players.findIndex((p) => p.id === x.id),
      activeBoard: 8,
      localWinners: ['X', 'O', 'O', 'O', 'X', 'X', 'X', 'X', null],
      board,
    });
    const result = ticTacToeModule.apply(s, x.id, { type: 'place', board: 8, cell: 8 });
    assert.ok(result.ok);
    if (result.ok) {
      assert.strictEqual(ticTacToeModule.drawn(result.session), true);
      assert.strictEqual(ticTacToeModule.winner(result.session), null);
    }
  });
});
