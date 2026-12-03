import assert from 'assert';
import { describe, it } from 'node:test';
import { createDeck, shuffle } from './deck';
import {
  callChallenge,
  createGame,
  dropPlayer,
  forcePassTurn,
  makeTestGame,
  nextBluffRank,
  passTurn,
  personalize,
  playCards,
} from './engine';
import { bluffModule } from './module';
import { BluffCard, BluffCardRank, BluffRank } from './types';

const PLAYERS = [
  { id: 'p1', name: 'Ada' },
  { id: 'p2', name: 'Bea' },
];

const FOUR = [
  { id: 'p1', name: 'Ada' },
  { id: 'p2', name: 'Bea' },
  { id: 'p3', name: 'Cal' },
  { id: 'p4', name: 'Deb' },
];

function card(id: string, rank: BluffCardRank, suit: BluffCard['suit'] = 'hearts'): BluffCard {
  return { id, rank, suit };
}

function fixed(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[Math.min(index, values.length - 1)];
    index += 1;
    return value;
  };
}

describe('bluff deck', () => {
  it('creates a 54-card deck with 2 jokers', () => {
    const deck = createDeck();
    assert.strictEqual(deck.length, 54);
    assert.strictEqual(new Set(deck.map((item) => item.id)).size, 54);
    assert.strictEqual(deck.filter((item) => item.rank === 'Ace').length, 4);
    assert.strictEqual(deck.filter((item) => item.suit === 'spades').length, 13);
    assert.strictEqual(deck.filter((item) => item.rank === 'Joker').length, 2);
  });

  it('creates two decks with unique ids and 4 jokers', () => {
    const deck = createDeck(2);
    assert.strictEqual(deck.length, 108);
    assert.strictEqual(new Set(deck.map((item) => item.id)).size, 108);
    assert.strictEqual(deck.filter((item) => item.rank === 'Ace').length, 8);
    assert.strictEqual(deck.filter((item) => item.rank === 'Joker').length, 4);
  });

  it('rejects invalid deck counts', () => {
    assert.throws(() => createDeck(0), /1 or 2 decks/);
    assert.throws(() => createDeck(3), /1 or 2 decks/);
  });

  it('shuffles without changing membership', () => {
    const deck = createDeck();
    const ids = deck.map((item) => item.id).sort();
    shuffle(deck, fixed([0.9, 0.1, 0.5, 0.2, 0.8]));
    assert.deepStrictEqual(deck.map((item) => item.id).sort(), ids);
  });
});

const SIX = [
  { id: 'p1', name: 'Ada' },
  { id: 'p2', name: 'Bea' },
  { id: 'p3', name: 'Cal' },
  { id: 'p4', name: 'Deb' },
  { id: 'p5', name: 'Eve' },
  { id: 'p6', name: 'Fay' },
];

describe('bluff deal', () => {
  it('deals all cards across 2–6 players', () => {
    const two = createGame(PLAYERS, fixed([0.2]));
    assert.strictEqual(two.players.reduce((sum, seat) => sum + seat.hand.length, 0), 54);
    assert.strictEqual(two.players[0].hand.length, 27);
    assert.strictEqual(two.players[1].hand.length, 27);

    const three = createGame(
      [
        { id: 'p1', name: 'Ada' },
        { id: 'p2', name: 'Bea' },
        { id: 'p3', name: 'Cal' },
      ],
      fixed([0.1])
    );
    const counts = three.players.map((seat) => seat.hand.length).sort();
    assert.deepStrictEqual(counts, [18, 18, 18]);

    const four = createGame(FOUR, fixed([0.4]));
    const fourCounts = four.players.map((seat) => seat.hand.length).sort();
    assert.deepStrictEqual(fourCounts, [13, 13, 14, 14]);

    const five = createGame(SIX.slice(0, 5), fixed([0.3]));
    const fiveCounts = five.players.map((seat) => seat.hand.length).sort();
    assert.deepStrictEqual(fiveCounts, [10, 11, 11, 11, 11]);

    const six = createGame(SIX, fixed([0.5]));
    const sixCounts = six.players.map((seat) => seat.hand.length).sort();
    assert.deepStrictEqual(sixCounts, [9, 9, 9, 9, 9, 9]);
  });

  it('deals two full decks when deckCount is 2', () => {
    const two = createGame(PLAYERS, fixed([0.2]), 2);
    assert.strictEqual(two.players.reduce((sum, seat) => sum + seat.hand.length, 0), 108);
    assert.strictEqual(two.players[0].hand.length, 54);
    assert.strictEqual(two.players[1].hand.length, 54);

    const four = createGame(FOUR, fixed([0.4]), 2);
    assert.ok(four.players.every((seat) => seat.hand.length === 27));

    const six = createGame(SIX, fixed([0.5]), 2);
    const sixCounts = six.players.map((seat) => seat.hand.length).sort();
    assert.deepStrictEqual(sixCounts, [18, 18, 18, 18, 18, 18]);
  });

  it('rejects invalid player counts', () => {
    assert.throws(() => createGame([{ id: 'p1', name: 'Ada' }]), /2 to 6/);
    assert.throws(
      () =>
        createGame([
          ...SIX,
          { id: 'p7', name: 'Gus' },
        ]),
      /2 to 6/
    );
  });

  it('rejects invalid deck counts', () => {
    assert.throws(() => createGame(PLAYERS, fixed([0.1]), 0), /1 or 2 decks/);
    assert.throws(() => createGame(PLAYERS, fixed([0.1]), 3), /1 or 2 decks/);
  });
});

describe('bluff play and challenge', () => {
  it('allows any declared rank and hides actual cards in personalize', () => {
    const session = makeTestGame({
      players: [
        {
          id: 'p1',
          name: 'Ada',
          hand: [card('c1', 'King'), card('c2', 'King'), card('c3', '2')],
        },
        { id: 'p2', name: 'Bea', hand: [card('c4', 'Ace')] },
      ],
      currentPlayerIndex: 0,
    });

    const played = playCards(session, 'p1', ['c1', 'c2'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    assert.strictEqual(played.session.lastPlay?.declaredRank, 'Ace');
    assert.strictEqual(played.session.lastPlay?.quantity, 2);
    assert.strictEqual(played.session.lastPlay?.cards[0].rank, 'King');
    assert.strictEqual(played.session.discardPile.length, 2);
    assert.strictEqual(played.session.currentPlayerIndex, 1);

    const view = personalize(played.session, 'p2');
    assert.strictEqual(view.lastPlay?.declaredRank, 'Ace');
    assert.strictEqual(view.lastPlay?.quantity, 2);
    assert.ok(!('cards' in (view.lastPlay as object)));
    assert.deepStrictEqual(view.lastPlay?.challengeCardIds, ['c1', 'c2']);
    assert.strictEqual(view.opponents[0].cardCount, 1);
    assert.strictEqual(view.canChallenge, true);
    assert.deepStrictEqual(
      view.hand.map((item) => item.id),
      ['c4']
    );

    // Non-challenger seats do not receive pickable card ids.
    const accusedView = personalize(played.session, 'p1');
    assert.strictEqual(accusedView.canChallenge, false);
    assert.ok(!('challengeCardIds' in (accusedView.lastPlay as object)));
  });

  it('rejects invalid selections and out-of-turn plays', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', '3'), card('c2', '4')] },
        { id: 'p2', name: 'Bea', hand: [card('c3', '5')] },
      ],
    });
    assert.strictEqual(playCards(session, 'p2', ['c3'], '5').ok, false);
    assert.strictEqual(playCards(session, 'p1', [], '5').ok, false);
    assert.strictEqual(playCards(session, 'p1', ['c1', 'c2', 'c1'], '5').ok, false);
    assert.strictEqual(playCards(session, 'p1', ['missing'], '5').ok, false);
    assert.strictEqual(playCards(session, 'p1', ['c1', 'c2', 'x', 'y', 'z'], '5').ok, false);
  });

  it('allows playing more than four cards from the hand', () => {
    const session = makeTestGame({
      players: [
        {
          id: 'p1',
          name: 'Ada',
          hand: [
            card('c1', '2'),
            card('c2', '3'),
            card('c3', '4'),
            card('c4', '5'),
            card('c5', '6'),
            card('c6', '7'),
          ],
        },
        { id: 'p2', name: 'Bea', hand: [card('c7', '8')] },
      ],
    });
    const played = playCards(session, 'p1', ['c1', 'c2', 'c3', 'c4', 'c5'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    assert.strictEqual(played.session.lastPlay?.quantity, 5);
    assert.strictEqual(played.session.discardPile.length, 5);
    assert.strictEqual(played.session.players[0].hand.length, 1);
  });

  it('locks declared rank to the previous claim until the pile clears', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', '2'), card('c2', '3')] },
        { id: 'p2', name: 'Bea', hand: [card('c3', '4'), card('c4', '5')] },
      ],
    });
    const first = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(first.ok, true);
    if (!first.ok) {
      return;
    }
    const wrongRank = playCards(first.session, 'p2', ['c3'], 'King');
    assert.strictEqual(wrongRank.ok, false);
    if (wrongRank.ok) {
      return;
    }
    assert.match(wrongRank.reason, /Must declare Ace/);

    const sameRank = playCards(first.session, 'p2', ['c3'], 'Ace');
    assert.strictEqual(sameRank.ok, true);
    if (!sameRank.ok) {
      return;
    }
    assert.strictEqual(sameRank.session.lastPlay?.declaredRank, 'Ace');
    assert.strictEqual(sameRank.session.claimedRank, 'Ace');
    assert.strictEqual(sameRank.session.discardPile.length > 0, true);
    assert.strictEqual(personalize(sameRank.session, 'p1').claimedRank, 'Ace');
    assert.strictEqual(personalize(sameRank.session, 'p1').discardCount > 0, true);

    // Rank stays locked when the turn returns to the player who started the pile,
    // until a challenge empties the upper pile.
    const backToStarter = playCards(sameRank.session, 'p1', ['c2'], 'King');
    assert.strictEqual(backToStarter.ok, false);
    if (!backToStarter.ok) {
      assert.match(backToStarter.reason, /Must declare Ace/);
    }

    const starterSameRank = playCards(sameRank.session, 'p1', ['c2'], 'Ace');
    assert.strictEqual(starterSameRank.ok, true);
    if (!starterSameRank.ok) {
      return;
    }
    assert.strictEqual(starterSameRank.session.claimedRank, 'Ace');
    assert.strictEqual(starterSameRank.session.discardPile.length > 0, true);
  });

  it('catches a bluff and gives the pile to the accused', () => {
    let session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', 'King'), card('c2', '2')] },
        { id: 'p2', name: 'Bea', hand: [card('c3', 'Ace')] },
      ],
      discardPile: [card('old', 'Queen')],
    });
    const played = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const challenged = callChallenge(played.session, 'p2', 'c1');
    assert.strictEqual(challenged.ok, true);
    if (!challenged.ok) {
      return;
    }
    assert.strictEqual(challenged.session.lastChallenge?.wasBluff, true);
    assert.match(challenged.session.lastChallenge?.message ?? '', /BLUFF CAUGHT/);
    assert.deepStrictEqual(
      challenged.session.lastChallenge?.revealedCards.map((item) => item.id),
      ['c1']
    );
    assert.strictEqual(challenged.session.discardPile.length, 0);
    assert.strictEqual(challenged.session.claimedRank, null);
    assert.strictEqual(challenged.session.players[0].hand.length, 3); // leftover 2 + King + Queen
    assert.strictEqual(challenged.session.currentPlayerIndex, 1); // challenger Bea plays next
  });

  it('punishes a wrong challenge', () => {
    let session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', 'Ace'), card('c2', '2')] },
        { id: 'p2', name: 'Bea', hand: [card('c3', 'King')] },
      ],
      discardPile: [card('old', '3')],
    });
    const played = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const challenged = callChallenge(played.session, 'p2', 'c1');
    assert.strictEqual(challenged.ok, true);
    if (!challenged.ok) {
      return;
    }
    assert.strictEqual(challenged.session.lastChallenge?.wasBluff, false);
    assert.match(challenged.session.lastChallenge?.message ?? '', /WRONG CHALLENGE/);
    assert.strictEqual(challenged.session.claimedRank, null);
    assert.strictEqual(challenged.session.players[1].hand.length, 3);
    assert.strictEqual(challenged.session.currentPlayerIndex, 0); // accused Ada plays next
  });

  describe('turn after a challenge with 3+ players', () => {
    // Seats: Ada(0) Bea(1) Cal(2) Deb(3). Bea plays one card as an Ace.
    function setup(playedRank: BluffRank) {
      const session = makeTestGame({
        players: [
          { id: 'p1', name: 'Ada', hand: [card('a1', '2'), card('a2', '3')] },
          { id: 'p2', name: 'Bea', hand: [card('b1', playedRank), card('b2', '4')] },
          { id: 'p3', name: 'Cal', hand: [card('c1', '5'), card('c2', '6')] },
          { id: 'p4', name: 'Deb', hand: [card('d1', '7'), card('d2', '8')] },
        ],
        currentPlayerIndex: 1,
      });
      const played = playCards(session, 'p2', ['b1'], 'Ace');
      assert.strictEqual(played.ok, true);
      if (!played.ok) {
        throw new Error('play failed');
      }
      return played.session;
    }

    function turnId(session: ReturnType<typeof setup>): string {
      return session.players[session.currentPlayerIndex].id;
    }

    it('right challenge by the next seat: accused collects, challenger plays', () => {
      const challenged = callChallenge(setup('King'), 'p3', 'b1');
      assert.strictEqual(challenged.ok, true);
      if (!challenged.ok) {
        return;
      }
      assert.strictEqual(challenged.session.lastChallenge?.collectorId, 'p2');
      assert.strictEqual(turnId(challenged.session), 'p3');
    });

    it('wrong challenge by the next seat: challenger collects, accused plays', () => {
      const challenged = callChallenge(setup('Ace'), 'p3', 'b1');
      assert.strictEqual(challenged.ok, true);
      if (!challenged.ok) {
        return;
      }
      assert.strictEqual(challenged.session.lastChallenge?.collectorId, 'p3');
      assert.strictEqual(turnId(challenged.session), 'p2');
    });

    it('right challenge after a pass: accused collects, challenger (not the passer) plays', () => {
      const passed = passTurn(setup('King'), 'p3');
      assert.strictEqual(passed.ok, true);
      if (!passed.ok) {
        return;
      }
      const challenged = callChallenge(passed.session, 'p4', 'b1');
      assert.strictEqual(challenged.ok, true);
      if (!challenged.ok) {
        return;
      }
      assert.strictEqual(challenged.session.lastChallenge?.collectorId, 'p2');
      assert.strictEqual(turnId(challenged.session), 'p4');
    });

    it('wrong challenge after a pass: challenger collects, accused plays', () => {
      const passed = passTurn(setup('Ace'), 'p3');
      assert.strictEqual(passed.ok, true);
      if (!passed.ok) {
        return;
      }
      const challenged = callChallenge(passed.session, 'p4', 'b1');
      assert.strictEqual(challenged.ok, true);
      if (!challenged.ok) {
        return;
      }
      assert.strictEqual(challenged.session.lastChallenge?.collectorId, 'p4');
      assert.strictEqual(turnId(challenged.session), 'p2');
    });

    it('wrong challenge on an emptying play: accused is out, turn moves to the next active seat', () => {
      const session = makeTestGame({
        players: [
          { id: 'p1', name: 'Ada', hand: [card('a1', '2')] },
          { id: 'p2', name: 'Bea', hand: [card('b1', 'Ace')] },
          { id: 'p3', name: 'Cal', hand: [card('c1', '5')] },
          { id: 'p4', name: 'Deb', hand: [card('d1', '7')] },
        ],
        currentPlayerIndex: 1,
      });
      const played = playCards(session, 'p2', ['b1'], 'Ace');
      assert.strictEqual(played.ok, true);
      if (!played.ok) {
        return;
      }
      const challenged = callChallenge(played.session, 'p3', 'b1');
      assert.strictEqual(challenged.ok, true);
      if (!challenged.ok) {
        return;
      }
      assert.strictEqual(challenged.session.winnerId, null);
      assert.strictEqual(challenged.session.players[1].hand.length, 0);
      assert.strictEqual(turnId(challenged.session), 'p3');
    });
  });

  it('judges only the selected card when a mixed play is challenged', () => {
    const session = makeTestGame({
      players: [
        {
          id: 'p1',
          name: 'Ada',
          hand: [card('c1', 'Ace'), card('c2', 'King'), card('c3', '2')],
        },
        { id: 'p2', name: 'Bea', hand: [card('c4', '3')] },
      ],
      discardPile: [card('old', 'Queen')],
    });
    const played = playCards(session, 'p1', ['c1', 'c2'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }

    // Picking the truthful Ace fails the challenge even though a King was also played.
    // Wrong challenges reveal the whole last play to the table.
    const miss = callChallenge(played.session, 'p2', 'c1');
    assert.strictEqual(miss.ok, true);
    if (!miss.ok) {
      return;
    }
    assert.strictEqual(miss.session.lastChallenge?.wasBluff, false);
    assert.deepStrictEqual(
      miss.session.lastChallenge?.revealedCards.map((item) => item.rank),
      ['Ace', 'King']
    );

    const again = playCards(
      makeTestGame({
        players: [
          {
            id: 'p1',
            name: 'Ada',
            hand: [card('c1', 'Ace'), card('c2', 'King'), card('c3', '2')],
          },
          { id: 'p2', name: 'Bea', hand: [card('c4', '3')] },
        ],
        discardPile: [card('old', 'Queen')],
      }),
      'p1',
      ['c1', 'c2'],
      'Ace'
    );
    assert.strictEqual(again.ok, true);
    if (!again.ok) {
      return;
    }
    const hit = callChallenge(again.session, 'p2', 'c2');
    assert.strictEqual(hit.ok, true);
    if (!hit.ok) {
      return;
    }
    assert.strictEqual(hit.session.lastChallenge?.wasBluff, true);
    assert.deepStrictEqual(
      hit.session.lastChallenge?.revealedCards.map((item) => item.id),
      ['c2']
    );
  });

  it('rejects challenges without a valid selected card', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', '2')] },
        { id: 'p2', name: 'Bea', hand: [card('c2', '3')] },
      ],
    });
    const played = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    assert.strictEqual(callChallenge(played.session, 'p2', '').ok, false);
    assert.strictEqual(callChallenge(played.session, 'p2', 'missing').ok, false);
  });

  it('blocks challenges after a newer play and blocks empty discard challenges', () => {
    let session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', '2'), card('c2', '3')] },
        { id: 'p2', name: 'Bea', hand: [card('c3', '4'), card('c4', '5')] },
      ],
    });
    assert.strictEqual(callChallenge(session, 'p1', 'c1').ok, false);

    const first = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(first.ok, true);
    if (!first.ok) {
      return;
    }
    const second = playCards(first.session, 'p2', ['c3'], 'Ace');
    assert.strictEqual(second.ok, true);
    if (!second.ok) {
      return;
    }
    // Only the latest play is challengeable, and only by the current seat (p1).
    assert.strictEqual(callChallenge(second.session, 'p2', 'c3').ok, false);
    assert.strictEqual(second.session.lastPlay?.playerId, 'p2');
  });
});

describe('bluff out and final challenge', () => {
  it('ends with the last card-holder losing when the other empties (2 players)', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', 'Ace')] },
        { id: 'p2', name: 'Bea', hand: [card('c2', 'King'), card('c3', '2')] },
      ],
    });
    const played = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    assert.strictEqual(played.session.winnerId, null);
    assert.strictEqual(played.session.pendingWinPlayerId, 'p1');

    const next = playCards(played.session, 'p2', ['c2'], 'Ace');
    assert.strictEqual(next.ok, true);
    if (!next.ok) {
      return;
    }
    assert.strictEqual(next.session.winnerId, 'p1');
    assert.strictEqual(next.session.loserId, 'p2');
    assert.match(next.session.status, /Bea loses/);
  });

  it('marks the emptier out and the last holder loses after a wrong challenge', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', 'Ace')] },
        { id: 'p2', name: 'Bea', hand: [card('c2', 'King')] },
      ],
    });
    const played = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const challenged = callChallenge(played.session, 'p2', 'c1');
    assert.strictEqual(challenged.ok, true);
    if (!challenged.ok) {
      return;
    }
    assert.strictEqual(challenged.session.winnerId, 'p1');
    assert.strictEqual(challenged.session.loserId, 'p2');
    assert.strictEqual(challenged.session.lastChallenge?.wasBluff, false);
  });

  it('keeps playing when a final bluff is caught', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', 'King')] },
        { id: 'p2', name: 'Bea', hand: [card('c2', 'Ace')] },
      ],
      discardPile: [card('old', '2')],
    });
    const played = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const challenged = callChallenge(played.session, 'p2', 'c1');
    assert.strictEqual(challenged.ok, true);
    if (!challenged.ok) {
      return;
    }
    assert.strictEqual(challenged.session.winnerId, null);
    assert.strictEqual(challenged.session.loserId, null);
    assert.ok(challenged.session.players[0].hand.length > 0);
    assert.strictEqual(challenged.session.pendingWinPlayerId, null);
  });

  it('continues after the first empty hand when 3+ players remain active', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', 'Ace')] },
        { id: 'p2', name: 'Bea', hand: [card('c2', 'King'), card('c3', '2')] },
        { id: 'p3', name: 'Cal', hand: [card('c4', '3'), card('c5', '4')] },
      ],
    });
    const played = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const passed = passTurn(played.session, 'p2');
    assert.strictEqual(passed.ok, true);
    if (!passed.ok) {
      return;
    }
    assert.strictEqual(passed.session.winnerId, null);
    assert.strictEqual(passed.session.loserId, null);
    assert.strictEqual(passed.session.pendingWinPlayerId, null);
    assert.match(passed.session.status, /Ada is out/);
    // Bea passed after confirming Ada out; turn should be Cal (skip empty Ada).
    assert.strictEqual(passed.session.players[passed.session.currentPlayerIndex].id, 'p3');
  });

  it('ends when the second of three players goes out', () => {
    let session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [] },
        { id: 'p2', name: 'Bea', hand: [card('c2', 'Ace')] },
        { id: 'p3', name: 'Cal', hand: [card('c3', 'King'), card('c4', '2')] },
      ],
      currentPlayerIndex: 1,
      pendingWinPlayerId: null,
    });
    const played = playCards(session, 'p2', ['c2'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const passed = passTurn(played.session, 'p3');
    assert.strictEqual(passed.ok, true);
    if (!passed.ok) {
      return;
    }
    assert.strictEqual(passed.session.winnerId, 'p2');
    assert.strictEqual(passed.session.loserId, 'p3');
    assert.match(passed.session.status, /Cal loses/);
  });

  it('settles a pending out on forcePassTurn', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [] },
        { id: 'p2', name: 'Bea', hand: [card('c2', 'King')] },
      ],
      currentPlayerIndex: 1,
      pendingWinPlayerId: 'p1',
      lastPlay: {
        playerId: 'p1',
        playerName: 'Ada',
        declaredRank: 'Ace',
        quantity: 1,
        cards: [card('c1', 'Ace')],
      },
      discardPile: [card('c1', 'Ace')],
    });
    const next = forcePassTurn(session);
    assert.strictEqual(next.winnerId, 'p1');
    assert.strictEqual(next.loserId, 'p2');
  });

  it('lets the current player pass to the next seat', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', '2')] },
        { id: 'p2', name: 'Bea', hand: [card('c2', '3')] },
      ],
      currentPlayerIndex: 0,
    });
    const passed = passTurn(session, 'p1');
    assert.strictEqual(passed.ok, true);
    if (!passed.ok) {
      return;
    }
    assert.strictEqual(passed.session.currentPlayerIndex, 1);
    assert.match(passed.session.status, /passed/);
    assert.strictEqual(passTurn(session, 'p2').ok, false);
  });

  it('marks pending out when the next seat passes (2 players → last loses)', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [] },
        { id: 'p2', name: 'Bea', hand: [card('c2', 'King')] },
      ],
      currentPlayerIndex: 1,
      pendingWinPlayerId: 'p1',
      lastPlay: {
        playerId: 'p1',
        playerName: 'Ada',
        declaredRank: 'Ace',
        quantity: 1,
        cards: [card('c1', 'Ace')],
      },
      discardPile: [card('c1', 'Ace')],
    });
    const passed = passTurn(session, 'p2');
    assert.strictEqual(passed.ok, true);
    if (!passed.ok) {
      return;
    }
    assert.strictEqual(passed.session.winnerId, 'p1');
    assert.strictEqual(passed.session.loserId, 'p2');
  });
});

describe('bluff all-pass pile burn', () => {
  it('burns the pile when every other seat passes and gives the lead to the first passer', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('a1', '2'), card('a2', '3')] },
        { id: 'p2', name: 'Bea', hand: [card('b1', '4'), card('b2', '5')] },
        { id: 'p3', name: 'Cal', hand: [card('c1', '6'), card('c2', '7')] },
      ],
      currentPlayerIndex: 0,
    });
    const played = playCards(session, 'p1', ['a1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    assert.strictEqual(played.session.discardPile.length, 1);

    const firstPass = passTurn(played.session, 'p2');
    assert.strictEqual(firstPass.ok, true);
    if (!firstPass.ok) {
      return;
    }
    assert.strictEqual(firstPass.session.discardPile.length, 1);
    assert.strictEqual(firstPass.session.passStarterId, 'p2');
    assert.strictEqual(firstPass.session.consecutivePassCount, 1);
    assert.strictEqual(firstPass.session.players[firstPass.session.currentPlayerIndex].id, 'p3');

    const secondPass = passTurn(firstPass.session, 'p3');
    assert.strictEqual(secondPass.ok, true);
    if (!secondPass.ok) {
      return;
    }
    assert.strictEqual(secondPass.session.discardPile.length, 0);
    assert.strictEqual(secondPass.session.lastPlay, null);
    assert.strictEqual(secondPass.session.claimedRank, null);
    assert.strictEqual(secondPass.session.passStarterId, null);
    assert.strictEqual(secondPass.session.consecutivePassCount, 0);
    assert.strictEqual(secondPass.session.players[secondPass.session.currentPlayerIndex].id, 'p2');
    assert.match(secondPass.session.status, /pile discarded/);
    // Burned cards left the game — nobody collected them.
    assert.strictEqual(
      secondPass.session.players.reduce((sum, seat) => sum + seat.hand.length, 0),
      5
    );

    const freeLead = playCards(secondPass.session, 'p2', ['b1'], 'King');
    assert.strictEqual(freeLead.ok, true);
    if (!freeLead.ok) {
      return;
    }
    assert.strictEqual(freeLead.session.lastPlay?.declaredRank, 'King');
  });

  it('resets pass tracking when someone plays mid-sequence', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('a1', '2'), card('a2', '3')] },
        { id: 'p2', name: 'Bea', hand: [card('b1', '4'), card('b2', '5')] },
        { id: 'p3', name: 'Cal', hand: [card('c1', '6'), card('c2', '7')] },
      ],
    });
    const played = playCards(session, 'p1', ['a1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const passed = passTurn(played.session, 'p2');
    assert.strictEqual(passed.ok, true);
    if (!passed.ok) {
      return;
    }
    assert.strictEqual(passed.session.consecutivePassCount, 1);

    const continued = playCards(passed.session, 'p3', ['c1'], 'Ace');
    assert.strictEqual(continued.ok, true);
    if (!continued.ok) {
      return;
    }
    assert.strictEqual(continued.session.passStarterId, null);
    assert.strictEqual(continued.session.consecutivePassCount, 0);
    assert.strictEqual(continued.session.discardPile.length, 2);
  });

  it('resets pass tracking after a challenge', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('a1', 'King'), card('a2', '3')] },
        { id: 'p2', name: 'Bea', hand: [card('b1', '4'), card('b2', '5')] },
        { id: 'p3', name: 'Cal', hand: [card('c1', '6'), card('c2', '7')] },
      ],
    });
    const played = playCards(session, 'p1', ['a1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const passed = passTurn(played.session, 'p2');
    assert.strictEqual(passed.ok, true);
    if (!passed.ok) {
      return;
    }
    const challenged = callChallenge(passed.session, 'p3', 'a1');
    assert.strictEqual(challenged.ok, true);
    if (!challenged.ok) {
      return;
    }
    assert.strictEqual(challenged.session.passStarterId, null);
    assert.strictEqual(challenged.session.consecutivePassCount, 0);
    assert.ok(challenged.session.players[0].hand.length > 1);
  });

  it('burns via forcePassTurn timeouts the same way', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('a1', '2'), card('a2', '3')] },
        { id: 'p2', name: 'Bea', hand: [card('b1', '4'), card('b2', '5')] },
        { id: 'p3', name: 'Cal', hand: [card('c1', '6'), card('c2', '7')] },
      ],
    });
    const played = playCards(session, 'p1', ['a1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const timed = forcePassTurn(played.session);
    assert.strictEqual(timed.passStarterId, 'p2');
    assert.strictEqual(timed.consecutivePassCount, 1);

    const burned = forcePassTurn(timed);
    assert.strictEqual(burned.discardPile.length, 0);
    assert.strictEqual(burned.lastPlay, null);
    assert.strictEqual(burned.players[burned.currentPlayerIndex].id, 'p2');
    assert.match(burned.status, /pile discarded/);
  });

  it('burns after one pass in a 2-player game and lets the passer lead', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('a1', '2'), card('a2', '3')] },
        { id: 'p2', name: 'Bea', hand: [card('b1', '4'), card('b2', '5')] },
      ],
    });
    const played = playCards(session, 'p1', ['a1'], 'Queen');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const passed = passTurn(played.session, 'p2');
    assert.strictEqual(passed.ok, true);
    if (!passed.ok) {
      return;
    }
    assert.strictEqual(passed.session.discardPile.length, 0);
    assert.strictEqual(passed.session.lastPlay, null);
    assert.strictEqual(passed.session.claimedRank, null);
    assert.strictEqual(passed.session.players[passed.session.currentPlayerIndex].id, 'p2');

    const freeLead = playCards(passed.session, 'p2', ['b1'], '2');
    assert.strictEqual(freeLead.ok, true);
  });

  it('does not count the last-play seat pass toward the burn threshold', () => {
    const mid = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('a1', '2'), card('a2', '3')] },
        { id: 'p2', name: 'Bea', hand: [card('b1', '4'), card('b2', '5')] },
        { id: 'p3', name: 'Cal', hand: [card('c1', '6'), card('c2', '7')] },
      ],
      currentPlayerIndex: 0,
      discardPile: [card('old', 'Ace')],
      lastPlay: {
        playerId: 'p1',
        playerName: 'Ada',
        declaredRank: 'Ace',
        quantity: 1,
        cards: [card('old', 'Ace')],
      },
      claimedRank: 'Ace',
      passStarterId: 'p2',
      consecutivePassCount: 1,
    });
    // Ada (last play) passes with one other pass already — must not burn (need 2 others).
    const lastPlayPass = passTurn(mid, 'p1');
    assert.strictEqual(lastPlayPass.ok, true);
    if (!lastPlayPass.ok) {
      return;
    }
    assert.strictEqual(lastPlayPass.session.discardPile.length, 1);
    assert.strictEqual(lastPlayPass.session.consecutivePassCount, 1);
    assert.strictEqual(lastPlayPass.session.passStarterId, 'p2');
    assert.strictEqual(lastPlayPass.session.players[lastPlayPass.session.currentPlayerIndex].id, 'p2');
  });
});

describe('bluff dropPlayer pile cleanup', () => {
  it('burns the pile when the last-play seat leaves', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('a1', '2')] },
        { id: 'p2', name: 'Bea', hand: [card('b1', '3')] },
        { id: 'p3', name: 'Cal', hand: [card('c1', '4')] },
      ],
      currentPlayerIndex: 1,
      discardPile: [card('old', 'Ace'), card('x', 'King')],
      lastPlay: {
        playerId: 'p1',
        playerName: 'Ada',
        declaredRank: 'Ace',
        quantity: 1,
        cards: [card('old', 'Ace')],
      },
      claimedRank: 'Ace',
      passStarterId: 'p2',
      consecutivePassCount: 1,
    });
    const next = dropPlayer(session, 'p1');
    assert.strictEqual(next.discardPile.length, 0);
    assert.strictEqual(next.lastPlay, null);
    assert.strictEqual(next.claimedRank, null);
    assert.strictEqual(next.passStarterId, null);
    assert.strictEqual(next.consecutivePassCount, 0);
    assert.match(next.status, /Pile discarded/);
    assert.strictEqual(next.players.length, 2);
  });

  it('resets pass counters on drop so a mid-chain leave cannot premature-burn', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('a1', '2')] },
        { id: 'p2', name: 'Bea', hand: [card('b1', '3')] },
        { id: 'p3', name: 'Cal', hand: [card('c1', '4')] },
        { id: 'p4', name: 'Deb', hand: [card('d1', '5')] },
      ],
      currentPlayerIndex: 2,
      discardPile: [card('old', 'Ace')],
      lastPlay: {
        playerId: 'p1',
        playerName: 'Ada',
        declaredRank: 'Ace',
        quantity: 1,
        cards: [card('old', 'Ace')],
      },
      claimedRank: 'Ace',
      passStarterId: 'p2',
      consecutivePassCount: 2,
    });
    // Bea leaves mid pass-chain; counters must reset (required would shrink to 2).
    const next = dropPlayer(session, 'p2');
    assert.strictEqual(next.passStarterId, null);
    assert.strictEqual(next.consecutivePassCount, 0);
    assert.strictEqual(next.discardPile.length, 1);
    assert.ok(next.lastPlay);
    const passed = passTurn(next, next.players[next.currentPlayerIndex].id);
    assert.strictEqual(passed.ok, true);
    if (!passed.ok) {
      return;
    }
    // One pass after reset should not burn (still need all other active seats).
    assert.strictEqual(passed.session.discardPile.length, 1);
    assert.strictEqual(passed.session.consecutivePassCount, 1);
  });
});

describe('bluff drop and module', () => {
  it('awards the last remaining player on forfeit leave', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', '2')] },
        { id: 'p2', name: 'Bea', hand: [card('c2', '3')] },
      ],
    });
    const next = dropPlayer(session, 'p2');
    assert.strictEqual(next.winnerId, 'p1');
    assert.strictEqual(next.loserId, null);
  });

  it('maps module actions and keeps private cards out of personalize', () => {
    const session = createGame(PLAYERS, fixed([0.3]));
    const me = session.players[session.currentPlayerIndex];
    const cardIds = me.hand.slice(0, 1).map((item) => item.id);
    const applied = bluffModule.apply(session, me.id, {
      type: 'play',
      cardIds,
      rank: 'Queen',
    });
    assert.strictEqual(applied.ok, true);
    if (!applied.ok) {
      return;
    }
    const other = applied.session.players.find((player) => player.id !== me.id)!;
    const view = bluffModule.personalize(applied.session, other.id, {
      turnDeadline: null,
      connected: () => true,
    });
    assert.strictEqual(view.canChallenge, true);
    assert.ok(view.lastPlay);
    assert.strictEqual(
      Object.keys(view.lastPlay).sort().join(','),
      'challengeCardIds,declaredRank,playerId,playerName,quantity'
    );
    assert.deepStrictEqual(view.lastPlay.challengeCardIds, cardIds);
    const raw = JSON.stringify(view.lastPlay);
    assert.ok(!raw.includes('suit'));
    assert.ok(!raw.includes('"rank"'));
  });

  it('honors deckCount from create options', () => {
    const one = bluffModule.create(PLAYERS, fixed([0.2]), {});
    assert.strictEqual(one.players.reduce((sum, seat) => sum + seat.hand.length, 0), 54);

    const two = bluffModule.create(PLAYERS, fixed([0.2]), { deckCount: 2 });
    assert.strictEqual(two.players.reduce((sum, seat) => sum + seat.hand.length, 0), 108);

    const fallback = bluffModule.create(PLAYERS, fixed([0.2]), { deckCount: 9 });
    assert.strictEqual(fallback.players.reduce((sum, seat) => sum + seat.hand.length, 0), 54);
  });

  it('enables the turn clock and forwards deadlines', () => {
    assert.strictEqual(bluffModule.turnClock, true);
    const session = createGame(PLAYERS, fixed([0.2]));
    const view = bluffModule.personalize(session, 'p1', {
      turnDeadline: 12345,
      connected: () => true,
    });
    assert.strictEqual(view.turnDeadline, 12345);
    assert.strictEqual(view.stats, null);
  });

  it('honors claimMode next from create options', () => {
    const same = bluffModule.create(PLAYERS, fixed([0.2]), {});
    assert.strictEqual(same.claimMode, 'same');
    const next = bluffModule.create(PLAYERS, fixed([0.2]), { claimMode: 'next' });
    assert.strictEqual(next.claimMode, 'next');
  });
});

describe('bluff next-rank claims', () => {
  it('wraps King to Ace', () => {
    assert.strictEqual(nextBluffRank('King'), 'Ace');
    assert.strictEqual(nextBluffRank('Ace'), '2');
  });

  it('requires the next rank after each play until a challenge', () => {
    const session = makeTestGame({
      claimMode: 'next',
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', '2'), card('c2', '3')] },
        { id: 'p2', name: 'Bea', hand: [card('c3', '4'), card('c4', '5')] },
      ],
    });
    const first = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(first.ok, true);
    if (!first.ok) {
      return;
    }
    assert.strictEqual(first.session.claimedRank, '2');
    assert.strictEqual(personalize(first.session, 'p2').claimedRank, '2');
    assert.strictEqual(personalize(first.session, 'p2').claimMode, 'next');

    const wrong = playCards(first.session, 'p2', ['c3'], 'Ace');
    assert.strictEqual(wrong.ok, false);
    if (!wrong.ok) {
      assert.match(wrong.reason, /Must declare 2/);
    }

    const nextRank = playCards(first.session, 'p2', ['c3'], '2');
    assert.strictEqual(nextRank.ok, true);
    if (!nextRank.ok) {
      return;
    }
    assert.strictEqual(nextRank.session.lastPlay?.declaredRank, '2');
    assert.strictEqual(nextRank.session.claimedRank, '3');
  });

  it('clears the next-rank lock after a challenge', () => {
    let session = makeTestGame({
      claimMode: 'next',
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', 'King'), card('c2', '2')] },
        { id: 'p2', name: 'Bea', hand: [card('c3', 'Ace')] },
      ],
    });
    const played = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    assert.strictEqual(played.session.claimedRank, '2');
    const challenged = callChallenge(played.session, 'p2', 'c1');
    assert.strictEqual(challenged.ok, true);
    if (!challenged.ok) {
      return;
    }
    assert.strictEqual(challenged.session.claimedRank, null);
    assert.strictEqual(challenged.session.discardPile.length, 0);
  });
});

describe('bluff jokers, reveal, and stats', () => {
  it('treats an inspected joker as honest', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('j1', 'Joker', 'joker')] },
        { id: 'p2', name: 'Bea', hand: [card('c2', 'King')] },
      ],
    });
    const played = playCards(session, 'p1', ['j1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const challenged = callChallenge(played.session, 'p2', 'j1');
    assert.strictEqual(challenged.ok, true);
    if (!challenged.ok) {
      return;
    }
    assert.strictEqual(challenged.session.lastChallenge?.wasBluff, false);
    assert.strictEqual(challenged.session.lastChallenge?.collectorId, 'p2');
    assert.strictEqual(challenged.session.lastChallenge?.revealedCards.length, 1);
  });

  it('reveals only the selected card on a caught bluff and all last-play cards on a wrong challenge', () => {
    const caught = makeTestGame({
      players: [
        {
          id: 'p1',
          name: 'Ada',
          hand: [card('a1', 'King'), card('a2', 'Queen')],
        },
        { id: 'p2', name: 'Bea', hand: [card('b1', '2')] },
      ],
    });
    const mixed = playCards(caught, 'p1', ['a1', 'a2'], 'Ace');
    assert.strictEqual(mixed.ok, true);
    if (!mixed.ok) {
      return;
    }
    const right = callChallenge(mixed.session, 'p2', 'a1');
    assert.strictEqual(right.ok, true);
    if (!right.ok) {
      return;
    }
    assert.strictEqual(right.session.lastChallenge?.wasBluff, true);
    assert.strictEqual(right.session.lastChallenge?.revealedCards.length, 1);
    assert.strictEqual(right.session.lastChallenge?.revealedCards[0].id, 'a1');
    assert.strictEqual(right.session.players[0].stats.bluffsCaught, 1);
    assert.strictEqual(right.session.players[1].stats.successfulChallenges, 1);

    const honest = makeTestGame({
      players: [
        {
          id: 'p1',
          name: 'Ada',
          hand: [card('a1', 'Ace'), card('a2', 'Ace')],
        },
        { id: 'p2', name: 'Bea', hand: [card('b1', '2')] },
      ],
    });
    const played = playCards(honest, 'p1', ['a1', 'a2'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const wrong = callChallenge(played.session, 'p2', 'a1');
    assert.strictEqual(wrong.ok, true);
    if (!wrong.ok) {
      return;
    }
    assert.strictEqual(wrong.session.lastChallenge?.wasBluff, false);
    assert.strictEqual(wrong.session.lastChallenge?.revealedCards.length, 2);
    assert.strictEqual(wrong.session.players[1].stats.wrongChallenges, 1);
  });

  it('exposes stats only when the match is over', () => {
    const session = makeTestGame({
      players: [
        { id: 'p1', name: 'Ada', hand: [card('c1', 'Ace')] },
        { id: 'p2', name: 'Bea', hand: [card('c2', 'King')] },
      ],
    });
    assert.strictEqual(personalize(session, 'p1').stats, null);

    const played = playCards(session, 'p1', ['c1'], 'Ace');
    assert.strictEqual(played.ok, true);
    if (!played.ok) {
      return;
    }
    const passed = passTurn(played.session, 'p2');
    assert.strictEqual(passed.ok, true);
    if (!passed.ok) {
      return;
    }
    assert.strictEqual(passed.session.winnerId, 'p1');
    const view = personalize(passed.session, 'p1');
    assert.ok(view.stats);
    assert.strictEqual(view.stats?.length, 2);
    assert.strictEqual(view.stats?.[0].id, 'p1');
  });
});
