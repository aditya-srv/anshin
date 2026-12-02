import assert from 'assert';
import { describe, it } from 'node:test';
import { findWinningLine } from '../shared/board';
import { assignMarks } from '../shared/marks';
import { Cell } from '../shared/types';
import { ticTacToeModule } from '../module';
import {
  createGame,
  dropPlayer,
  forcePassTurn,
  isDrawn,
  makeTestSession,
  personalize,
  placeMark,
  winnerOf,
} from './engine';

const PLAYERS = [
  { id: 'a', name: 'Ada' },
  { id: 'b', name: 'Bea' },
];

function fixed(values: number[]): () => number {
  let i = 0;
  return () => values[i++] ?? 0;
}

function mustPlace(session: ReturnType<typeof createGame>, playerId: string, cell: number) {
  const result = placeMark(session, playerId, cell);
  if (!result.ok) {
    assert.fail(result.reason);
  }
  return result.session;
}

describe('shared board', () => {
  it('detects a row win', () => {
    const board: Cell[] = ['X', 'X', 'X', 'O', 'O', null, null, null, null];
    assert.deepStrictEqual(findWinningLine(board), [0, 1, 2]);
  });

  it('detects a diagonal win', () => {
    const board: Cell[] = ['O', null, 'X', null, 'O', 'X', null, null, 'O'];
    assert.deepStrictEqual(findWinningLine(board), [0, 4, 8]);
  });
});

describe('assignMarks', () => {
  it('gives opposite marks', () => {
    const seated = assignMarks(PLAYERS, fixed([0.9]));
    assert.notStrictEqual(seated[0].mark, seated[1].mark);
    assert.ok(seated.some((p) => p.mark === 'X'));
    assert.ok(seated.some((p) => p.mark === 'O'));
  });
});

describe('classic engine', () => {
  it('starts with X and randomizes who holds X', () => {
    const a = createGame(PLAYERS, fixed([0.9]));
    const b = createGame(PLAYERS, fixed([0.1]));
    assert.strictEqual(a.players[a.currentPlayerIndex].mark, 'X');
    assert.strictEqual(b.players[b.currentPlayerIndex].mark, 'X');
    assert.notStrictEqual(a.players[0].mark, b.players[0].mark);
  });

  it('rejects wrong turn, filled cell, and out of range', () => {
    const game = createGame(PLAYERS, fixed([0.9]));
    const x = game.players.find((p) => p.mark === 'X')!;
    const o = game.players.find((p) => p.mark === 'O')!;
    assert.strictEqual(placeMark(game, o.id, 0).ok, false);
    const after = mustPlace(game, x.id, 0);
    assert.strictEqual(placeMark(after, o.id, 0).ok, false);
    assert.strictEqual(placeMark(after, o.id, 99).ok, false);
  });

  it('awards a win on three in a row', () => {
    const game = createGame(PLAYERS, fixed([0.9]));
    const x = game.players.find((p) => p.mark === 'X')!;
    const o = game.players.find((p) => p.mark === 'O')!;
    let s = mustPlace(game, x.id, 0);
    s = mustPlace(s, o.id, 3);
    s = mustPlace(s, x.id, 1);
    s = mustPlace(s, o.id, 4);
    s = mustPlace(s, x.id, 2);
    assert.strictEqual(s.winnerId, x.id);
    assert.deepStrictEqual(s.winningLine, [0, 1, 2]);
    assert.ok(winnerOf(s));
    assert.strictEqual(isDrawn(s), false);
  });

  it('declares a draw on a full board with no line', () => {
    // X O X
    // X O O
    // O X X
    const players = assignMarks(PLAYERS, fixed([0.9]));
    const x = players.find((p) => p.mark === 'X')!;
    const o = players.find((p) => p.mark === 'O')!;
    let s = makeTestSession({
      players,
      currentPlayerIndex: players.findIndex((p) => p.id === x.id),
      board: [null, null, null, null, null, null, null, null, null],
    });
    const moves: [string, number][] = [
      [x.id, 0],
      [o.id, 1],
      [x.id, 2],
      [o.id, 4],
      [x.id, 3],
      [o.id, 5],
      [x.id, 7],
      [o.id, 6],
      [x.id, 8],
    ];
    for (const [id, cell] of moves) {
      s = mustPlace(s, id, cell);
    }
    assert.strictEqual(s.draw, true);
    assert.strictEqual(s.winnerId, null);
    assert.strictEqual(isDrawn(s), true);
    assert.strictEqual(winnerOf(s), null);
  });

  it('forfeits to the remaining player on drop', () => {
    const game = createGame(PLAYERS, fixed([0.9]));
    const x = game.players.find((p) => p.mark === 'X')!;
    const o = game.players.find((p) => p.mark === 'O')!;
    const after = dropPlayer(mustPlace(game, x.id, 4), x.id);
    assert.strictEqual(after.winnerId, o.id);
  });

  it('forcePassTurn does not advance the seat', () => {
    const game = createGame(PLAYERS, fixed([0.9]));
    const next = forcePassTurn(game);
    assert.strictEqual(next.currentPlayerIndex, game.currentPlayerIndex);
  });

  it('personalize only lists legal cells on your turn', () => {
    const game = createGame(PLAYERS, fixed([0.9]));
    const x = game.players.find((p) => p.mark === 'X')!;
    const o = game.players.find((p) => p.mark === 'O')!;
    const ctx = { turnDeadline: null, connected: () => true };
    const forX = personalize(game, x.id, ctx);
    const forO = personalize(game, o.id, ctx);
    assert.strictEqual(forX.legalCells.length, 9);
    assert.deepStrictEqual(forO.legalCells, []);
    assert.strictEqual(forX.yourMark, 'X');
  });
});

describe('ticTacToeModule', () => {
  it('creates classic from variant option and applies place', () => {
    const session = ticTacToeModule.create(PLAYERS, fixed([0.9]), { variant: 'classic' });
    assert.strictEqual(session.variant, 'classic');
    const x = session.players.find((p) => p.mark === 'X')!;
    const result = ticTacToeModule.apply(session, x.id, { type: 'place', cell: 4 });
    assert.ok(result.ok);
    if (result.ok) {
      assert.strictEqual(result.session.board[4], 'X');
    }
  });

  it('falls back to classic for unknown variant', () => {
    const session = ticTacToeModule.create(PLAYERS, fixed([0.9]), { variant: 'nope' });
    assert.strictEqual(session.variant, 'classic');
  });
});
