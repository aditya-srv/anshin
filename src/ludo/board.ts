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

export interface RadialCell {
  x: number;
  y: number;
  /** Clockwise rotation in degrees for the cell rectangle (matches the arm's angle). */
  angle: number;
  w: number;
  h: number;
  kind: 'track' | 'home' | 'center';
  trackIndex?: number;
  color?: LudoColor;
  homeStep?: number;
  star?: boolean;
  start?: boolean;
  done?: boolean;
}

export interface RadialYard {
  color: LudoColor;
  cx: number;
  cy: number;
  r: number;
  spots: Array<{ x: number; y: number }>;
}

/** True 60° radial geometry for the 6-player hexagon board (normalized 0..size). */
export interface RadialBoard {
  size: number;
  outerRadius: number;
  hubRadius: number;
  cells: RadialCell[];
  yards: RadialYard[];
}

/** Board geometry; the 4-seat cross uses a CSS grid and the 6-seat hexagon uses radial geometry. */
export interface BoardLayout {
  seats: LudoSeats;
  rows: number;
  cols: number;
  cells: BoardCell[];
  yards: YardNest[];
  /** Decorative centre overlay. Only the classic cross uses one. */
  hub: BoardRect | null;
  /** Present on the 6-seat radial hexagon board. */
  radial?: RadialBoard;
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

/* ---------- 6 seats: radial hexagon ---------- */

/*
 * Flat-top regular hexagon with six radial 3×6 arms spaced 60° apart,
 * six circular yards tucked in the wedges between arms, and a central
 * six-wedge home hexagon. Normalized to a 1000×1000 coordinate space.
 */
const RADIAL_SIZE = 1000;
const RADIAL_CENTER = RADIAL_SIZE / 2;
const HEX_OUTER_R = 485;
const HEX_HUB_R = 132;
const HEX_YARD_DIST = 316;
const HEX_YARD_R = 76;
const HEX_SPOT_OFFSET = 27;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function hexLayout(): BoardLayout {
  const cos30 = Math.cos(Math.PI / 6);
  const aHub = HEX_HUB_R * cos30;
  const aOuter = HEX_OUTER_R * cos30;
  const cellW = HEX_HUB_R / 3;
  const cellH = (aOuter - aHub) / 6;

  /** Center of cell (u ∈ {-1,0,1}, v ∈ {0..5}) on arm `armIndex` (0 = top, clockwise). */
  const armCell = (armIndex: number, u: number, v: number) => {
    const deg = -90 + armIndex * 60;
    const rad = (deg * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    const rx = -uy;
    const ry = ux;
    const dist = aHub + (v + 0.5) * cellH;
    return {
      x: round2(RADIAL_CENTER + dist * ux + u * cellW * rx),
      y: round2(RADIAL_CENTER + dist * uy + u * cellW * ry),
      angle: deg + 90,
      w: round2(cellW),
      h: round2(cellH),
    };
  };

  const cells: RadialCell[] = [];

  // 13 track squares per seat: 5 inward on seat's right column (start at v=4),
  // then 6 outward on next arm's left column (star at v=3, offset 8),
  // then tip (u=0, v=5) and outer-right corner (u=+1, v=5) of the next arm.
  for (let seat = 0; seat < 6; seat++) {
    const nextArm = (seat + 1) % 6;
    const steps: ReadonlyArray<readonly [number, number, number]> = [
      [seat, 1, 4], [seat, 1, 3], [seat, 1, 2], [seat, 1, 1], [seat, 1, 0],
      [nextArm, -1, 0], [nextArm, -1, 1], [nextArm, -1, 2], [nextArm, -1, 3], [nextArm, -1, 4], [nextArm, -1, 5],
      [nextArm, 0, 5], [nextArm, 1, 5],
    ];
    steps.forEach(([arm, u, v], offset) => {
      const trackIndex = seat * SIDE + offset;
      const pos = armCell(arm, u, v);
      cells.push({
        ...pos,
        kind: 'track',
        trackIndex,
        color: offset === 0 ? LUDO_COLORS[seat] : undefined,
        start: offset === 0,
        star: offset === STAR_OFFSET,
      });
    });
  }

  // Five home squares per seat along the middle column of its arm, outer (v=4) to inner (v=0).
  LUDO_COLORS.forEach((color, seat) => {
    for (let step = 0; step < HOME_LENGTH; step++) {
      const pos = armCell(seat, 0, 4 - step);
      cells.push({
        ...pos,
        kind: 'home',
        color,
        homeStep: step,
      });
    }
  });

  // Finish square at the centre of the hexagon.
  cells.push({
    x: RADIAL_CENTER,
    y: RADIAL_CENTER,
    angle: 0,
    w: round2(cellW),
    h: round2(cellW),
    kind: 'center',
    done: true,
  });

  // Six circular yards tucked between arm `seat` and arm `seat + 1`.
  const yards: RadialYard[] = LUDO_COLORS.map((color, seat) => {
    const deg = -90 + seat * 60 + 30;
    const rad = (deg * Math.PI) / 180;
    const cx = round2(RADIAL_CENTER + HEX_YARD_DIST * Math.cos(rad));
    const cy = round2(RADIAL_CENTER + HEX_YARD_DIST * Math.sin(rad));
    return {
      color,
      cx,
      cy,
      r: HEX_YARD_R,
      spots: [
        { x: round2(cx - HEX_SPOT_OFFSET), y: round2(cy - HEX_SPOT_OFFSET) },
        { x: round2(cx + HEX_SPOT_OFFSET), y: round2(cy - HEX_SPOT_OFFSET) },
        { x: round2(cx - HEX_SPOT_OFFSET), y: round2(cy + HEX_SPOT_OFFSET) },
        { x: round2(cx + HEX_SPOT_OFFSET), y: round2(cy + HEX_SPOT_OFFSET) },
      ],
    };
  });

  return {
    seats: 6,
    rows: RADIAL_SIZE,
    cols: RADIAL_SIZE,
    cells: [],
    yards: [],
    hub: null,
    radial: {
      size: RADIAL_SIZE,
      outerRadius: HEX_OUTER_R,
      hubRadius: HEX_HUB_R,
      cells,
      yards,
    },
  };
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
