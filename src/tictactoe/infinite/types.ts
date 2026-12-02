import { Cell, Mark, TicTacToePlayer, TicTacToePublicState } from '../shared/types';

export interface InfiniteSession {
  variant: 'infinite';
  players: TicTacToePlayer[];
  board: Cell[];
  size: number;
  currentPlayerIndex: number;
  winnerId: string | null;
  draw: boolean;
  winningLine: number[] | null;
  status: string;
  /** Placement order per mark, oldest first. The board alone cannot encode age. */
  queues: Record<Mark, number[]>;
  /** Successful placements so far; the game is drawn at the move cap. */
  moveCount: number;
}

export type InfinitePublicState = TicTacToePublicState;

export type InfiniteResult =
  | { ok: true; session: InfiniteSession }
  | { ok: false; reason: string };
