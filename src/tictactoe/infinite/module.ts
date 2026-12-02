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
import { InfinitePublicState, InfiniteSession } from './types';

function apply(session: InfiniteSession, playerId: string, action: GameAction): ApplyResult<InfiniteSession> {
  if (action.type !== 'place') {
    return { ok: false, reason: 'Invalid message.' };
  }
  if (typeof action.cell !== 'number') {
    return { ok: false, reason: 'Invalid message.' };
  }
  const result = placeMark(session, playerId, action.cell);
  return result.ok ? { ok: true, session: result.session } : result;
}

/** Infinite rules plugged into the shared Tic Tac Toe GameModule shape. */
export const infiniteModule: GameModule<InfiniteSession, InfinitePublicState> & {
  drawn(session: InfiniteSession): boolean;
} = {
  id: 'infinite',
  label: 'Infinite',
  minPlayers: 2,
  maxPlayers: 2,
  turnClock: false,
  create(players: GamePlayer[], random: () => number, _options: GameOptions): InfiniteSession {
    return createGame(players, random);
  },
  apply,
  onTimeout(session: InfiniteSession): InfiniteSession {
    return session;
  },
  personalize(session: InfiniteSession, playerId: string, context: PersonalizeContext): InfinitePublicState {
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
