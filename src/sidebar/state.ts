import { BluffPublicState } from '../bluff/types';
import { DEFAULT_GAME_ID } from '../games/registry';
import { LudoPublicState } from '../ludo/types';
import { ServerMessage } from '../room/protocol';
import { TicTacToePublicState } from '../tictactoe/shared/types';
import { PersonalizedState } from '../uno/types';
import { GuiMode, UiState, WebviewUiState } from './types';

type GameView = PersonalizedState | LudoPublicState | BluffPublicState | TicTacToePublicState;

const MENU_STATUS = 'Host locally, or toggle Remote and paste a server Join URL.';

export function createMenuState(status = MENU_STATUS, guiMode: GuiMode = 'low'): UiState {
  return {
    screen: 'menu',
    guiMode,
    status,
    joinUrl: '',
    joinUrls: [],
    lobbyPlayers: [],
    canStart: false,
    youAreHost: false,
    yourPlayerId: '',
    yourName: '',
    selectedGame: DEFAULT_GAME_ID,
    gameId: null,
    game: null,
    score: null,
    gameInProgress: false,
  };
}

export function statusOf(value: unknown): string {
  if (value && typeof value === 'object' && 'status' in value && typeof value.status === 'string') {
    return value.status;
  }
  return '';
}

export function lobbyStatus(youAreHost: boolean, joinUrl: string, joinUrls: string[] = []): string {
  if (!youAreHost) {
    return 'Waiting for host to start…';
  }
  if (/127\.0\.0\.1|localhost/i.test(joinUrl)) {
    return `Lobby · only this machine can join (${joinUrl})`;
  }
  if (joinUrls.length > 1) {
    return `Lobby · share ${joinUrl}. If someone cannot connect, try the next address.`;
  }
  return `Lobby · share ${joinUrl}`;
}

export function toWebviewState(
  state: UiState,
  defaultServerUrl: string,
  extensionVersion = 'dev'
): WebviewUiState {
  return {
    screen: state.screen,
    guiMode: state.guiMode,
    status: state.status,
    joinUrl: state.joinUrl,
    joinUrls: state.joinUrls,
    lobbyPlayers: state.lobbyPlayers,
    canStart: state.canStart,
    youAreHost: state.youAreHost,
    yourName: state.yourName,
    selectedGame: state.selectedGame,
    defaultServerUrl,
    extensionVersion,
    gameId: state.gameId,
    game: state.game,
    score: state.score,
  };
}

/** Apply a room message onto UI state. */
export function applyServerMessage(
  state: UiState,
  msg: ServerMessage
): { state: UiState; resumeToken?: string; ended?: boolean } {
  switch (msg.type) {
    case 'lobby': {
      const joinUrls = msg.joinUrls && msg.joinUrls.length > 0 ? msg.joinUrls : [msg.joinUrl];
      const away = msg.players.filter((player) => !player.connected).map((player) => player.name);
      return {
        state: {
          ...state,
          screen: 'lobby',
          lobbyPlayers: msg.players,
          joinUrl: msg.joinUrl,
          joinUrls,
          canStart: msg.canStart,
          youAreHost: msg.youAreHost,
          yourPlayerId: msg.yourPlayerId,
          selectedGame: msg.game || DEFAULT_GAME_ID,
          gameId: null,
          game: null,
          score: null,
          gameInProgress: false,
          status: away.length
            ? `${away.join(', ')} disconnected. Reconnecting…`
            : lobbyStatus(msg.youAreHost, msg.joinUrl, joinUrls),
        },
        resumeToken: msg.resumeToken,
      };
    }
    case 'state':
      return {
        state: {
          ...state,
          screen: 'game',
          gameId: msg.game,
          game: msg.state as GameView,
          score: msg.score ?? state.score,
          gameInProgress: true,
          status: statusOf(msg.state),
        },
        resumeToken: msg.resumeToken,
      };
    case 'gameOver': {
      const game = msg.state as GameView;
      const loserId =
        game && typeof game === 'object' && 'loserId' in game
          ? (game as BluffPublicState).loserId
          : null;
      const drawn =
        game && typeof game === 'object' && 'draw' in game && (game as { draw?: unknown }).draw === true;
      // Bluff elimination ends with a loser; prefer the engine status over "X wins!".
      // Draws have no winnerName — keep engine status or fall back to "Draw!".
      const overStatus =
        loserId && statusOf(game)
          ? statusOf(game)
          : drawn || !msg.winnerName
            ? statusOf(game) || 'Draw!'
            : `${msg.winnerName} wins!`;
      return {
        state: {
          ...state,
          screen: 'game',
          gameId: msg.game,
          game,
          score: msg.score ?? state.score,
          gameInProgress: false,
          status: overStatus,
        },
        resumeToken: msg.resumeToken,
      };
    }
    case 'waiting':
      return {
        state: {
          ...state,
          screen: 'lobby',
          lobbyPlayers: [],
          canStart: false,
          youAreHost: false,
          gameId: null,
          game: null,
          score: null,
          gameInProgress: false,
          status: msg.status,
        },
      };
    case 'error':
      return { state: { ...state, status: msg.reason } };
    case 'ended':
      return { state, ended: true };
    case 'reaction':
      // Ephemeral — handled by the webview directly, not stored in UiState.
      return { state };
  }
}
