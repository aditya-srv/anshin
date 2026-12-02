export type Mark = 'X' | 'O';

export type Cell = Mark | null;

export interface TicTacToePlayer {
  id: string;
  name: string;
  mark: Mark;
}

export interface TicTacToePlayerView {
  id: string;
  name: string;
  mark: Mark;
  connected: boolean;
}

/** Shared public board view used by Classic (and later variants). */
export interface TicTacToePublicState {
  variant: string;
  players: TicTacToePlayerView[];
  board: Cell[];
  size: number;
  currentPlayerId: string;
  yourPlayerId: string;
  yourMark: Mark | null;
  legalCells: number[];
  winningLine: number[] | null;
  /** Infinite only: cells whose mark vanishes on its owner's next move. */
  fadingCells?: number[];
  /** Ultimate only: local board the current player must play in (null = free move). */
  activeBoard?: number | null;
  /** Ultimate only: winner mark of each local board (null = unclaimed or drawn). */
  localWinners?: (Mark | null)[];
  /** Ultimate only: winning line inside each claimed local board. */
  localLines?: (number[] | null)[];
  status: string;
  winnerId: string | null;
  draw: boolean;
  turnDeadline: number | null;
}
