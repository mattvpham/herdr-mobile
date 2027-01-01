// Selecting terminal text by touch: a long press picks a word, dragging extends it,
// and a handle at each end adjusts it. The caller holds new output while a
// selection is on, so the text stays under the highlight.
globalThis.attachSelection = function (term, options) {
  var HANDLE = 20, REACH = 30;
  var anchor = null, head = null; // cells {row, col}, rows counted from the top of the history
  var drag = null; // { word } while the long press goes on, { dx, dy, from } while a handle moves
  var handles = [];

  function isBefore(a, b) { return a.row < b.row || (a.row === b.row && a.col < b.col); }
  // A wide character is two cells, the second with no width: take both or neither.
  function widthAt(cell) {
    var line = term.buffer.active.getLine(cell.row), c = line && line.getCell(cell.col);
    return c ? c.getWidth() : 1;
  }
  function start() {
    var cell = isBefore(head, anchor) ? head : anchor;
    return cell.col > 0 && widthAt(cell) === 0 ? { row: cell.row, col: cell.col - 1 } : cell;
  }
  function end() {
    var cell = isBefore(head, anchor) ? anchor : head;
    return cell.col < term.cols - 1 && widthAt(cell) === 2 ? { row: cell.row, col: cell.col + 1 } : cell;
  }
  function screen() { return term.element && term.element.querySelector(".xterm-screen"); }

  function findWord(cell) {
    var line = term.buffer.active.getLine(cell.row);
    if (!line) return null;
    function isBlank(col) {
      var c = line.getCell(col);
      if (c && c.getWidth() === 0 && col > 0) return isBlank(col - 1);
      return !c || !c.getChars().trim();
    }
    var col = cell.col;
    for (var d = 0; isBlank(col) && d < term.cols; d++) {
      if (cell.col - d >= 0 && !isBlank(cell.col - d)) col = cell.col - d;
      else if (cell.col + d < term.cols && !isBlank(cell.col + d)) col = cell.col + d;
    }
    if (isBlank(col)) return null;
    var from = col, to = col;
    while (from > 0 && !isBlank(from - 1)) from--;
    while (to < term.cols - 1 && !isBlank(to + 1)) to++;
    return { start: { row: cell.row, col: from }, end: { row: cell.row, col: to } };
  }

  // The cell nearest a point, as a history row.
  function nearestCell(x, y) {
    var r = screen().getBoundingClientRect();
    function clamp(n, max) { return Math.max(0, Math.min(max - 1, n)); }
    return {
      col: clamp(Math.floor((x - r.left) / r.width * term.cols), term.cols),
      row: term.buffer.active.viewportY + clamp(Math.floor((y - r.top) / r.height * term.rows), term.rows),
    };
  }

  // Where a cell's middle is on the page.
  function middleOf(cell) {
    var r = screen().getBoundingClientRect();
    return {
      x: r.left + (cell.col + 0.5) * r.width / term.cols,
      y: r.top + (cell.row - term.buffer.active.viewportY + 0.5) * r.height / term.rows,
    };
  }

  function placeHandles() {
    if (!anchor) return;
    var box = screen(), r = box.getBoundingClientRect();
    var scale = r.width / box.offsetWidth || 1, size = HANDLE / scale;
    var w = box.offsetWidth / term.cols, h = box.offsetHeight / term.rows;
    [start(), end()].forEach(function (cell, i) {
      var dot = handles[i];
      if (!dot) {
        dot = handles[i] = document.createElement("div");
        dot.style.cssText = "position:absolute;z-index:20;pointer-events:none;background:#58a6ff;border-radius:" + (i ? "0 50% 50% 50%" : "50% 0 50% 50%");
      }
      if (dot.parentNode !== box) box.appendChild(dot);
      var row = cell.row - term.buffer.active.viewportY;
      dot.style.display = row < 0 || row >= term.rows ? "none" : "block";
      dot.style.width = dot.style.height = size + "px";
      dot.style.left = Math.max(0, Math.min(i ? (cell.col + 1) * w : cell.col * w - size, box.offsetWidth - size)) + "px";
      // Under the text, or over its lower half on the last row, where below is off the screen.
      dot.style.top = Math.min((row + 1) * h, term.rows * h - size) + "px";
    });
  }

  function show() {
    var s = start(), e = end();
    term.select(s.col, s.row, (e.row - s.row) * term.cols + e.col - s.col + 1);
    placeHandles();
  }

  // The selected rows, with each row's whole text: that tells a wrapped line from a short one.
  function readRows() {
    var buf = term.buffer.active, s = start(), e = end(), rows = [];
    for (var y = s.row; y <= e.row; y++) {
      var line = buf.getLine(y), next = buf.getLine(y + 1);
      if (!line) continue;
      // A row that xterm wrapped keeps the space at its end.
      var trim = !(next && next.isWrapped), to = y === e.row ? e.col + 1 : term.cols;
      var isPartial = y === s.row && !!line.translateToString(true, 0, s.col).trim();
      rows.push({
        row: line.translateToString(true),
        text: line.translateToString(trim, isPartial ? s.col : 0, to),
        partial: isPartial,
        wrapped: line.isWrapped,
      });
    }
    return rows;
  }

  function clear() {
    if (!anchor) return;
    anchor = head = drag = null;
    term.clearSelection();
    handles.forEach(function (dot) { dot.remove(); });
    options.onChange(null);
  }

  term.onRender(placeHandles);
  // A new size reflows the text away from the selected cells.
  term.onResize(clear);

  return {
    isOn: function () { return !!anchor; },
    clear: clear,
    /** Selects the word at a point and goes on with the same touch. False when there is no text there. */
    press: function (x, y) {
      var word = findWord(nearestCell(x, y));
      if (!word) return false;
      anchor = word.start;
      head = word.end;
      drag = { word: word };
      show();
      options.onChange({ rows: readRows(), cols: term.cols });
      return true;
    },
    /** Takes hold of the handle near a point; false when neither is. */
    grab: function (x, y) {
      if (!anchor) return false;
      var best = null;
      handles.forEach(function (dot, i) {
        if (dot.style.display === "none") return;
        var r = dot.getBoundingClientRect();
        var far = Math.hypot(x - (r.left + r.right) / 2, y - (r.top + r.bottom) / 2);
        if (far <= REACH && (!best || far < best.far)) best = { far: far, i: i };
      });
      if (!best) return false;
      var s = start(), e = end();
      head = best.i ? e : s;
      anchor = best.i ? s : e;
      var at = middleOf(head);
      // The finger is on the handle, not on the text: keep that distance.
      drag = { dx: at.x - x, dy: at.y - y, from: head };
      return true;
    },
    isDragging: function () { return !!drag; },
    drag: function (x, y) {
      if (!drag) return;
      if (drag.word) {
        var cell = nearestCell(x, y), isBack = isBefore(cell, drag.word.start);
        anchor = isBack ? drag.word.end : drag.word.start;
        head = isBack || isBefore(drag.word.end, cell) ? cell : drag.word.end;
      } else head = nearestCell(x + drag.dx, y + drag.dy);
      show();
    },
    /** The touch was taken away: undoes the selection it was making, or its move of a handle. */
    cancel: function () {
      if (!drag) return;
      if (drag.word) return clear();
      head = drag.from;
      drag = null;
      show();
    },
    drop: function () {
      if (!drag) return;
      drag = null;
      options.onChange({ rows: readRows(), cols: term.cols });
    },
  };
};
