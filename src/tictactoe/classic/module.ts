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
import { ClassicPublicState, ClassicSession } from './types';

function apply(session: ClassicSession, playerId: string, action: GameAction): ApplyResult<ClassicSession> {
  if (action.type !== 'place') {
    return { ok: false, reason: 'Invalid message.' };
  }
  if (typeof action.cell !== 'number') {
    return { ok: false, reason: 'Invalid message.' };
  }
  const result = placeMark(session, playerId, action.cell);
  return result.ok ? { ok: true, session: result.session } : result;
}

/** Classic rules plugged into the shared Tic Tac Toe GameModule shape. */
export const classicModule: GameModule<ClassicSession, ClassicPublicState> & {
  drawn(session: ClassicSession): boolean;
} = {
  id: 'classic',
  label: 'Classic',
  minPlayers: 2,
  maxPlayers: 2,
  turnClock: false,
  create(players: GamePlayer[], random: () => number, _options: GameOptions): ClassicSession {
    return createGame(players, random);
  },
  apply,
  onTimeout(session: ClassicSession): ClassicSession {
    return session;
  },
  personalize(session: ClassicSession, playerId: string, context: PersonalizeContext): ClassicPublicState {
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
