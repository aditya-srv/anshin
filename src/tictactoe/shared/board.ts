import { Cell, Mark } from './types';

/** Classic 3×3 winning lines (row-major indices). */
export const CLASSIC_LINES: readonly (readonly number[])[] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export function emptyBoard(size: number): Cell[] {
  return Array.from({ length: size * size }, () => null);
}

export function emptyCells(board: readonly Cell[]): number[] {
  const cells: number[] = [];
  for (let i = 0; i < board.length; i++) {
    if (board[i] === null) {
      cells.push(i);
    }
  }
  return cells;
}

export function findWinningLine(
  board: readonly Cell[],
  lines: readonly (readonly number[])[] = CLASSIC_LINES
): number[] | null {
  for (const line of lines) {
    const first = board[line[0] ?? -1];
    if (!first) {
      continue;
    }
    if (line.every((index) => board[index] === first)) {
      return [...line];
    }
  }
  return null;
}

export function boardFull(board: readonly Cell[]): boolean {
  return board.every((cell) => cell !== null);
}

export function oppositeMark(mark: Mark): Mark {
  return mark === 'X' ? 'O' : 'X';
}
