export type LudoColor = 'red' | 'green' | 'yellow' | 'blue' | 'purple' | 'orange';

/** Seat order around the board. Seat N takes LUDO_COLORS[N]. */
export const LUDO_COLORS: readonly LudoColor[] = ['red', 'green', 'yellow', 'blue', 'purple', 'orange'];

/** Board size: the classic 4-arm cross (2–4 players) or the 6-arm hexagon (5–6 players). */
export type LudoSeats = 4 | 6;

export type LudoZone = 'yard' | 'track' | 'home' | 'done';

export interface LudoToken {
  id: string;
  playerId: string;
  color: LudoColor;
  /** -1 yard, 0–(lastTrack) track, then five home squares, then done. */
  progress: number;
}

export interface LudoPlayer {
  id: string;
  name: string;
  color: LudoColor;
}

export interface LudoSession {
  players: LudoPlayer[];
  tokens: LudoToken[];
  seats: LudoSeats;
  currentPlayerIndex: number;
  awaiting: 'roll' | 'move';
  dice: number | null;
  consecutiveSixes: number;
  legalTokenIds: string[];
  winnerId: string | null;
  status: string;
  /** Host option: two or more tokens of one color block opponents on that square. */
  blockades: boolean;
  random: () => number;
}

export interface LudoTokenView {
  id: string;
  playerId: string;
  color: LudoColor;
  zone: LudoZone;
  /** Track cell, home step, or yard slot. Null when the token is finished. */
  index: number | null;
}

export interface LudoPlayerView {
  id: string;
  name: string;
  color: LudoColor;
  connected: boolean;
  tokensHome: number;
}

export interface LudoPublicState {
  players: LudoPlayerView[];
  tokens: LudoTokenView[];
  seats: LudoSeats;
  currentPlayerId: string;
  yourPlayerId: string;
  awaiting: 'roll' | 'move';
  dice: number | null;
  consecutiveSixes: number;
  legalTokenIds: string[];
  /** Track indexes with two or more tokens of the same color (blockades on). */
  blockedTrackIndexes: number[];
  status: string;
  winnerId: string | null;
  turnDeadline: number | null;
}
