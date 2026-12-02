import { GamePlayer } from '../../games/types';
import { Mark, TicTacToePlayer } from './types';

/** Assign X/O. With `random`, ~50% chance seat 0 is X; otherwise seat 0 is X. */
export function assignMarks(players: GamePlayer[], random?: () => number): TicTacToePlayer[] {
  if (players.length !== 2) {
    throw new Error('Tic Tac Toe needs exactly two players.');
  }
  const flip = random !== undefined && random() < 0.5;
  const firstMark: Mark = flip ? 'O' : 'X';
  const secondMark: Mark = firstMark === 'X' ? 'O' : 'X';
  return [
    { id: players[0].id, name: players[0].name, mark: firstMark },
    { id: players[1].id, name: players[1].name, mark: secondMark },
  ];
}

/** Index of the player who holds X (X always moves first). */
export function xPlayerIndex(players: readonly TicTacToePlayer[]): number {
  const index = players.findIndex((player) => player.mark === 'X');
  return index >= 0 ? index : 0;
}
