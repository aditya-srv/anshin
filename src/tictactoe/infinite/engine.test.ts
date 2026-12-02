import assert from 'assert';
import { describe, it } from 'node:test';
import { ticTacToeModule } from '../module';
import { assignMarks } from '../shared/marks';
import {
  createGame,
  dropPlayer,
  fadingCells,
  isDrawn,
  makeTestSession,
  personalize,
  placeMark,
  winnerOf,
} from './engine';
import { InfiniteSession } from './types';

const PLAYERS = [
  { id: 'a', name: 'Ada' },
  { id: 'b', name: 'Bea' },
];

function fixed(values: number[]): () => number {
  let i = 0;
  return () => values[i++] ?? 0;
}

function mustPlace(session: InfiniteSession, playerId: string, cell: number): InfiniteSession {
  const result = placeMark(session, playerId, cell);
  if (!result.ok) {
    assert.fail(result.reason);
  }
  return result.session;
}

function marksOf(session: InfiniteSession) {
  const x = session.players.find((p) => p.mark === 'X')!;
  const o = session.players.find((p) => p.mark === 'O')!;
  return { x, o };
}

/** X: 0,1,8 and O: 3,4,6 — both hold three marks, nobody has won. */
function threeEach(): InfiniteSession {
  const game = createGame(PLAYERS, fixed([0.9]));
  const { x, o } = marksOf(game);
  let s = mustPlace(game, x.id, 0);
  s = mustPlace(s, o.id, 3);
  s = mustPlace(s, x.id, 1);
  s = mustPlace(s, o.id, 4);
  s = mustPlace(s, x.id, 8);
  s = mustPlace(s, o.id, 6);
  return s;
}

describe('infinite engine', () => {
  it('starts like Classic, with empty queues and no fading marks', () => {
    const game = createGame(PLAYERS, fixed([0.9]));
    assert.strictEqual(game.variant, 'infinite');
    assert.deepStrictEqual(game.queues, { X: [], O: [] });
    assert.strictEqual(game.moveCount, 0);
    assert.deepStrictEqual(fadingCells(game), []);
    assert.strictEqual(game.players[game.currentPlayerIndex]!.mark, 'X');
  });

  it('removes only the mover\'s oldest mark on the fourth placement', () => {
    const s = threeEach();
    const { x } = marksOf(s);
    const next = mustPlace(s, x.id, 5);
    // X's oldest (0) vanished; X keeps 1, 8, 5 in placement order.
    assert.strictEqual(next.board[0], null);
    assert.deepStrictEqual(next.queues.X, [1, 8, 5]);
    // O is untouched.
    assert.deepStrictEqual(next.queues.O, [3, 4, 6]);
    assert.strictEqual(next.board[3], 'O');
    assert.strictEqual(next.moveCount, 7);
  });

  it('does not mutate the previous session when a mark vanishes', () => {
    const s = threeEach();
    const { x } = marksOf(s);
    mustPlace(s, x.id, 5);
    assert.deepStrictEqual(s.queues.X, [0, 1, 8]);
    assert.strictEqual(s.board[0], 'X');
  });

  it('rejects playing onto the fading cell or any occupied cell', () => {
    const s = threeEach();
    const { x } = marksOf(s);
    // Own oldest (fading) cell cannot be renewed.
    assert.strictEqual(placeMark(s, x.id, 0).ok, false);
    // Opponent's cell is occupied too.
    assert.strictEqual(placeMark(s, x.id, 3).ok, false);
    assert.strictEqual(s.moveCount, 6);
  });

  it('exposes both players\' fading cells once they hold three marks', () => {
    const s = threeEach();
    const { x, o } = marksOf(s);
    assert.deepStrictEqual(fadingCells(s), [0, 3]);
    const ctx = { turnDeadline: null, connected: () => true };
    assert.deepStrictEqual(personalize(s, x.id, ctx).fadingCells, [0, 3]);
    assert.deepStrictEqual(personalize(s, o.id, ctx).fadingCells, [0, 3]);
  });

  it('does not award a line completed through the removed oldest mark', () => {
    const s = threeEach();
    const { x } = marksOf(s);
    // Playing 2 would complete the top row, but X's oldest (0) leaves first.
    const next = mustPlace(s, x.id, 2);
    assert.strictEqual(next.board[0], null);
    assert.strictEqual(next.board[2], 'X');
    assert.strictEqual(next.winnerId, null);
    assert.strictEqual(next.winningLine, null);
  });

  it('awards a line built from the two newest marks plus the new one', () => {
    const game = createGame(PLAYERS, fixed([0.9]));
    const { x, o } = marksOf(game);
    let s = mustPlace(game, x.id, 6);
    s = mustPlace(s, o.id, 0);
    s = mustPlace(s, x.id, 3);
    s = mustPlace(s, o.id, 1);
    s = mustPlace(s, x.id, 4);
    s = mustPlace(s, o.id, 8);
    // X plays 5: oldest (6) vanishes, leaving 3-4-5 across the middle.
    s = mustPlace(s, x.id, 5);
    assert.strictEqual(s.board[6], null);
    assert.strictEqual(s.winnerId, x.id);
    assert.deepStrictEqual(s.winningLine, [3, 4, 5]);
    assert.ok(winnerOf(s));
    // Nothing is fading once the game is over.
    const ctx = { turnDeadline: null, connected: () => true };
    assert.deepStrictEqual(personalize(s, x.id, ctx).fadingCells, []);
  });

  it('never fills the board and does not draw at six marks', () => {
    const s = threeEach();
    assert.strictEqual(s.board.filter((cell) => cell !== null).length, 6);
    assert.strictEqual(s.draw, false);
    assert.strictEqual(isDrawn(s), false);
  });

  it('draws at 80 moves when nobody wins', () => {
    const players = assignMarks(PLAYERS, fixed([0.9]));
    const x = players.find((p) => p.mark === 'X')!;
    const s = makeTestSession({
      players,
      currentPlayerIndex: players.findIndex((p) => p.id === x.id),
      board: ['X', 'X', null, 'O', 'O', 'X', 'O', null, null],
      queues: { X: [0, 1, 5], O: [3, 4, 6] },
      moveCount: 79,
    });
    const next = mustPlace(s, x.id, 7);
    assert.strictEqual(next.moveCount, 80);
    assert.strictEqual(next.winnerId, null);
    assert.strictEqual(next.draw, true);
    assert.strictEqual(isDrawn(next), true);
  });

  it('lets a win on move 80 beat the draw', () => {
    const players = assignMarks(PLAYERS, fixed([0.9]));
    const x = players.find((p) => p.mark === 'X')!;
    const s = makeTestSession({
      players,
      currentPlayerIndex: players.findIndex((p) => p.id === x.id),
      board: ['O', 'O', null, 'X', 'X', null, 'X', null, 'O'],
      queues: { X: [6, 3, 4], O: [0, 1, 8] },
      moveCount: 79,
    });
    const next = mustPlace(s, x.id, 5);
    assert.strictEqual(next.moveCount, 80);
    assert.strictEqual(next.winnerId, x.id);
    assert.strictEqual(next.draw, false);
  });

  it('does not count illegal moves toward the cap', () => {
    const s = threeEach();
    const { x, o } = marksOf(s);
    assert.strictEqual(placeMark(s, o.id, 2).ok, false); // wrong turn
    assert.strictEqual(placeMark(s, x.id, 99).ok, false); // out of range
    assert.strictEqual(s.moveCount, 6);
  });

  it('forfeits to the remaining player on drop', () => {
    const game = createGame(PLAYERS, fixed([0.9]));
    const { x, o } = marksOf(game);
    const after = dropPlayer(mustPlace(game, x.id, 4), x.id);
    assert.strictEqual(after.winnerId, o.id);
  });
});

describe('ticTacToeModule infinite routing', () => {
  it('creates an infinite session from the variant option and applies place', () => {
    const session = ticTacToeModule.create(PLAYERS, fixed([0.9]), { variant: 'infinite' });
    assert.strictEqual(session.variant, 'infinite');
    if (session.variant !== 'infinite') {
      assert.fail('expected infinite session');
    }
    const x = session.players.find((p) => p.mark === 'X')!;
    const result = ticTacToeModule.apply(session, x.id, { type: 'place', cell: 4 });
    assert.ok(result.ok);
    if (result.ok) {
      assert.strictEqual(result.session.board[4], 'X');
    }
  });

  it('reports infinite draws through drawn(), not the classic path', () => {
    const players = assignMarks(PLAYERS, fixed([0.9]));
    const x = players.find((p) => p.mark === 'X')!;
    const s = makeTestSession({
      players,
      currentPlayerIndex: players.findIndex((p) => p.id === x.id),
      board: ['X', 'X', null, 'O', 'O', 'X', 'O', null, null],
      queues: { X: [0, 1, 5], O: [3, 4, 6] },
      moveCount: 79,
    });
    const result = ticTacToeModule.apply(s, x.id, { type: 'place', cell: 7 });
    assert.ok(result.ok);
    if (result.ok) {
      assert.strictEqual(ticTacToeModule.drawn(result.session), true);
      assert.strictEqual(ticTacToeModule.winner(result.session), null);
    }
  });
});
