import {
  ApplyResult,
  GameAction,
  GameModule,
  GameOptions,
  GamePlayer,
  PersonalizeContext,
} from '../games/types';
import { classicModule } from './classic/module';
import { ClassicPublicState, ClassicSession } from './classic/types';
import { infiniteModule } from './infinite/module';
import { InfinitePublicState, InfiniteSession } from './infinite/types';
import { ultimateModule } from './ultimate/module';
import { UltimatePublicState, UltimateSession } from './ultimate/types';
import { resolveTicTacToeVariant } from './variants';

type TicTacToeSession = ClassicSession | InfiniteSession | UltimateSession;
type TicTacToeState = ClassicPublicState | InfinitePublicState | UltimatePublicState;

function variantModule(variant: string): GameModule<TicTacToeSession, TicTacToeState> {
  // All variant modules share the GameModule shape; only session/state
  // internals differ, so present them to the facade under one type.
  const module =
    variant === 'infinite' ? infiniteModule : variant === 'ultimate' ? ultimateModule : classicModule;
  return module as unknown as GameModule<TicTacToeSession, TicTacToeState>;
}

export const ticTacToeModule: GameModule<TicTacToeSession, TicTacToeState> & {
  drawn(session: TicTacToeSession): boolean;
} = {
  id: 'tictactoe',
  label: 'Tic Tac Toe',
  minPlayers: 2,
  maxPlayers: 2,
  turnClock: false,
  rematch: true,
  create(players: GamePlayer[], random: () => number, options: GameOptions): TicTacToeSession {
    const variant = resolveTicTacToeVariant(options.variant);
    return variantModule(variant).create(players, random, options) as TicTacToeSession;
  },
  apply(session: TicTacToeSession, playerId: string, action: GameAction): ApplyResult<TicTacToeSession> {
    return variantModule(session.variant).apply(session, playerId, action) as ApplyResult<TicTacToeSession>;
  },
  onTimeout(session: TicTacToeSession, playerId: string, random: () => number): TicTacToeSession {
    return variantModule(session.variant).onTimeout(session, playerId, random) as TicTacToeSession;
  },
  personalize(
    session: TicTacToeSession,
    playerId: string,
    context: PersonalizeContext
  ): TicTacToeState {
    return variantModule(session.variant).personalize(session, playerId, context) as TicTacToeState;
  },
  dropPlayer(session: TicTacToeSession, playerId: string): TicTacToeSession {
    return variantModule(session.variant).dropPlayer(session, playerId) as TicTacToeSession;
  },
  forcePassTurn(session: TicTacToeSession): TicTacToeSession {
    return variantModule(session.variant).forcePassTurn(session) as TicTacToeSession;
  },
  winner(session: TicTacToeSession) {
    return variantModule(session.variant).winner(session);
  },
  drawn(session: TicTacToeSession): boolean {
    if (session.variant === 'infinite') {
      return infiniteModule.drawn(session);
    }
    if (session.variant === 'ultimate') {
      return ultimateModule.drawn(session);
    }
    return classicModule.drawn(session);
  },
  currentPlayerId(session: TicTacToeSession): string {
    return variantModule(session.variant).currentPlayerId(session);
  },
  setStatus(session: TicTacToeSession, status: string): TicTacToeSession {
    return variantModule(session.variant).setStatus(session, status) as TicTacToeSession;
  },
  playerIds(session: TicTacToeSession): string[] {
    return variantModule(session.variant).playerIds(session);
  },
};
