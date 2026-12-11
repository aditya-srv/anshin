/*
 * Standalone join page (dist/anshin-join.html). No server is needed: this script
 * opens the room's WebSocket directly. It stands in for the VS Code webview API and
 * keeps the same UI state as src/sidebar/state.ts, so uno.js, ludo.js and bluff.js
 * render it unchanged. Join only: hosting stays in VS Code.
 */
(function () {
  var DEFAULT_GAME = 'uno';
  var CONNECT_TIMEOUT_MS = 8000;
  var MENU_STATUS = 'Paste the Join URL from the host, enter your name, then Join room.';

  var socket = null;
  var connectTimer = null;
  var state = createMenuState();

  // Resume support (mirrors the sidebar's RoomSession): the room holds a
  // dropped seat for a grace window and lets us reclaim it with a token.
  // sessionStorage survives a page refresh in the same tab, unlike memory.
  var SESSION_KEY = 'anshin.browserSession';
  var RECONNECT_WINDOW_MS = 110000;
  var resumeToken = '';
  var savedUrl = '';
  var savedName = '';
  var intentionalClose = false;
  var reconnectTimer = null;
  var reconnectDeadline = 0;
  var resuming = false;

  function rememberSession() {
    if (!resumeToken || !savedUrl) {
      return;
    }
    try {
      sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ token: resumeToken, url: savedUrl, name: savedName })
      );
    } catch (err) {
      // Storage unavailable (private mode etc.) — in-memory resume still works.
    }
  }

  function loadSavedSession() {
    try {
      var raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) {
        return;
      }
      var saved = JSON.parse(raw);
      if (saved && typeof saved.token === 'string' && typeof saved.url === 'string') {
        resumeToken = saved.token;
        savedUrl = saved.url;
        savedName = typeof saved.name === 'string' ? saved.name : '';
      }
    } catch (err) {
      // ignore malformed storage
    }
  }

  function forgetSession() {
    resumeToken = '';
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch (err) {
      // ignore
    }
  }

  function createMenuState(status, guiMode) {
    return {
      screen: 'menu',
      guiMode: guiMode || 'low',
      status: status || MENU_STATUS,
      joinUrl: '',
      joinUrls: [],
      lobbyPlayers: [],
      canStart: false,
      youAreHost: false,
      yourPlayerId: '',
      yourName: '',
      selectedGame: DEFAULT_GAME,
      gameId: null,
      game: null,
      score: null,
      gameInProgress: false,
    };
  }

  function publish() {
    window.postMessage(
      {
        type: 'ui',
        state: Object.assign({}, state, { defaultServerUrl: '', extensionVersion: '' }),
      },
      '*'
    );
  }

  function setStatus(status) {
    state = Object.assign({}, state, { status: status });
    publish();
  }

  function resetMenu(status) {
    state = createMenuState(status, state.guiMode);
    publish();
  }

  function statusOf(value) {
    return value && typeof value === 'object' && typeof value.status === 'string' ? value.status : '';
  }

  function lobbyStatus(youAreHost, joinUrl, joinUrls) {
    if (!youAreHost) {
      return 'Waiting for host to start…';
    }
    if (/127\.0\.0\.1|localhost/i.test(joinUrl)) {
      return 'Lobby · only this machine can join (' + joinUrl + ')';
    }
    if (joinUrls.length > 1) {
      return 'Lobby · share ' + joinUrl + '. If someone cannot connect, try the next address.';
    }
    return 'Lobby · share ' + joinUrl;
  }

  function isJoinUrl(raw) {
    try {
      var parsed = new URL(raw);
      var token = parsed.searchParams.get('t');
      return (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') &&
        parsed.hostname.length > 0 &&
        Boolean(token && token.trim());
    } catch (err) {
      return false;
    }
  }

  /** Mirrors applyServerMessage() in src/sidebar/state.ts. */
  function onRoomMessage(msg) {
    if (!msg || typeof msg !== 'object') {
      return;
    }
    if (typeof msg.resumeToken === 'string' && msg.resumeToken) {
      resumeToken = msg.resumeToken;
      rememberSession();
    }
    if (msg.type === 'lobby' || msg.type === 'state' || msg.type === 'gameOver') {
      // Any real room state means we are (re)connected.
      resuming = false;
      reconnectDeadline = 0;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    }
    switch (msg.type) {
      case 'lobby': {
        var joinUrls = msg.joinUrls && msg.joinUrls.length > 0 ? msg.joinUrls : [msg.joinUrl];
        var away = (msg.players || [])
          .filter(function (player) { return !player.connected; })
          .map(function (player) { return player.name; });
        state = Object.assign({}, state, {
          screen: 'lobby',
          lobbyPlayers: msg.players || [],
          joinUrl: msg.joinUrl,
          joinUrls: joinUrls,
          canStart: msg.canStart,
          youAreHost: msg.youAreHost,
          yourPlayerId: msg.yourPlayerId,
          selectedGame: msg.game || DEFAULT_GAME,
          gameId: null,
          game: null,
          score: null,
          gameInProgress: false,
          status: away.length
            ? away.join(', ') + ' disconnected.'
            : lobbyStatus(msg.youAreHost, msg.joinUrl, joinUrls),
        });
        break;
      }
      case 'state':
        state = Object.assign({}, state, {
          screen: 'game',
          gameId: msg.game,
          game: msg.state,
          score: msg.score || state.score,
          gameInProgress: true,
          status: statusOf(msg.state),
        });
        break;
      case 'gameOver': {
        var game = msg.state;
        var loserId = game && typeof game === 'object' && 'loserId' in game ? game.loserId : null;
        var drawn = game && typeof game === 'object' && game.draw === true;
        var overStatus =
          loserId && statusOf(game)
            ? statusOf(game)
            : drawn || !msg.winnerName
              ? statusOf(game) || 'Draw!'
              : msg.winnerName + ' wins!';
        state = Object.assign({}, state, {
          screen: 'game',
          gameId: msg.game,
          game: game,
          score: msg.score || state.score,
          gameInProgress: false,
          status: overStatus,
        });
        break;
      }
      case 'waiting':
        state = Object.assign({}, state, {
          screen: 'lobby',
          lobbyPlayers: [],
          canStart: false,
          youAreHost: false,
          gameId: null,
          game: null,
          score: null,
          gameInProgress: false,
          status: msg.status,
        });
        break;
      case 'error':
        state = Object.assign({}, state, { status: msg.reason });
        break;
      case 'ended':
        forgetSession();
        closeSocket();
        resetMenu(msg.reason || 'The room ended.');
        return;
      case 'reaction':
        if (
          state.gameId === 'bluff' &&
          window.AnshinBluff &&
          typeof window.AnshinBluff.showReaction === 'function'
        ) {
          window.AnshinBluff.showReaction(msg);
        }
        return;
      default:
        return;
    }
    publish();
  }

  function send(message) {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }

  function closeSocket() {
    intentionalClose = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    clearTimeout(connectTimer);
    var ws = socket;
    socket = null;
    if (ws) {
      try {
        ws.close();
      } catch (err) {
        // ignore
      }
    }
  }

  function connect(url, firstMessage, onFailed) {
    closeSocket();
    intentionalClose = false;
    var ws;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      onFailed('Join failed: ' + (err && err.message ? err.message : 'bad URL'));
      return;
    }
    socket = ws;

    var opened = false;
    connectTimer = setTimeout(function () {
      if (!opened) {
        try {
          ws.close();
        } catch (err) {
          // ignore — onclose reports it
        }
      }
    }, CONNECT_TIMEOUT_MS);

    ws.onopen = function () {
      if (socket !== ws) {
        return;
      }
      opened = true;
      clearTimeout(connectTimer);
      send(firstMessage);
    };

    ws.onmessage = function (event) {
      if (socket !== ws) {
        return;
      }
      var msg;
      try {
        msg = JSON.parse(event.data);
      } catch (err) {
        return;
      }
      // A resume the room no longer knows (seat expired) comes back as an
      // error before any state. Treat it as a failed attempt, not a status.
      if (resuming && msg.type === 'error') {
        intentionalClose = true;
        try {
          ws.close();
        } catch (err) {
          // ignore
        }
        if (msg.reason === 'Already connected.' && Date.now() <= reconnectDeadline) {
          // The old socket has not been reaped yet — wait and try again.
          reconnectTimer = setTimeout(attemptResume, 1000);
          return;
        }
        resuming = false;
        forgetSession();
        resetMenu('Your old seat is gone. Ask the host for the lobby, then Join room again.');
        return;
      }
      onRoomMessage(msg);
    };

    ws.onerror = function () {
      // onclose reports the failure
    };

    ws.onclose = function (event) {
      clearTimeout(connectTimer);
      if (socket !== ws) {
        return;
      }
      socket = null;
      if (intentionalClose) {
        return;
      }
      if (!opened) {
        onFailed('Join failed: could not reach the room. Check the URL and that the host is online.');
        return;
      }
      // Unexpected drop (tab slept, network blink): try to reclaim the seat
      // instead of dumping the player back at the menu.
      startReconnect();
    };
  }

  function startReconnect() {
    if (resuming) {
      return;
    }
    if (!resumeToken || !savedUrl) {
      resetMenu('Disconnected.');
      return;
    }
    resuming = true;
    reconnectDeadline = Date.now() + RECONNECT_WINDOW_MS;
    setStatus('Disconnected — reconnecting…');
    attemptResume();
  }

  function attemptResume() {
    if (!resuming) {
      return;
    }
    if (Date.now() > reconnectDeadline) {
      resuming = false;
      forgetSession();
      resetMenu('Could not reconnect in time. Your seat was given up — rejoin from the lobby.');
      return;
    }
    setStatus('Disconnected — reconnecting…');
    connect(savedUrl, { type: 'resume', token: resumeToken }, function () {
      // Socket never opened (host asleep/offline): keep trying for a while.
      if (resuming && Date.now() <= reconnectDeadline) {
        reconnectTimer = setTimeout(attemptResume, 1000);
      } else if (resuming) {
        resuming = false;
        forgetSession();
        resetMenu('Could not reconnect in time. Your seat was given up — rejoin from the lobby.');
      }
    });
  }

  function join(name, url) {
    var trimmed = String(name || '').trim().slice(0, 24);
    var joinUrl = String(url || '').trim();
    if (!trimmed) {
      setStatus('Enter a display name.');
      return;
    }
    if (!isJoinUrl(joinUrl)) {
      setStatus('URL must be ws:// or wss:// with a host (include ?t= from the host)');
      return;
    }

    // If we still hold a seat at this URL, the Join button means "put me
    // back in my game", not "add me as a new player" (which the room would
    // just park as a waiter mid-game anyway).
    if (resumeToken && savedUrl === joinUrl) {
      savedName = trimmed;
      rememberSession();
      state = Object.assign({}, state, { yourName: trimmed, joinUrl: joinUrl });
      reconnectDeadline = Date.now() + RECONNECT_WINDOW_MS;
      resuming = true;
      setStatus('Reconnecting to your game…');
      attemptResume();
      return;
    }

    forgetSession();
    resuming = false;
    savedUrl = joinUrl;
    savedName = trimmed;
    state = Object.assign({}, state, {
      yourName: trimmed,
      youAreHost: false,
      joinUrl: joinUrl,
      status: 'Connecting…',
    });
    publish();
    connect(joinUrl, { type: 'join', name: trimmed }, function (reason) {
      resetMenu(reason);
    });
  }

  /** Messages posted by the UI (uno.js, ludo.js, bluff.js). */
  function onUiMessage(message) {
    if (!message || typeof message !== 'object') {
      return;
    }
    switch (message.type) {
      case 'ready':
        publish();
        break;
      case 'setGuiMode':
        if (message.mode === 'ultra' || message.mode === 'low' || message.mode === 'high') {
          state = Object.assign({}, state, { guiMode: message.mode });
          publish();
        }
        break;
      case 'host':
        setStatus('This page can only join. Host the room from the Anshin sidebar in VS Code.');
        break;
      case 'join':
        join(message.name, message.url);
        break;
      case 'action':
        send({ type: 'action', action: message.action });
        break;
      case 'react':
        send({ type: 'react', kind: message.kind });
        break;
      case 'restart':
        send({ type: 'restart' });
        break;
      case 'leave':
        if (
          state.gameInProgress &&
          !window.confirm('Leave the game in progress? You will be removed from the game.')
        ) {
          break;
        }
        send({ type: 'leave' });
        forgetSession();
        resuming = false;
        closeSocket();
        resetMenu('Left the room.');
        break;
      default:
        // setGame, startGame and copyJoinUrl are host-only or handled by the page.
        break;
    }
  }

  // After a refresh, try to reclaim the seat we held before reloading.
  loadSavedSession();
  if (resumeToken && savedUrl) {
    state = Object.assign({}, state, {
      yourName: savedName,
      joinUrl: savedUrl,
      screen: 'lobby',
      status: 'Rejoining your game…',
    });
    resuming = true;
    reconnectDeadline = Date.now() + RECONNECT_WINDOW_MS;
    // uno.js posts 'ready' once it loads; publish() also happens then. The
    // resume attempt itself can start right away.
    attemptResume();
  }

  window.acquireVsCodeApi = function () {
    return {
      postMessage: onUiMessage,
      getState: function () {
        return undefined;
      },
      setState: function () {},
    };
  };
})();
