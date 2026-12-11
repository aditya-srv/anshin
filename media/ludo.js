(function () {
  var post = function () {
    return undefined;
  };
  var built = false;
  var prevById = {};
  var animating = {};
  var pendingGame = null;

  var STEP_MS = 160;

  /** High: virtual 5×5 spots inside the nest — (2,2), (2,4), (4,2), (4,4). */
  var YARD_SPOTS_HIGH = [
    { left: '30%', top: '30%' },
    { left: '70%', top: '30%' },
    { left: '30%', top: '70%' },
    { left: '70%', top: '70%' },
  ];

  /** Low stealth: one centered row of four dots. */
  var YARD_SPOTS_LOW = [
    { left: '20%', top: '50%' },
    { left: '40%', top: '50%' },
    { left: '60%', top: '50%' },
    { left: '80%', top: '50%' },
  ];

  /** Board payloads keyed by seat count ('4' cross, '6' hexagon). */
  var boards = null;
  /** Seat count of the board currently drawn. */
  var activeSeats = 4;

  function isHighGui() {
    return document.body.classList.contains('gui-high');
  }

  function yardSpots() {
    return isHighGui() ? YARD_SPOTS_HIGH : YARD_SPOTS_LOW;
  }

  function layout() {
    if (!boards) {
      boards = boardData();
    }
    var meta = boards && boards[String(activeSeats)];
    if (!meta) {
      throw new Error('Ludo board payload missing');
    }
    return meta;
  }

  /** Swap the drawn board when the room moves between the cross and the hexagon. */
  function switchBoard(seats) {
    Object.keys(animating).forEach(function (id) {
      cancelAnimation(id);
    });
    var board = document.getElementById('ludoBoard');
    if (board) {
      board.replaceChildren();
    }
    activeSeats = seats;
    built = false;
    prevById = {};
    pendingGame = null;
  }

  function bind(send) {
    post = send;
    var roll = document.getElementById('ludoRoll');
    var leave = document.getElementById('ludoLeave');
    if (roll && !roll.dataset.bound) {
      roll.dataset.bound = '1';
      roll.addEventListener('click', function () {
        post({ type: 'action', action: { type: 'roll' } });
      });
    }
    if (leave && !leave.dataset.bound) {
      leave.dataset.bound = '1';
      leave.addEventListener('click', function () {
        post({ type: 'leave' });
      });
    }
  }

  function boardData() {
    var node = document.getElementById('ludo-board');
    if (!node || !node.textContent) {
      return null;
    }
    try {
      var parsed = JSON.parse(node.textContent);
      if (parsed && parsed['4'] && parsed['6']) {
        return parsed;
      }
      return null;
    } catch (err) {
      return null;
    }
  }

  function samePlace(a, b) {
    return a && b && a.zone === b.zone && a.index === b.index && a.color === b.color;
  }

  function progressOf(token) {
    var meta = layout();
    if (token.zone === 'yard') {
      return -1;
    }
    if (token.zone === 'track') {
      return (token.index - meta.startIndex[token.color] + meta.trackLength) % meta.trackLength;
    }
    if (token.zone === 'home') {
      return meta.lastTrack + 1 + token.index;
    }
    return meta.doneProgress;
  }

  function viewAt(color, progress) {
    var meta = layout();
    if (progress < 0) {
      return { zone: 'yard', index: 0, color: color };
    }
    if (progress <= meta.lastTrack) {
      return {
        zone: 'track',
        index: (meta.startIndex[color] + progress) % meta.trackLength,
        color: color,
      };
    }
    if (progress < meta.doneProgress) {
      return { zone: 'home', index: progress - (meta.lastTrack + 1), color: color };
    }
    return { zone: 'done', index: null, color: color };
  }

  /** Intermediate board views from previous progress to next (inclusive of destination). */
  function pathViews(fromToken, toToken) {
    var from = progressOf(fromToken);
    var to = progressOf(toToken);
    var color = toToken.color;
    var steps = [];

    if (from < 0 && to >= 0) {
      steps.push(viewAt(color, 0));
      return steps;
    }

    /* Capture / sent home: fly back without stepping the whole track. */
    if (to < 0 && from >= 0) {
      steps.push({
        zone: 'yard',
        index: toToken.index,
        color: color,
      });
      return steps;
    }

    if (to === from) {
      return steps;
    }

    var dir = to > from ? 1 : -1;
    for (var p = from + dir; dir > 0 ? p <= to : p >= to; p += dir) {
      steps.push(viewAt(color, p));
    }
    return steps;
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var SEAT_COLORS = ['red', 'green', 'yellow', 'blue', 'purple', 'orange'];

  function svgEl(tag, attrs) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        el.setAttribute(k, String(attrs[k]));
      });
    }
    return el;
  }

  function hexPoints(cx, cy, r) {
    var pts = [];
    for (var i = 0; i < 6; i++) {
      var rad = (i * 60 * Math.PI) / 180;
      pts.push((cx + r * Math.cos(rad)).toFixed(2) + ',' + (cy + r * Math.sin(rad)).toFixed(2));
    }
    return pts.join(' ');
  }

  function buildRadialBoard(board, radial) {
    var cx = radial.size / 2;
    var cy = radial.size / 2;
    board.classList.add('ludo-board-six', 'ludo-board-radial');
    board.style.gridTemplateColumns = '';
    board.style.gridTemplateRows = '';
    board.style.aspectRatio = '1 / 1';

    var svg = svgEl('svg', {
      class: 'ludo-radial-svg',
      viewBox: '0 0 ' + radial.size + ' ' + radial.size,
      'aria-hidden': 'true',
    });

    /* Outer flat-top hexagon frame. */
    svg.appendChild(
      svgEl('polygon', {
        class: 'ludo-rhex-outer',
        points: hexPoints(cx, cy, radial.outerRadius),
      })
    );

    /* Radial arm cells (track + home). */
    var cellsGroup = svgEl('g', { class: 'ludo-rcells' });
    radial.cells.forEach(function (cell) {
      if (cell.kind === 'center') {
        return;
      }
      var cls = 'ludo-rcell ' + cell.kind;
      if (cell.color) {
        cls += ' ' + cell.color;
      }
      if (cell.start) {
        cls += ' start';
      }
      if (cell.star) {
        cls += ' star';
      }
      var g = svgEl('g', {
        transform: 'translate(' + cell.x + ',' + cell.y + ') rotate(' + cell.angle + ')',
      });
      g.appendChild(
        svgEl('rect', {
          class: cls,
          x: (-cell.w / 2).toFixed(2),
          y: (-cell.h / 2).toFixed(2),
          width: cell.w.toFixed(2),
          height: cell.h.toFixed(2),
        })
      );
      if (cell.star) {
        var star = svgEl('text', {
          class: 'ludo-rglyph star',
          x: 0,
          y: 0,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
        });
        star.textContent = '★';
        g.appendChild(star);
      } else if (cell.start) {
        var arrow = svgEl('text', {
          class: 'ludo-rglyph arrow',
          x: 0,
          y: 0,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
        });
        arrow.textContent = '↓';
        g.appendChild(arrow);
      }
      cellsGroup.appendChild(g);
    });
    svg.appendChild(cellsGroup);

    /* Six circular yards with four circular nest pads each. */
    var yardsGroup = svgEl('g', { class: 'ludo-ryards' });
    radial.yards.forEach(function (yard) {
      yardsGroup.appendChild(
        svgEl('circle', {
          class: 'ludo-ryard ' + yard.color,
          cx: yard.cx,
          cy: yard.cy,
          r: yard.r,
        })
      );
      yard.spots.forEach(function (spot) {
        yardsGroup.appendChild(
          svgEl('circle', {
            class: 'ludo-rpad',
            cx: spot.x,
            cy: spot.y,
            r: 18,
          })
        );
      });
    });
    svg.appendChild(yardsGroup);

    /* Center home hexagon divided into 6 colored wedges (one per arm). */
    var hubGroup = svgEl('g', { class: 'ludo-rhub' });
    for (var s = 0; s < 6; s++) {
      var a1 = ((-120 + s * 60) * Math.PI) / 180;
      var a2 = ((-60 + s * 60) * Math.PI) / 180;
      var x1 = (cx + radial.hubRadius * Math.cos(a1)).toFixed(2);
      var y1 = (cy + radial.hubRadius * Math.sin(a1)).toFixed(2);
      var x2 = (cx + radial.hubRadius * Math.cos(a2)).toFixed(2);
      var y2 = (cy + radial.hubRadius * Math.sin(a2)).toFixed(2);
      hubGroup.appendChild(
        svgEl('polygon', {
          class: 'ludo-rwedge ' + SEAT_COLORS[s],
          points: cx + ',' + cy + ' ' + x1 + ',' + y1 + ' ' + x2 + ',' + y2,
        })
      );
    }
    hubGroup.appendChild(
      svgEl('polygon', {
        class: 'ludo-rhub-outline',
        points: hexPoints(cx, cy, radial.hubRadius),
      })
    );
    hubGroup.appendChild(
      svgEl('circle', {
        class: 'ludo-rhub-ring',
        cx: cx,
        cy: cy,
        r: 58,
      })
    );
    hubGroup.appendChild(
      svgEl('circle', {
        class: 'ludo-rhub-core',
        cx: cx,
        cy: cy,
        r: 44,
      })
    );
    var emblem = svgEl('text', {
      class: 'ludo-rhub-emblem',
      x: cx,
      y: cy + 2,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
    });
    emblem.textContent = '★';
    hubGroup.appendChild(emblem);
    svg.appendChild(hubGroup);

    board.appendChild(svg);

    var tokenLayer = document.createElement('div');
    tokenLayer.className = 'ludo-radial-tokens';
    board.appendChild(tokenLayer);
  }

  function ensureBoard() {
    var board = document.getElementById('ludoBoard');
    if (!board || built) {
      return board;
    }
    var meta = layout();
    if (meta.radial) {
      buildRadialBoard(board, meta.radial);
      built = true;
      return board;
    }
    board.classList.remove('ludo-board-six', 'ludo-board-radial');
    /* minmax(0, 1fr) keeps tracks from growing past the board width on narrow sidebars. */
    board.style.gridTemplateColumns = 'repeat(' + meta.cols + ', minmax(0, 1fr))';
    board.style.gridTemplateRows = 'repeat(' + meta.rows + ', minmax(0, 1fr))';
    board.style.aspectRatio = meta.cols + ' / ' + meta.rows;
    meta.cells.forEach(function (cell) {
      var el = document.createElement('div');
      el.className = 'ludo-cell ' + cell.kind;
      if (cell.color) {
        el.classList.add(cell.color);
      }
      if (cell.star) {
        el.classList.add('star');
      }
      if (cell.start) {
        el.classList.add('start');
      }
      if (cell.nest) {
        el.classList.add('nest');
      }
      el.style.gridRow = String(cell.row + 1);
      el.style.gridColumn = String(cell.col + 1);
      el.dataset.kind = cell.kind;
      if (cell.trackIndex !== undefined) {
        el.dataset.track = String(cell.trackIndex);
      }
      if (cell.homeStep !== undefined) {
        el.dataset.home = String(cell.homeStep);
      }
      if (cell.done) {
        el.dataset.done = '1';
      }
      if (cell.color) {
        el.dataset.color = cell.color;
      }
      board.appendChild(el);
    });
    meta.yards.forEach(function (yard) {
      var nest = document.createElement('div');
      nest.className = 'ludo-yard-nest ' + yard.color;
      nest.dataset.color = yard.color;
      nest.setAttribute('aria-hidden', 'true');
      nest.style.gridRow = yard.row + 1 + ' / span ' + yard.rows;
      nest.style.gridColumn = yard.col + 1 + ' / span ' + yard.cols;
      YARD_SPOTS_HIGH.forEach(function (spot, slot) {
        var pad = document.createElement('div');
        pad.className = 'ludo-yard-pad';
        pad.dataset.slot = String(slot);
        pad.style.left = spot.left;
        pad.style.top = spot.top;
        nest.appendChild(pad);
      });
      board.appendChild(nest);
    });
    if (meta.hub) {
      var homeTri = document.createElement('div');
      homeTri.className = 'ludo-home-tri';
      homeTri.setAttribute('aria-hidden', 'true');
      homeTri.style.gridRow = meta.hub.row + 1 + ' / span ' + meta.hub.rows;
      homeTri.style.gridColumn = meta.hub.col + 1 + ' / span ' + meta.hub.cols;
      board.appendChild(homeTri);
    }
    built = true;
    return board;
  }

  function yardNest(color) {
    var yards = layout().yards;
    for (var i = 0; i < yards.length; i++) {
      if (yards[i].color === color) {
        return yards[i];
      }
    }
    return null;
  }

  function findCell(board, token) {
    var cells = board.querySelectorAll('.ludo-cell');
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      if (token.zone === 'done' && cell.dataset.done === '1') {
        return cell;
      }
      if (token.zone === 'track' && cell.dataset.kind === 'track' && cell.dataset.track === String(token.index)) {
        return cell;
      }
      if (
        token.zone === 'home' &&
        cell.dataset.kind === 'home' &&
        cell.dataset.color === token.color &&
        cell.dataset.home === String(token.index)
      ) {
        return cell;
      }
      if (
        token.zone === 'yard' &&
        cell.dataset.kind === 'yard' &&
        cell.dataset.color === token.color &&
        cell.dataset.slot === String(token.index)
      ) {
        return cell;
      }
    }
    return null;
  }

  function findYardNest(board, color) {
    return board.querySelector('.ludo-yard-nest.' + color);
  }

  /**
   * Absolute tokens are positioned against the board's padding box.
   * Use clientWidth/Height (not getBoundingClientRect) so a thick board
   * border does not shift the path off the grid cells.
   */
  function cellSize(board) {
    var meta = layout();
    return {
      w: board.clientWidth / meta.cols,
      h: board.clientHeight / meta.rows,
    };
  }

  function cellCenter(board, row, col) {
    var size = cellSize(board);
    return {
      x: (col + 0.5) * size.w,
      y: (row + 0.5) * size.h,
      row: row,
      col: col,
    };
  }

  function gridPosForView(board, token) {
    if (token.zone === 'yard') {
      return null;
    }
    var cell = findCell(board, token);
    if (!cell) {
      return null;
    }
    return {
      row: parseInt(cell.style.gridRow, 10) - 1,
      col: parseInt(cell.style.gridColumn, 10) - 1,
    };
  }

  function radialCoords(radial, token) {
    if (token.zone === 'yard') {
      for (var i = 0; i < radial.yards.length; i++) {
        if (radial.yards[i].color === token.color) {
          return radial.yards[i].spots[token.index] || null;
        }
      }
      return null;
    }
    for (var j = 0; j < radial.cells.length; j++) {
      var cell = radial.cells[j];
      if (token.zone === 'done' && cell.done) {
        return { x: cell.x, y: cell.y };
      }
      if (token.zone === 'track' && cell.kind === 'track' && cell.trackIndex === token.index) {
        return { x: cell.x, y: cell.y };
      }
      if (
        token.zone === 'home' &&
        cell.kind === 'home' &&
        cell.color === token.color &&
        cell.homeStep === token.index
      ) {
        return { x: cell.x, y: cell.y };
      }
    }
    return null;
  }

  function boardPoint(board, token) {
    var meta = layout();
    if (meta.radial) {
      var pt = radialCoords(meta.radial, token);
      if (!pt) {
        return null;
      }
      return {
        x: (pt.x / meta.radial.size) * board.clientWidth,
        y: (pt.y / meta.radial.size) * board.clientHeight,
        row: null,
        col: null,
      };
    }
    if (token.zone === 'yard') {
      var spot = yardSpots()[token.index];
      var nest = yardNest(token.color);
      if (!spot || !nest) {
        return null;
      }
      var size = cellSize(board);
      return {
        x: (nest.col + nest.cols * (parseFloat(spot.left) / 100)) * size.w,
        y: (nest.row + nest.rows * (parseFloat(spot.top) / 100)) * size.h,
        row: null,
        col: null,
      };
    }
    var grid = gridPosForView(board, token);
    if (!grid) {
      return null;
    }
    return cellCenter(board, grid.row, grid.col);
  }

  /**
   * Track corners are diagonally adjacent cells. Straight lerps cut through
   * yards/center — insert the shared grid-line corner so motion is axis-aligned.
   */
  function withCornerKnees(board, points) {
    var size = cellSize(board);
    var out = [];
    for (var i = 0; i < points.length; i++) {
      var cur = points[i];
      if (!cur) {
        continue;
      }
      if (out.length) {
        var prev = out[out.length - 1];
        if (
          prev.row != null &&
          cur.row != null &&
          prev.row !== cur.row &&
          prev.col !== cur.col
        ) {
          out.push({
            x: Math.max(prev.col, cur.col) * size.w,
            y: Math.max(prev.row, cur.row) * size.h,
            row: null,
            col: null,
          });
        }
      }
      out.push(cur);
    }
    return out;
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function pointOnPath(points, t) {
    if (points.length === 1) {
      return points[0];
    }
    var segs = [];
    var total = 0;
    for (var i = 0; i < points.length - 1; i++) {
      var dx = points[i + 1].x - points[i].x;
      var dy = points[i + 1].y - points[i].y;
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      segs.push({ len: len, from: points[i], to: points[i + 1] });
      total += len;
    }
    var dist = Math.max(0, Math.min(1, t)) * total;
    for (var s = 0; s < segs.length; s++) {
      if (dist <= segs[s].len || s === segs.length - 1) {
        var u = segs[s].len ? dist / segs[s].len : 1;
        return {
          x: segs[s].from.x + (segs[s].to.x - segs[s].from.x) * u,
          y: segs[s].from.y + (segs[s].to.y - segs[s].from.y) * u,
        };
      }
      dist -= segs[s].len;
    }
    return points[points.length - 1];
  }

  function cancelAnimation(id) {
    var entry = animating[id];
    if (!entry) {
      return;
    }
    if (entry.el && entry.el.parentNode) {
      entry.el.remove();
    }
    delete animating[id];
  }

  function cancelAnimations(ids) {
    (ids || []).forEach(function (id) {
      cancelAnimation(id);
    });
  }

  function animateToken(board, token, fromToken, onDone) {
    var startPt = boardPoint(board, fromToken);
    var views = pathViews(fromToken, token);
    var raw = [startPt];
    views.forEach(function (step) {
      var view = step.zone === 'yard' ? { zone: 'yard', index: token.index, color: token.color } : step;
      raw.push(boardPoint(board, view));
    });
    var points = withCornerKnees(board, raw.filter(Boolean));
    if (points.length < 2) {
      onDone();
      return;
    }

    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'ludo-token moving ' + token.color;
    el.disabled = true;
    var meta = layout();
    if (meta.radial) {
      var px = board.clientWidth * 0.036;
      el.style.width = px + 'px';
      el.style.height = px + 'px';
    } else {
      var size = cellSize(board);
      el.style.width = size.w * 0.58 + 'px';
      el.style.height = size.h * 0.58 + 'px';
    }
    el.style.left = points[0].x + 'px';
    el.style.top = points[0].y + 'px';
    el.style.transform = 'translate(-50%, -50%)';
    board.appendChild(el);

    var duration = Math.max(STEP_MS, (points.length - 1) * STEP_MS);
    var t0 = performance.now();
    animating[token.id] = { el: el };

    function frame(now) {
      if (!animating[token.id] || animating[token.id].el !== el) {
        return;
      }
      var t = Math.min(1, (now - t0) / duration);
      var pos = pointOnPath(points, easeInOutCubic(t));
      el.style.left = pos.x + 'px';
      el.style.top = pos.y + 'px';
      if (t < 1) {
        requestAnimationFrame(frame);
        return;
      }
      el.remove();
      delete animating[token.id];
      onDone();
    }
    requestAnimationFrame(frame);
  }

  function placeToken(parent, token, legal, spot) {
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'ludo-token ' + token.color;
    el.dataset.tokenId = token.id;
    if (spot) {
      el.classList.add('yard-spot');
      el.style.left = spot.left;
      el.style.top = spot.top;
      el.style.transform = 'translate(-50%, -50%)';
    } else {
      var count = parent.querySelectorAll('.ludo-token:not(.moving)').length;
      el.style.transform = 'translate(calc(-50% + ' + count * 4 + 'px), calc(-50% + ' + count * 3 + 'px))';
    }
    if (legal[token.id]) {
      el.classList.add('legal');
      el.addEventListener('click', function () {
        post({ type: 'action', action: { type: 'move', tokenId: token.id } });
      });
    } else {
      el.disabled = true;
    }
    parent.appendChild(el);
  }

  function paintStatic(board, game, legal, skipIds) {
    skipIds = skipIds || {};
    board.querySelectorAll('.ludo-token:not(.moving)').forEach(function (token) {
      token.remove();
    });
    var meta = layout();
    if (meta.radial) {
      var layer = board.querySelector('.ludo-radial-tokens');
      if (!layer) {
        return;
      }
      var seen = {};
      (game.tokens || []).forEach(function (token) {
        if (animating[token.id] || skipIds[token.id]) {
          return;
        }
        var pt = radialCoords(meta.radial, token);
        if (!pt) {
          return;
        }
        var key = token.zone + ':' + token.color + ':' + token.index;
        var count = seen[key] || 0;
        seen[key] = count + 1;
        var el = document.createElement('button');
        el.type = 'button';
        el.className = 'ludo-token radial-token ' + token.color;
        el.dataset.tokenId = token.id;
        el.style.left = (pt.x / meta.radial.size) * 100 + '%';
        el.style.top = (pt.y / meta.radial.size) * 100 + '%';
        el.style.transform =
          'translate(calc(-50% + ' + count * 4 + 'px), calc(-50% + ' + count * 3 + 'px))';
        if (legal[token.id]) {
          el.classList.add('legal');
          el.addEventListener('click', function () {
            post({ type: 'action', action: { type: 'move', tokenId: token.id } });
          });
        } else {
          el.disabled = true;
        }
        layer.appendChild(el);
      });
      return;
    }
    (game.tokens || []).forEach(function (token) {
      if (animating[token.id] || skipIds[token.id]) {
        return;
      }
      if (token.zone === 'yard') {
        var nest = findYardNest(board, token.color);
        var spot = yardSpots()[token.index];
        if (!nest || !spot) {
          return;
        }
        placeToken(nest, token, legal, spot);
        return;
      }
      var cell = findCell(board, token);
      if (!cell) {
        return;
      }
      placeToken(cell, token, legal, null);
    });
  }

  function updateChrome(game) {
    var dice = document.getElementById('ludoDice');
    var status = document.getElementById('ludoStatus');
    var roll = document.getElementById('ludoRoll');
    var mine = game.currentPlayerId === game.yourPlayerId && !game.winnerId;
    if (roll) {
      /* Server phase alone gates Roll — token flight is cosmetic. Locking on
         animating left bonus rolls (home / capture / 6) unusable if the
         animation was cancelled without onDone. */
      roll.disabled = !mine || game.awaiting !== 'roll';
    }
    if (dice) {
      dice.textContent = game.dice ? 'Dice ' + game.dice : 'Dice';
    }
    if (status) {
      var line = game.status || '';
      if (game.turnDeadline && !game.winnerId) {
        var left = Math.max(0, Math.ceil((game.turnDeadline - Date.now()) / 1000));
        line += (line ? ' · ' : '') + left + 's';
      }
      status.textContent = line;
    }
  }

  function snapshot(token) {
    return {
      id: token.id,
      playerId: token.playerId,
      color: token.color,
      zone: token.zone,
      index: token.index,
    };
  }

  function render(game) {
    if (!game) {
      return;
    }
    var seats = game.seats === 6 ? 6 : 4;
    if (seats !== activeSeats) {
      switchBoard(seats);
    }
    var board = ensureBoard();
    if (!board) {
      return;
    }
    pendingGame = game;
    var legalIds = game.legalTokenIds || [];
    var legal = {};
    legalIds.forEach(function (id) {
      legal[id] = true;
    });

    /* Move phase needs clickable tokens — cancel ghosts that would hide them. */
    if (game.awaiting === 'move' && legalIds.length) {
      cancelAnimations(legalIds);
    }

    var nextById = {};
    (game.tokens || []).forEach(function (token) {
      nextById[token.id] = snapshot(token);
    });

    var movers = [];
    Object.keys(nextById).forEach(function (id) {
      var next = nextById[id];
      var prev = prevById[id];
      if (prev && !samePlace(prev, next) && !animating[id]) {
        movers.push({ from: prev, to: next });
      }
    });

    /* Animating ids skipped as movers: snap them to the latest server place. */
    Object.keys(animating).forEach(function (id) {
      var next = nextById[id];
      var prev = prevById[id];
      if (!next) {
        cancelAnimation(id);
        return;
      }
      if (prev && !samePlace(prev, next) && !movers.some(function (move) {
        return move.to.id === id;
      })) {
        cancelAnimation(id);
      }
    });

    if (movers.length) {
      var skipIds = {};
      movers.forEach(function (move) {
        skipIds[move.to.id] = true;
      });
      paintStatic(board, game, legal, skipIds);
      updateChrome(game);
      var remaining = movers.length;
      movers.forEach(function (move) {
        animateToken(board, move.to, move.from, function () {
          remaining -= 1;
          if (remaining <= 0 && pendingGame) {
            paintStatic(board, pendingGame, legalFrom(pendingGame));
            updateChrome(pendingGame);
          }
        });
      });
      prevById = nextById;
      return;
    }

    prevById = nextById;
    paintStatic(board, game, legal);
    updateChrome(game);
  }

  function legalFrom(game) {
    var legal = {};
    (game.legalTokenIds || []).forEach(function (id) {
      legal[id] = true;
    });
    return legal;
  }

  window.AnshinLudo = {
    bind: bind,
    render: render,
  };
})();
