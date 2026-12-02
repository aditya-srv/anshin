import { Cell, Mark, TicTacToePlayer, TicTacToePublicState } from '../shared/types';

export interface UltimateSession {
  variant: 'ultimate';
  players: TicTacToePlayer[];
  /** All 81 cells, board-major: global index = board * 9 + cell. */
  board: Cell[];
  size: number;
  currentPlayerIndex: number;
  winnerId: string | null;
  draw: boolean;
  /** Meta-board winning line (local board indices), when the game is won. */
  winningLine: number[] | null;
  status: string;
  /** Winner of each local board, or null while unclaimed / drawn. */
  localWinners: (Mark | null)[];
  /** Winning line inside each local board (local cell indices), if claimed. */
  localLines: (number[] | null)[];
  /** Local board the current player is forced into, or null for a free move. */
  activeBoard: number | null;
}

export type UltimatePublicState = TicTacToePublicState;

export type UltimateResult =
  | { ok: true; session: UltimateSession }
  | { ok: false; reason: string };
