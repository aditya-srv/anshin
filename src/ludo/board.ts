import { LUDO_COLORS, LudoColor, LudoSeats } from './types';

/*
 * Rules that depend only on the board size. Every board has one start square per
 * seat, spaced SIDE squares apart on the track, with a safe star 8 squares after
 * each start. The 4-seat cross and the 6-seat hexagon both follow this rule.
 */

/** Track squares per arm. Start squares sit every SIDE squares. */
export const SIDE = 13;
/** The safe star sits this many squares after each start square. */
const STAR_OFFSET = 8;
/** Five home squares lead from the last track square toward the centre. */
export const HOME_LENGTH = 5;

export function trackLengthFor(seats: LudoSeats): number {
  return SIDE * seats;
}

/** Last progress still on the main track before the home column. */
export function lastTrackFor(seats: LudoSeats): number {
  return trackLengthFor(seats) - 2;
}

/** Progress value for a finished token (the centre). */
export function doneProgressFor(seats: LudoSeats): number {
  return lastTrackFor(seats) + HOME_LENGTH + 1;
}

export function startIndexFor(color: LudoColor): number {
  return SIDE * LUDO_COLORS.indexOf(color);
}

export function trackIndexFor(color: LudoColor, progress: number, seats: LudoSeats): number {
  return (startIndexFor(color) + progress) % trackLengthFor(seats);
}

export function isSafeTrack(trackIndex: number): boolean {
  const offset = trackIndex % SIDE;
  return offset === 0 || offset === STAR_OFFSET;
}

export interface BoardCell {
  row: number;
  col: number;
  kind: 'track' | 'home' | 'yard' | 'center';
  trackIndex?: number;
  color?: LudoColor;
  homeStep?: number;
  star?: boolean;
  start?: boolean;
  /** Square inside a yard where tokens wait. */
  nest?: boolean;
  /** The square every finished token lands on. */
  done?: boolean;
}

export interface BoardRect {
  row: number;
  col: number;
  rows: number;
  cols: number;
}

export interface YardNest extends BoardRect {
  color: LudoColor;
}

/** Board geometry only; the renderer draws this as a grid of `rows` × `cols`. */
export interface BoardLayout {
  seats: LudoSeats;
  rows: number;
  cols: number;
  cells: BoardCell[];
  yards: YardNest[];
  /** Decorative centre overlay. Only the classic cross uses one. */
  hub: BoardRect | null;
}

/** Layout constants plus geometry, as sent to the webview. */
export interface BoardPayload extends BoardLayout {
  startIndex: Record<LudoColor, number>;
  trackLength: number;
  lastTrack: number;
  doneProgress: number;
}

type Square = readonly [number, number];

function trackCell(square: Square, trackIndex: number, seats: LudoSeats): BoardCell {
  const seat = trackIndex % SIDE === 0 ? trackIndex / SIDE : -1;
  const color = seat >= 0 && seat < seats ? LUDO_COLORS[seat] : undefined;
  return {
    row: square[0],
    col: square[1],
    kind: 'track',
    trackIndex,
    color,
    start: color !== undefined,
    star: trackIndex % SIDE === STAR_OFFSET,
  };
}

function homeCells(color: LudoColor, squares: ReadonlyArray<Square>): BoardCell[] {
  return squares.map(([row, col], homeStep) => ({ row, col, kind: 'home', color, homeStep }));
}

/* ---------- 4 seats: classic cross ---------- */

/** Clockwise main track. Index 0 is red's start. [row, col], origin top-left. */
const CROSS_TRACK: ReadonlyArray<Square> = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7], [0, 8],
  [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14], [8, 14],
  [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7], [14, 6],
  [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0], [6, 0],
];

/** Five home squares, outer to inner, for each arm. */
const CROSS_HOME: Record<'red' | 'green' | 'yellow' | 'blue', ReadonlyArray<Square>> = {
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
};

/** Each cross yard is a 6×6 corner; the 4×4 inside is the nest where tokens sit. */
const CROSS_CORNERS: ReadonlyArray<{ color: 'red' | 'green' | 'yellow' | 'blue'; row: number; col: number }> = [
  { color: 'red', row: 0, col: 0 },
  { color: 'green', row: 0, col: 9 },
  { color: 'yellow', row: 9, col: 9 },
  { color: 'blue', row: 9, col: 0 },
];

function crossLayout(): BoardLayout {
  const cells: BoardCell[] = [];
  const yards: YardNest[] = [];
  for (const corner of CROSS_CORNERS) {
    for (let row = corner.row; row < corner.row + 6; row++) {
      for (let col = corner.col; col < corner.col + 6; col++) {
        const local = row - corner.row;
        const localCol = col - corner.col;
        const nest = local >= 1 && local <= 4 && localCol >= 1 && localCol <= 4;
        cells.push({ row, col, kind: 'yard', color: corner.color, nest });
      }
    }
    yards.push({ color: corner.color, row: corner.row + 1, col: corner.col + 1, rows: 4, cols: 4 });
  }
  for (let row = 6; row <= 8; row++) {
    for (let col = 6; col <= 8; col++) {
      cells.push({ row, col, kind: 'center', done: row === 7 && col === 7 });
    }
  }
  for (const color of Object.keys(CROSS_HOME) as Array<keyof typeof CROSS_HOME>) {
    cells.push(...homeCells(color, CROSS_HOME[color]));
  }
  CROSS_TRACK.forEach((square, trackIndex) => cells.push(trackCell(square, trackIndex, 4)));
  return { seats: 4, rows: 15, cols: 15, cells, yards, hub: { row: 6, col: 6, rows: 3, cols: 3 } };
}

/* ---------- 6 seats: hexagon ---------- */

/*
 * Flat-top hexagon with six sides of SIDE squares. The six corners are the start
 * squares (red top-left, then clockwise). Coordinates are offset by PAD so the
 * yards outside the corners fit on the grid.
 */
const PAD = 4;
const HEX_CORNERS: ReadonlyArray<Square> = [
  [0, 4], [0, 17], [9, 21], [18, 17], [18, 4], [9, 0],
].map(([row, col]) => [row + PAD, col + PAD] as const);

/** Yard nests sit just outside each start corner, touching it. */
const HEX_YARDS: ReadonlyArray<{ color: LudoColor; row: number; col: number }> = [
  { color: 'red', row: 0, col: 5 },
  { color: 'green', row: 0, col: 21 },
  { color: 'yellow', row: 11, col: 26 },
  { color: 'blue', row: 23, col: 21 },
  { color: 'purple', row: 23, col: 5 },
  { color: 'orange', row: 11, col: 0 },
];

/** Centre square every token finishes on (the middle of the hexagon). */
const HEX_DONE: Square = [13, 14];

/**
 * Squares from `from` (inclusive) toward `to` (exclusive), SIDE of them, moving
 * one orthogonal step at a time and keeping close to the straight line.
 */
function sideSquares(from: Square, to: Square): Square[] {
  const dr = to[0] - from[0];
  const dc = to[1] - from[1];
  const stepR = Math.sign(dr);
  const stepC = Math.sign(dc);
  let remRows = Math.abs(dr);
  let remCols = Math.abs(dc);
  let rowsDone = 0;
  let row = from[0];
  let col = from[1];
  const out: Square[] = [];
  for (let t = 0; t < SIDE; t++) {
    out.push([row, col]);
    const ideal = (Math.abs(dr) * (t + 1)) / SIDE;
    const moveRow = remRows > 0 && (remCols === 0 || ideal - rowsDone >= 0.5);
    if (moveRow) {
      row += stepR;
      remRows--;
      rowsDone++;
    } else if (remCols > 0) {
      col += stepC;
      remCols--;
    }
  }
  return out;
}

function hexLayout(): BoardLayout {
  const ring: Square[] = [];
  HEX_CORNERS.forEach((corner, side) => {
    ring.push(...sideSquares(corner, HEX_CORNERS[(side + 1) % HEX_CORNERS.length]));
  });
  const key = ([row, col]: Square) => `${row},${col}`;
  const ringKeys = new Set(ring.map(key));

  // Interior squares sit strictly between the leftmost and rightmost ring square of their row.
  const rowSpan = new Map<number, [number, number]>();
  for (const [row, col] of ring) {
    const span = rowSpan.get(row);
    if (span) {
      span[0] = Math.min(span[0], col);
      span[1] = Math.max(span[1], col);
    } else {
      rowSpan.set(row, [col, col]);
    }
  }
  const inside = (square: Square): boolean => {
    const span = rowSpan.get(square[0]);
    return span !== undefined && square[1] > span[0] && square[1] < span[1] && !ringKeys.has(key(square));
  };

  const taken = new Set<string>([key(HEX_DONE)]);
  const cells: BoardCell[] = [];
  const hexCenter = [HEX_DONE[0], HEX_DONE[1] + 0.5] as const;

  // Home lane for each seat: five squares inward from the last track square before its start.
  LUDO_COLORS.forEach((color, seat) => {
    let current: Square = ring[(SIDE * seat - 2 + ring.length) % ring.length];
    const lane: Square[] = [];
    for (let step = 0; step < HOME_LENGTH; step++) {
      const options: Square[] = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const next: Square = [current[0] + dr, current[1] + dc];
          if (dr === 0 && dc === 0) continue;
          if (!inside(next) || taken.has(key(next))) continue;
          options.push(next);
        }
      }
      if (options.length === 0) {
        throw new Error(`Ludo hexagon has no room for the ${color} home lane`);
      }
      const orthogonal = (square: Square) =>
        Math.abs(square[0] - current[0]) + Math.abs(square[1] - current[1]) === 1 ? 0 : 1;
      const distance = (square: Square) => Math.hypot(square[0] - hexCenter[0], square[1] - hexCenter[1]);
      options.sort((a, b) => orthogonal(a) - orthogonal(b) || distance(a) - distance(b));
      current = options[0];
      taken.add(key(current));
      lane.push(current);
    }
    cells.push(...homeCells(color, lane));
  });

  ring.forEach((square, trackIndex) => cells.push(trackCell(square, trackIndex, 6)));
  cells.push({ row: HEX_DONE[0], col: HEX_DONE[1], kind: 'center', done: true });

  const yards: YardNest[] = HEX_YARDS.map(({ color, row, col }) => {
    for (let dr = 0; dr < 4; dr++) {
      for (let dc = 0; dc < 4; dc++) {
        cells.push({ row: row + dr, col: col + dc, kind: 'yard', color, nest: true });
      }
    }
    return { color, row, col, rows: 4, cols: 4 };
  });

  const rows = Math.max(...cells.map((cell) => cell.row)) + 1;
  const cols = Math.max(...cells.map((cell) => cell.col)) + 1;
  return { seats: 6, rows, cols, cells, yards, hub: null };
}

/* ---------- public API ---------- */

const layouts = new Map<LudoSeats, BoardLayout>();

/** Board geometry for the given seat count (built once per size). */
export function boardLayout(seats: LudoSeats): BoardLayout {
  let layout = layouts.get(seats);
  if (!layout) {
    layout = seats === 4 ? crossLayout() : hexLayout();
    layouts.set(seats, layout);
  }
  return layout;
}

export function boardPayload(seats: LudoSeats): BoardPayload {
  const startIndex = {} as Record<LudoColor, number>;
  for (const color of LUDO_COLORS) {
    startIndex[color] = startIndexFor(color);
  }
  return {
    ...boardLayout(seats),
    startIndex,
    trackLength: trackLengthFor(seats),
    lastTrack: lastTrackFor(seats),
    doneProgress: doneProgressFor(seats),
  };
}

/** Both boards keyed by seat count, for embedding in the webview. */
export function boardPayloads(): Record<'4' | '6', BoardPayload> {
  return { '4': boardPayload(4), '6': boardPayload(6) };
}
