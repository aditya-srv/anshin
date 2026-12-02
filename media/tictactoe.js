(function () {
  var post = function () {
    return undefined;
  };
  var builtFor = null;
  var lastBoard = null;
  var cellButtons = [];
  var localBoards = [];
  var localOverlays = [];

  var POSITIONS = [
    'top left', 'top center', 'top right',
    'middle left', 'center', 'middle right',
    'bottom left', 'bottom center', 'bottom right',
  ];

  function bind(send) {
    post = send;
    var leave = document.getElementById('tttLeave');
    if (leave && !leave.dataset.bound) {
      leave.dataset.bound = '1';
      leave.addEventListener('click', function () {
        post({ type: 'leave' });
      });
    }
    var restart = document.getElementById('tttRestart');
    if (restart && !restart.dataset.bound) {
      restart.dataset.bound = '1';
      restart.addEventListener('click', function () {
        post({ type: 'restart' });
      });
    }
  }

  function makeCell(boardIndex, cellIndex) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ttt-cell';
    btn.dataset.cell = String(cellIndex);
    if (boardIndex !== null) {
      btn.dataset.board = String(boardIndex);
    }
    btn.setAttribute('role', 'gridcell');
    btn.addEventListener('click', onCellClick);
    return btn;
  }

  function ensureBoard(game) {
    var board = document.getElementById('tttBoard');
    if (!board) {
      return null;
    }
    var ultimate = game.variant === 'ultimate';
    // Rebuild when the layout changes (variant switch or restart into a
    // different variant) so no stale cells from another board survive.
    var key = ultimate ? 'ultimate' : 'flat-' + (game.size || 3);
    if (builtFor === key) {
      return board;
    }
    builtFor = key;
    lastBoard = null;
    cellButtons = [];
    localBoards = [];
    localOverlays = [];
    board.innerHTML = '';
    board.classList.toggle('is-ultimate', ultimate);

    if (ultimate) {
      for (var b = 0; b < 9; b++) {
        var local = document.createElement('div');
        local.className = 'ttt-local';
        local.dataset.board = String(b);
        for (var c = 0; c < 9; c++) {
          var btn = makeCell(b, c);
          local.appendChild(btn);
          cellButtons.push(btn);
        }
        var overlay = document.createElement('span');
        overlay.className = 'ttt-local-overlay';
        overlay.setAttribute('aria-hidden', 'true');
        local.appendChild(overlay);
        board.appendChild(local);
        localBoards.push(local);
        localOverlays.push(overlay);
      }
      return board;
    }

    var count = (game.size || 3) * (game.size || 3);
    for (var i = 0; i < count; i++) {
      var flatBtn = makeCell(null, i);
      board.appendChild(flatBtn);
      cellButtons.push(flatBtn);
    }
    return board;
  }

  function onCellClick(event) {
    var btn = event.currentTarget;
    if (!btn || !btn.classList.contains('legal')) {
      return;
    }
    var cell = parseInt(btn.dataset.cell, 10);
    if (isNaN(cell)) {
      return;
    }
    if (btn.dataset.board !== undefined) {
      var boardIndex = parseInt(btn.dataset.board, 10);
      if (isNaN(boardIndex)) {
        return;
      }
      post({ type: 'action', action: { type: 'place', board: boardIndex, cell: cell } });
      return;
    }
    post({ type: 'action', action: { type: 'place', cell: cell } });
  }

  var lastPlayersKey = null;

  /**
   * Player cards above the board: who holds X / O, plus whose turn it is.
   * The active card is full-strength with a ring in that player's mark
   * color; the waiting card is dimmed. The sub-line says it in words
   * (Playing / Waiting / Winner / Away) so it never relies on color alone.
   */
  function renderPlayers(game) {
    var container = document.getElementById('tttPlayers');
    if (!container) {
      return;
    }
    var players = game.players || [];
    var over = !!(game.winnerId || game.draw);
    var key = players
      .map(function (player) {
        return [
          player.id,
          player.name,
          player.mark,
          player.connected === false ? 'away' : 'here',
        ].join(':');
      })
      .join('|')
      + '>' + game.yourPlayerId + '>' + game.currentPlayerId
      + '>' + (game.winnerId || '') + '>' + (game.draw ? 'draw' : '');
    if (key === lastPlayersKey) {
      return;
    }
    lastPlayersKey = key;

    container.innerHTML = '';
    players.forEach(function (player) {
      var mark = player.mark || '?';
      var isYou = player.id === game.yourPlayerId;
      var isActive = !over && player.id === game.currentPlayerId;
      var isWinner = !!game.winnerId && player.id === game.winnerId;

      var card = document.createElement('div');
      card.className =
        'ttt-player player-' + String(mark).toLowerCase()
        + (isActive ? ' is-active' : '')
        + (isWinner ? ' is-winner' : '');

      var badge = document.createElement('span');
      badge.className = 'ttt-player-badge';
      badge.setAttribute('aria-hidden', 'true');
      badge.textContent = mark;

      var info = document.createElement('span');
      info.className = 'ttt-player-info';

      var name = document.createElement('span');
      name.className = 'ttt-player-name';
      name.textContent = player.name || 'Player';
      name.title = player.name || 'Player';

      var sub = document.createElement('span');
      sub.className = 'ttt-player-sub';
      var bits = [isYou ? 'You' : 'Opponent'];
      if (player.connected === false) {
        bits.push('Away');
      } else if (isWinner) {
        bits.push('Winner');
      } else if (!over) {
        bits.push(isActive ? 'Playing' : 'Waiting');
      }
      sub.textContent = bits.join(' · ');

      info.appendChild(name);
      info.appendChild(sub);
      card.appendChild(badge);
      card.appendChild(info);
      container.appendChild(card);
    });
  }

  var lastScoreKey = null;

  /** Series score strip: <player wins> · Draws · <player wins>, plus games played. */
  function renderScore(game, score) {
    var container = document.getElementById('tttScore');
    if (!container) {
      return;
    }
    var players = game.players || [];
    var wins = (score && score.wins) || {};
    var draws = score && typeof score.draws === 'number' ? score.draws : 0;
    var games = score && typeof score.gamesPlayed === 'number' ? score.gamesPlayed : 0;
    var key = players
      .map(function (player) {
        return player.id + '=' + (wins[player.id] || 0);
      })
      .join('|')
      + '>draws=' + draws + '>games=' + games;
    if (key === lastScoreKey) {
      return;
    }
    lastScoreKey = key;

    container.innerHTML = '';
    function cell(value, label, markClass) {
      var wrap = document.createElement('div');
      wrap.className = 'ttt-score-cell' + (markClass ? ' ' + markClass : '');
      var num = document.createElement('span');
      num.className = 'ttt-score-num';
      num.textContent = String(value);
      var text = document.createElement('span');
      text.className = 'ttt-score-label';
      text.textContent = label;
      text.title = label;
      wrap.appendChild(num);
      wrap.appendChild(text);
      return wrap;
    }

    var first = players[0];
    var second = players[1];
    if (first) {
      container.appendChild(
        cell(wins[first.id] || 0, (first.name || 'Player') + ' · ' + (first.mark || ''), 'score-' + String(first.mark || '').toLowerCase())
      );
    }
    container.appendChild(cell(draws, 'Draws', 'score-draws'));
    if (second) {
      container.appendChild(
        cell(wins[second.id] || 0, (second.name || 'Player') + ' · ' + (second.mark || ''), 'score-' + String(second.mark || '').toLowerCase())
      );
    }
    var caption = document.createElement('p');
    caption.className = 'ttt-score-caption';
    caption.textContent = games === 1 ? '1 game played' : games + ' games played';
    container.appendChild(caption);
  }

  function render(game, score) {
    if (!game || !Array.isArray(game.board)) {
      return;
    }
    renderScore(game, score);
    var boardEl = ensureBoard(game);
    if (!boardEl) {
      return;
    }
    var ultimate = game.variant === 'ultimate';

    var turn = document.getElementById('tttTurn');
    var restart = document.getElementById('tttRestart');
    var over = !!(game.winnerId || game.draw);
    if (restart) {
      // Fresh game is one click away once this one is decided.
      restart.classList.toggle('hidden', !over);
    }
    var myTurn = !over && game.currentPlayerId === game.yourPlayerId;
    renderPlayers(game);
    var legal = {};
    (game.legalCells || []).forEach(function (cell) {
      legal[cell] = true;
    });
    var win = {};
    (game.winningLine || []).forEach(function (cell) {
      win[cell] = true;
    });
    var fading = {};
    (game.fadingCells || []).forEach(function (cell) {
      fading[cell] = true;
    });

    // Ultimate: the winning line lives on the meta board, while cells to
    // highlight are the winning lines inside claimed local boards.
    var metaWin = {};
    if (ultimate) {
      win = {};
      (game.winningLine || []).forEach(function (boardIndex) {
        metaWin[boardIndex] = true;
      });
      (game.localLines || []).forEach(function (line, boardIndex) {
        (line || []).forEach(function (cellIndex) {
          win[boardIndex * 9 + cellIndex] = true;
        });
      });
      for (var lb = 0; lb < localBoards.length; lb++) {
        var localWinner = (game.localWinners || [])[lb] || null;
        var localFull = true;
        for (var lc = 0; lc < 9; lc++) {
          if (!game.board[lb * 9 + lc]) {
            localFull = false;
            break;
          }
        }
        localBoards[lb].classList.toggle('is-active', !over && game.activeBoard === lb);
        localBoards[lb].classList.toggle('is-won-x', localWinner === 'X');
        localBoards[lb].classList.toggle('is-won-o', localWinner === 'O');
        localBoards[lb].classList.toggle('is-drawn', !localWinner && localFull);
        localBoards[lb].classList.toggle('is-meta-win', !!metaWin[lb]);
        localOverlays[lb].textContent = localWinner || '';
      }
    }

    if (turn) {
      var turnClass = 'ttt-turn';
      if (game.draw) {
        turn.textContent = 'Draw — no winner';
        turnClass += ' is-over';
      } else if (game.winnerId) {
        var winner = (game.players || []).find(function (p) {
          return p.id === game.winnerId;
        });
        turn.textContent = (winner && winner.name ? winner.name : 'Someone') + ' wins';
        turnClass += ' is-over is-win';
      } else if (myTurn) {
        turn.textContent = 'Your turn · ' + (game.yourMark || '');
        turnClass += ' is-mine mark-' + String(game.yourMark || '').toLowerCase();
      } else {
        var current = (game.players || []).find(function (p) {
          return p.id === game.currentPlayerId;
        });
        var currentMark = current && current.mark ? current.mark : '';
        turn.textContent =
          (current && current.name ? current.name : 'Opponent') + "'s turn"
          + (currentMark ? ' · ' + currentMark : '');
        turnClass += ' is-theirs mark-' + String(currentMark).toLowerCase();
      }
      if (ultimate && !over) {
        turn.textContent += game.activeBoard === null || game.activeBoard === undefined
          ? ' · any board'
          : ' · ' + POSITIONS[game.activeBoard] + ' board';
      }
      turn.className = turnClass;
    }

    var cells = cellButtons;
    for (var i = 0; i < cells.length; i++) {
      var cellBtn = cells[i];
      var mark = game.board[i] || '';
      var prev = lastBoard ? lastBoard[i] || '' : mark;
      cellBtn.textContent = mark;
      cellBtn.classList.toggle('mark-x', mark === 'X');
      cellBtn.classList.toggle('mark-o', mark === 'O');
      cellBtn.classList.toggle('legal', !!legal[i]);
      cellBtn.classList.toggle('win', !!win[i]);
      cellBtn.classList.toggle('fading', !!fading[i]);
      cellBtn.disabled = !legal[i];
      var ariaLabel;
      if (ultimate) {
        var boardPos = POSITIONS[Math.floor(i / 9)];
        var cellPos = POSITIONS[i % 9];
        ariaLabel = mark
          ? 'Board ' + boardPos + ', cell ' + cellPos + ': ' + mark
          : 'Board ' + boardPos + ', empty cell ' + cellPos;
      } else {
        ariaLabel = mark
          ? 'Cell ' + (i + 1) + ' ' + mark + (fading[i] ? ', vanishes on its owner\'s next move' : '')
          : 'Empty cell ' + (i + 1);
      }
      cellBtn.setAttribute('aria-label', ariaLabel);
      if (mark && mark !== prev) {
        cellBtn.classList.remove('just-placed');
        // Force reflow so the place animation can replay.
        void cellBtn.offsetWidth;
        cellBtn.classList.add('just-placed');
      } else if (!mark) {
        cellBtn.classList.remove('just-placed');
      }
    }
    lastBoard = game.board.slice();
  }

  window.AnshinTicTacToe = {
    bind: bind,
    render: render,
  };
})();
