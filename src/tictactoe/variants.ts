export interface TicTacToeVariantInfo {
  id: string;
  title: string;
  summary: string;
}

/** Lobby picker catalog. New variants plug in here and in the module facade. */
export const TICTACTOE_VARIANTS: readonly TicTacToeVariantInfo[] = [
  {
    id: 'classic',
    title: 'Classic',
    summary: 'Standard 3×3. Get three in a row to win. Draw if the board fills with no line.',
  },
  {
    id: 'infinite',
    title: 'Infinite',
    summary: 'Only your 3 newest marks stay. Placing a 4th removes your oldest. Draw after 80 moves.',
  },
  {
    id: 'ultimate',
    title: 'Ultimate',
    summary: 'Nine boards in one. Your move sends your opponent to the matching board. Claim three boards in a row to win. Also known as Super Tic Tac Toe.',
  },
];

export const DEFAULT_TICTACTOE_VARIANT = 'classic';

export function listTicTacToeVariants(): TicTacToeVariantInfo[] {
  return [...TICTACTOE_VARIANTS];
}

export function getTicTacToeVariant(id: string): TicTacToeVariantInfo | undefined {
  return TICTACTOE_VARIANTS.find((variant) => variant.id === id);
}

export function resolveTicTacToeVariant(value: unknown): string {
  if (typeof value === 'string' && getTicTacToeVariant(value)) {
    return value;
  }
  return DEFAULT_TICTACTOE_VARIANT;
}
