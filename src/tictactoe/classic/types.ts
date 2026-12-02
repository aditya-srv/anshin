import { Cell, TicTacToePlayer, TicTacToePublicState } from '../shared/types';

export interface ClassicSession {
  variant: 'classic';
  players: TicTacToePlayer[];
  board: Cell[];
  size: number;
  currentPlayerIndex: number;
  winnerId: string | null;
  draw: boolean;
  winningLine: number[] | null;
  status: string;
}

export type ClassicPublicState = TicTacToePublicState;

export type ClassicResult =
  | { ok: true; session: ClassicSession }
  | { ok: false; reason: string };
