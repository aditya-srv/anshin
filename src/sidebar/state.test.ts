import assert from 'assert';
import { describe, it } from 'node:test';
import { applyServerMessage, createMenuState } from './state';
import { ServerMessage } from '../room/protocol';

const lobby = {
  type: 'lobby',
  players: [],
  joinUrl: 'ws://192.168.1.2:4321',
  joinUrls: [],
  canStart: false,
  youAreHost: true,
  yourPlayerId: 'p1',
  game: 'ludo',
} as ServerMessage;

describe('gameInProgress', () => {
  it('is off on the menu and in the lobby', () => {
    assert.strictEqual(createMenuState().gameInProgress, false);
    assert.strictEqual(applyServerMessage(createMenuState(), lobby).state.gameInProgress, false);
  });

  it('turns on with a live game state and off again when the game is over', () => {
    const live = applyServerMessage(createMenuState(), {
      type: 'state',
      game: 'ludo',
      state: { status: 'Your turn.' },
    } as ServerMessage).state;
    assert.strictEqual(live.gameInProgress, true);

    const over = applyServerMessage(live, {
      type: 'gameOver',
      game: 'ludo',
      state: { status: 'Done.' },
      winnerId: 'p1',
      winnerName: 'Ada',
    } as ServerMessage).state;
    assert.strictEqual(over.gameInProgress, false);
  });

  it('turns off when the room returns to the lobby', () => {
    const live = applyServerMessage(createMenuState(), {
      type: 'state',
      game: 'ludo',
      state: {},
    } as ServerMessage).state;
    assert.strictEqual(applyServerMessage(live, lobby).state.gameInProgress, false);
  });
});
