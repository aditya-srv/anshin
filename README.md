# Anshin

Minimal VS Code extension that plays **Uno**, **Ludo**, **Bluff**, or **Tic Tac Toe** with other people on your LAN from the sidebar.

Extension id: `aditya.anshin`

## Games

| Game | Players | Notes |
| --- | --- | --- |
| Uno | 2–6 | Classic shedding; host can set cards each and special-card deal |
| Ludo | 2–6 | Dice and tokens on the board (cross for 2–4, hexagon for 2–6, chosen by the host) |
| Bluff | 2–6 | Cheat / BS — declare any rank, challenge the last play |
| Tic Tac Toe | 2 | Variant picker: Classic, Infinite, or Ultimate (see below) |

### Tic Tac Toe variants

The host picks **Tic Tac Toe**, chooses a variant, and starts with exactly **2 players**. X always moves first; who holds X is randomized each game. There is no turn timer. Wins, draws, and a running series score (games played, wins per player, draws) are tracked across games, and after a win or draw either player can press **Restart game** for a fresh board without returning to the lobby.

| Variant | Rules |
| --- | --- |
| Classic | Standard 3×3. Three in a row wins; a full board with no line is a draw. |
| Infinite | You keep only your **3 newest marks**. Placing a 4th removes your own oldest mark (shown faded) — and the win is checked *after* the removal, so a line through the vanished mark does not count. No winner after 80 moves is a draw. |
| Ultimate | Nine 3×3 boards in one 3×3 meta-board (also known as Super Tic Tac Toe). The cell you play sends your opponent to the matching board; if that board is already won or full, they may play anywhere open. Win a small board to claim it, and claim three boards in a row to win the game. If every board is decided with no meta line, the game is a draw. |

### Bluff rules

1. Host creates or joins a room the same way as Uno/Ludo, picks **Bluff**, chooses **1** or **2** decks, then **Start game**.
2. One or two 52-card decks plus 2 jokers each are shuffled on the server and dealt as evenly as possible. Jokers are wild.
3. On your turn, select any number of cards from your hand (at least one) and declare a rank (Ace through King). The cards go face-down on the pile. Declared rank does not have to match the cards. The first play on an empty pile may declare any rank; while any cards remain in the upper pile, that rank is locked for **every** player (including the starter on later turns). Rank choice unlocks only after someone calls bluff and the pile is taken.
4. The next player may **Call bluff!** on that play, or play their own cards (which accepts the previous claim and keeps the locked rank).
5. On **Call bluff!**, the challenger picks **one** face-down card from that play to inspect. Only that card is revealed. If it mismatches the claim, the bluffer takes the whole pile; if it matches, the challenger takes it. Whoever collected is skipped: if the bluff was caught, the challenger plays next; if the challenge was wrong, the player who made the claim plays next. This holds even if other seats passed in between.
6. Emptying your hand does not finish you immediately — the next player can still challenge that final play. If they play, pass, or time out instead (or challenge and are wrong), you are **out**. Play continues with the remaining players until only one person still has cards; that last player **loses**.

Private hands stay on the server. Opponents only see card counts and public claims.

## Run

1. Open this folder in VS Code or Cursor.
2. Install dependencies:

```bash
npm install
```

3. Open Run and Debug and start **Run Extension (no debug)** (recommended).  
   Plain **F5** / **Run Extension** can fail on some Cursor/Windows setups where `localhost` prefers IPv6 (`Extension host did not start in 10 seconds`). **Ctrl+F5** or the no-debug config avoids that debugger attach bug.
4. In the Extension Development Host window, click the **Anshin** icon in the Activity Bar.

### Two-player local test (important)

The **host** often runs from F5 (workspace build). The **joiner** usually opens Anshin in a normal Cursor window, which uses the **installed** VSIX. Both sides must run the same version — for example, a joiner on an older install will not see Tic Tac Toe (or Bluff) even if the host has it:

```bash
npm run build
cursor --install-extension .\anshin-1.1.0.vsix --force
```

Then **Reload Window** on the joiner’s Cursor and check the lobby title shows the same version on both sides. Alternatively, the joiner can use the standalone browser page (`npm run build:join`, then open `dist/anshin-join.html`) which always matches the build it was generated from.
5. Use the sidebar:
   - **Host room** or paste a `ws://…?t=…` join URL and **Join room**.
   - **Host room** has a Local / Remote toggle. Local binds a LAN server (the join URL includes a room token). Remote connects to a Server Join URL and does not bind a local port. **Anshin: Server Url** (`anshin.serverUrl`) only pre-fills that Remote field (details in `server.md`).
   - After the room is up, the host picks **Uno**, **Ludo**, **Bluff**, or **Tic Tac Toe**. Uno then shows cards-each and the special-card toggle. Bluff shows a decks dropdown (1 or 2). Ludo shows a **Board** dropdown (Cross or Hexagon). Tic Tac Toe shows a variant dropdown (Classic / Infinite / Ultimate) with a short summary of the selected variant. **Start game** is under that block.
   - Uno and Bluff start with two to six players. Ludo starts with two to six. The **Board** dropdown picks the cross (two to four players) or the hexagon (two to six, so four players can use it too). Tic Tac Toe starts with exactly two. The host shares the join URL either way.
   - On your turn in Tic Tac Toe, click a highlighted cell to place your mark. In Ultimate, only the ringed board is playable unless you were sent to a decided board, in which case any open board is allowed.
   - On your turn in Uno, click a legal card to select it and click again to play it. Wilds ask for a color.
   - On your turn in Ludo, press **Roll**, then click a highlighted token when more than one can move.
   - On your turn in Bluff, select any number of cards from your hand, choose a declared rank (rank buttons lock for everyone after the first claim until a challenge), and press **Play cards**, press **Pass** to skip to the next player, or press **Call bluff!** and pick one face-down card from the last play to check. Bluff has no turn timer.
   - **Draw** (Uno) takes one card from the draw pile (the discard is reshuffled in when the pile runs out) and passes the turn. If nothing is left to draw, the turn passes.

## Develop

```bash
npm run compile   # one-shot TypeScript build
npm run watch     # rebuild on change
npm test          # compile + unit/integration tests (room, uno, ludo, bluff, tictactoe)
```

### compile and build

```bash
npm run build          # compile + package anshin-<version>.vsix
npm run update         # checkout latest version branch + install its .vsix (node; works on Windows)
npm run update -- v1.1.0
```
