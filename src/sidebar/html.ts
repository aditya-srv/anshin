import { listGames } from '../games/registry';
import { boardPayloads } from '../ludo/board';
import { listTicTacToeVariants } from '../tictactoe/variants';

export interface SidebarHtmlOptions {
  /** Maps a media file name (e.g. `uno.js`) to the URL the page should load it from. */
  assetUrl: (file: string) => string;
  /** Full Content-Security-Policy value. Empty means no policy meta tag. */
  csp: string;
  /** Script nonce. Empty for browser pages that rely on `script-src 'self'`. */
  nonce: string;
  /** Standalone join page: no host controls, and the page talks to the room directly. */
  browser?: boolean;
}

/** Shared markup for the VS Code sidebar webview and the browser join page. */
export function buildSidebarHtml(opts: SidebarHtmlOptions): string {
  const browser = opts.browser === true;
  const nonceAttr = opts.nonce ? ` nonce="${opts.nonce}"` : '';
  const styleUri = opts.assetUrl('uno.css');
  const ludoStyleUri = opts.assetUrl('ludo.css');
  const bluffStyleUri = opts.assetUrl('bluff.css');
  const tttStyleUri = opts.assetUrl('tictactoe.css');
  const scriptUri = opts.assetUrl('uno.js');
  const ludoScriptUri = opts.assetUrl('ludo.js');
  const bluffScriptUri = opts.assetUrl('bluff.js');
  const tttScriptUri = opts.assetUrl('tictactoe.js');
  const clientUri = opts.assetUrl('browser-client.js');
  const boardJson = JSON.stringify(boardPayloads()).replace(/</g, '\\u003c');
  const hiddenInBrowser = browser ? ' hidden' : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  ${opts.csp ? `<meta http-equiv="Content-Security-Policy" content="${opts.csp}" />` : ''}
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link href="${styleUri}" rel="stylesheet" />
  <link href="${ludoStyleUri}" rel="stylesheet" />
  <link href="${bluffStyleUri}" rel="stylesheet" />
  <link href="${tttStyleUri}" rel="stylesheet" />
  <title>Anshin</title>
</head>
<body class="gui-low${browser ? ' browser-mode' : ''}">
  <header class="topbar">
    <div class="title" id="appTitle">Anshin</div>
    <div class="gui-toggle" role="group" aria-label="GUI density">
      <button type="button" id="guiUltraBtn" class="gui-btn" data-mode="ultra">Ultra</button>
      <button type="button" id="guiLowBtn" class="gui-btn" data-mode="low">Low</button>
      <button type="button" id="guiHighBtn" class="gui-btn" data-mode="high">High</button>
    </div>
  </header>

  <section id="menuScreen" class="screen">
    <label class="field">
      <span>Display name</span>
      <input id="nameInput" type="text" maxlength="24" placeholder="Your name" />
    </label>
    <div class="host-mode${hiddenInBrowser}" role="group" aria-label="Host mode">
      <button type="button" id="hostLocalBtn" class="mode-btn active" data-mode="local">Local</button>
      <button type="button" id="hostRemoteBtn" class="mode-btn" data-mode="remote">Remote</button>
    </div>
    <label id="serverUrlField" class="field hidden">
      <span>Server Join URL</span>
      <input id="serverUrlInput" type="text" placeholder="ws://host:3847/?t=…" />
    </label>
    <div class="row-actions${hiddenInBrowser}">
      <button id="hostBtn" type="button">Host room</button>
    </div>
    <label class="field">
      <span>Join URL</span>
      <input id="urlInput" type="text" placeholder="ws://192.168.x.x:3847/?t=…" />
    </label>
    <div class="row-actions">
      <button id="joinBtn" type="button">Join room</button>
    </div>
    <p id="menuStatus" class="status"></p>
  </section>

  <section id="lobbyScreen" class="screen hidden">
    <div id="shareBlock" class="share-block${hiddenInBrowser}">
      <p class="join-url-label">Share this address</p>
      <code id="joinUrlDisplay" class="join-url"></code>
      <ul id="joinUrlList" class="join-url-list"></ul>
      <button id="copyUrlBtn" type="button" class="secondary">Copy URL</button>
    </div>
    <h2 class="lobby-heading">Players</h2>
    <ul id="lobbyList" class="lobby-list"></ul>
    <p id="chosenGame" class="chosen-game hidden"></p>
    <div id="hostOpts" class="host-only hidden">
      ${hostOptionsHtml()}
    </div>
    <div class="row-actions">
      <button id="leaveLobbyBtn" type="button" class="secondary">Leave</button>
    </div>
    <p id="lobbyStatus" class="status"></p>
  </section>

  <section id="gameScreen" class="screen hidden">
    <div class="game-scroll">
      <div class="table">
        <div class="table-top">
          <section class="seat seat-top hidden" data-seat-slot="0">
            <div class="seat-label"><span class="seat-name"></span><span class="seat-count"></span></div>
            <div class="seat-cards row center"></div>
          </section>
          <section class="seat seat-top hidden" data-seat-slot="1">
            <div class="seat-label"><span class="seat-name"></span><span class="seat-count"></span></div>
            <div class="seat-cards row center"></div>
          </section>
          <section class="seat seat-top hidden" data-seat-slot="2">
            <div class="seat-label"><span class="seat-name"></span><span class="seat-count"></span></div>
            <div class="seat-cards row center"></div>
          </section>
        </div>

        <div class="table-mid">
          <section class="seat seat-left hidden" data-seat-slot="3">
            <div class="seat-label"><span class="seat-name"></span><span class="seat-count"></span></div>
            <div class="seat-cards row"></div>
          </section>

          <section class="section discard-section">
            <h2 id="discardLabel">Discard</h2>
            <div id="discard" class="row center"></div>
            <p id="unoSaidLine" class="uno-said hidden"></p>
            <p id="colorLine" class="color-line"></p>
          </section>

          <section class="seat seat-right hidden" data-seat-slot="4">
            <div class="seat-label"><span class="seat-name"></span><span class="seat-count"></span></div>
            <div class="seat-cards row"></div>
          </section>
        </div>

        <section class="seat seat-you">
          <div class="seat-label"><span class="seat-name" id="youLabel">You</span><span id="youCount" class="seat-count"></span></div>
          <div id="hand" class="row wrap"></div>
        </section>
      </div>

      <div id="wildPicker" class="wild-picker hidden">
        <span>Choose color</span>
        <button type="button" class="wild-color red" data-color="red">R</button>
        <button type="button" class="wild-color yellow" data-color="yellow">Y</button>
        <button type="button" class="wild-color green" data-color="green">G</button>
        <button type="button" class="wild-color blue" data-color="blue">B</button>
        <button type="button" id="cancelWildBtn" class="secondary">Cancel</button>
      </div>

      <section class="section actions">
        <button id="drawBtn" type="button">Draw</button>
        <button id="leaveGameBtn" type="button" class="secondary">Leave</button>
        <p id="status" class="status"></p>
      </section>
    </div>

    <div class="uno-dock-bar hidden">
      <button id="unoBtn" type="button" class="uno-dock">UNO</button>
      <button id="catchBtn" type="button" class="catch-dock">Catch</button>
    </div>
  </section>

  <section id="ludoScreen" class="screen hidden">
    <p id="ludoDice" class="ludo-dice"></p>
    <div id="ludoBoard" class="ludo-board"></div>
    <p id="ludoStatus" class="status"></p>
    <div class="row-actions">
      <button id="ludoRoll" type="button">Roll</button>
      <button id="ludoLeave" type="button" class="secondary">Leave</button>
    </div>
  </section>

  <section id="bluffScreen" class="screen hidden">
    <div class="bluff-scroll">
      <div id="bluffOpponents" class="bluff-opponents"></div>
      <section class="bluff-table">
        <div id="bluffPile" class="bluff-pile"></div>
        <p id="bluffClaim" class="bluff-claim"></p>
        <p id="bluffTableStatus" class="status"></p>
        <div id="bluffReactions" class="bluff-reactions" role="group" aria-label="Table reactions">
          <button type="button" class="bluff-react-btn" data-kind="suspicious" title="Suspicious">👀</button>
          <button type="button" class="bluff-react-btn" data-kind="laugh" title="Laugh">😂</button>
          <button type="button" class="bluff-react-btn" data-kind="nice" title="Nice">🔥</button>
          <button type="button" class="bluff-react-btn" data-kind="clap" title="Clap">👏</button>
        </div>
        <div id="bluffReactionPing" class="bluff-reaction-ping hidden" aria-live="polite"></div>
      </section>
      <section id="bluffStats" class="bluff-stats hidden" aria-label="Bluff stats"></section>
      <section class="bluff-hand-section">
        <div class="seat-label"><span id="bluffYouLabel">You</span><span id="bluffYouCount" class="seat-count"></span></div>
        <p id="bluffRankLock" class="bluff-rank-lock hidden" aria-live="polite"></p>
        <div id="bluffRanks" class="bluff-ranks" role="group" aria-label="Declare rank"></div>
        <div id="bluffHand" class="bluff-hand row wrap"></div>
        <p id="bluffSelected" class="bluff-selected"></p>
      </section>
      <section id="bluffControls" class="bluff-controls">
        <div class="row-actions">
          <button id="bluffPlay" type="button">Play cards</button>
          <button id="bluffPass" type="button" class="secondary">Pass</button>
          <button id="bluffChallenge" type="button" class="bluff-challenge">Call bluff!</button>
          <button id="bluffLeave" type="button" class="secondary">Leave</button>
        </div>
      </section>
      <p id="bluffStatus" class="status"></p>
    </div>
    <div id="bluffPick" class="bluff-reveal hidden" role="dialog" aria-modal="true">
      <div class="bluff-reveal-card">
        <h2 id="bluffPickTitle">Call bluff</h2>
        <p id="bluffPickMsg" class="status">Pick one face-down card to check against the claim.</p>
        <div id="bluffPickCards" class="bluff-reveal-cards row center"></div>
        <button id="bluffPickCancel" type="button" class="secondary">Cancel</button>
      </div>
    </div>
    <div id="bluffReveal" class="bluff-reveal hidden" role="dialog" aria-modal="true">
      <div class="bluff-reveal-card">
        <h2 id="bluffRevealTitle">Challenge</h2>
        <p id="bluffRevealMsg" class="status"></p>
        <div id="bluffRevealCards" class="bluff-reveal-cards row center"></div>
        <button id="bluffRevealClose" type="button">Continue</button>
      </div>
    </div>
  </section>

  <section id="tictactoeScreen" class="screen hidden">
    <div class="ttt-header">
      <div id="tttPlayers" class="ttt-players" role="group" aria-label="Players"></div>
    </div>
    <div id="tttBoard" class="ttt-board" role="grid" aria-label="Tic Tac Toe board"></div>
    <p id="tttTurn" class="ttt-turn" aria-live="polite"></p>
    <div id="tttScore" class="ttt-score" role="group" aria-label="Score"></div>
    <div class="row-actions">
      <button id="tttRestart" type="button" class="hidden">Restart game</button>
      <button id="tttLeave" type="button" class="secondary">Leave</button>
    </div>
  </section>

  <script${nonceAttr} id="ludo-board" type="application/json">${boardJson}</script>
  <script${nonceAttr} src="${ludoScriptUri}"></script>
  <script${nonceAttr} src="${bluffScriptUri}"></script>
  <script${nonceAttr} src="${tttScriptUri}"></script>
  ${browser ? `<script src="${clientUri}"></script>` : ''}
  <script${nonceAttr} src="${scriptUri}"></script>
</body>
</html>`;
}

function hostOptionsHtml(): string {
  const options = listGames()
    .map((game) => `<option value="${game.id}">${game.label}</option>`)
    .join('');
  const settings = listGames()
    .map((game) => {
      const hidden = game.id === 'uno' ? '' : ' hidden';
      let body = '';
      if (game.id === 'uno') {
        body = unoSettingsHtml();
      } else if (game.id === 'ludo') {
        body = ludoSettingsHtml();
      } else if (game.id === 'bluff') {
        body = bluffSettingsHtml();
      } else if (game.id === 'tictactoe') {
        body = ticTacToeSettingsHtml();
      }
      return `<div id="settings-${game.id}" class="game-settings${hidden}">${body}</div>`;
    })
    .join('');
  return `<label class="field">
        <span>Game</span>
        <select id="gameSelect">${options}</select>
      </label>
      ${settings}
      <div class="row-actions">
        <button id="startBtn" type="button">Start game</button>
      </div>`;
}

function unoSettingsHtml(): string {
  return `<label class="field">
        <span>Cards each</span>
        <input id="cardsPerPlayerInput" type="number" min="1" max="15" value="7" />
      </label>
      <label class="field">
        <span class="check-row">
          <input id="guaranteeSpecialInput" type="checkbox" checked />
          1 special card each
        </span>
      </label>
      <label class="field">
        <span class="check-row">
          <input id="stackDrawsInput" type="checkbox" />
          Stack draws
        </span>
      </label>`;
}

function ludoSettingsHtml(): string {
  return `<p class="game-blurb">Race four tokens home. · Cross: 2–4 players · Hexagon: 2–6 players</p>
      <label class="field">
        <span>Board</span>
        <select id="ludoBoardSelect">
          <option value="cross" selected>Cross</option>
          <option value="hexagon">Hexagon</option>
        </select>
      </label>`;
}

function bluffSettingsHtml(): string {
  return `<p class="game-blurb">Trust nobody. Challenge everyone. · 2–6 players</p>
      <label class="field">
        <span>Decks</span>
        <select id="bluffDeckCountSelect">
          <option value="1" selected>1</option>
          <option value="2">2</option>
        </select>
      </label>
      <label class="field">
        <span>Claim</span>
        <select id="bluffClaimModeSelect">
          <option value="same" selected>Same rank</option>
          <option value="next">Next rank</option>
        </select>
      </label>`;
}

function ticTacToeSettingsHtml(): string {
  const variants = listTicTacToeVariants();
  const options = variants
    .map(
      (variant, index) =>
        `<option value="${variant.id}"${index === 0 ? ' selected' : ''} data-summary="${escapeAttr(
          variant.summary
        )}">${escapeAttr(variant.title)}</option>`
    )
    .join('');
  const first = variants[0];
  const summary = first ? escapeHtml(first.summary) : '';
  return `<p class="game-blurb">Marks on a grid. · 2 players</p>
      <label class="field">
        <span>Variant</span>
        <select id="tttVariantSelect">${options}</select>
      </label>
      <p id="tttVariantSummary" class="game-blurb ttt-variant-summary">${summary}</p>`;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
