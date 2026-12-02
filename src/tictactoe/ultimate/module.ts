import {
  ApplyResult,
  GameAction,
  GameModule,
  GameOptions,
  GamePlayer,
  PersonalizeContext,
} from '../../games/types';
import {
  createGame,
  currentPlayerId,
  dropPlayer,
  forcePassTurn,
  isDrawn,
  personalize,
  placeMark,
  playerIds,
  setStatus,
  winnerOf,
} from './engine';
import { UltimatePublicState, UltimateSession } from './types';

function apply(session: UltimateSession, playerId: string, action: GameAction): ApplyResult<UltimateSession> {
  if (action.type !== 'place') {
    return { ok: false, reason: 'Invalid message.' };
  }
  if (typeof action.board !== 'number' || typeof action.cell !== 'number') {
    return { ok: false, reason: 'Invalid message.' };
  }
  const result = placeMark(session, playerId, action.board, action.cell);
  return result.ok ? { ok: true, session: result.session } : result;
}

/** Ultimate rules plugged into the shared Tic Tac Toe GameModule shape. */
export const ultimateModule: GameModule<UltimateSession, UltimatePublicState> & {
  drawn(session: UltimateSession): boolean;
} = {
  id: 'ultimate',
  label: 'Ultimate',
  minPlayers: 2,
  maxPlayers: 2,
  turnClock: false,
  create(players: GamePlayer[], random: () => number, _options: GameOptions): UltimateSession {
    return createGame(players, random);
  },
  apply,
  onTimeout(session: UltimateSession): UltimateSession {
    return session;
  },
  personalize(session: UltimateSession, playerId: string, context: PersonalizeContext): UltimatePublicState {
    return personalize(session, playerId, context);
  },
  dropPlayer,
  forcePassTurn,
  winner: winnerOf,
  drawn: isDrawn,
  currentPlayerId,
  setStatus,
  playerIds,
};
