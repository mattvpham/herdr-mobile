// Kitty pictures placed by placeholder cells (U=1), which the image addon draws at the cursor
// instead. Each U+10EEEE cell names a picture by its color and a slice of it by its combining
// marks. https://sw.kovidgoyal.net/kitty/graphics-protocol/#unicode-placeholders
globalThis.attachPictures = function (term, addon) {
  var CELL = 0x10eeee, PLACEHOLDER = String.fromCodePoint(CELL);
  // The protocol's row and column marks, in order. Enough for 80 columns; later slices follow their left neighbor.
  var MARKS = (
    "0305 030D 030E 0310 0312 033D 033E 033F 0346 034A 034B 034C 0350 0351 0352 0357 035B 0363 0364 0365 " +
    "0366 0367 0368 0369 036A 036B 036C 036D 036E 036F 0483 0484 0485 0486 0487 0592 0593 0594 0595 0597 " +
    "0598 0599 059C 059D 059E 059F 05A0 05A1 05A8 05A9 05AB 05AC 05AF 05C4 0610 0611 0612 0613 0614 0615 " +
    "0616 0617 0657 0658 0659 065A 065B 065D 065E 06D6 06D7 06D8 06D9 06DA 06DB 06DC 06DF 06E0 06E1 06E2"
  ).split(" ");
  var markIndex = {};
  MARKS.forEach(function (hex, i) { markIndex[parseInt(hex, 16)] = i; });

  // xterm's old width table gives some marks a column of their own, which would shift the rest of the line.
  var widths = Object.create(term._core.unicodeService._activeProvider);
  widths.version = "herdr-marks";
  widths.wcwidth = function (code) {
    return code in markIndex ? 0 : Object.getPrototypeOf(widths).wcwidth(code);
  };
  term.unicode.register(widths);
  term.unicode.activeVersion = widths.version;

  // Bigger than any phone draws them; the total is about 64 MB.
  var MAX_WIDTH = 1200, MAX_HEIGHT = 1600, MAX_PIXELS = 16e6;

  var pictures = new Map(); // id → { cols, rows, bitmap }, least recently drawn first
  var virtual = new Set();
  var canvas = null, scheduled = false;

  var kitty = addon._handlers.get("kitty");
  var readControl = kitty._parseControlDataString;
  kitty._parseControlDataString = function () {
    var text = readControl.call(this);
    var id = /(?:^|,)i=(\d+)/.exec(text);
    if (id && /(?:^|,)a=[Tp]/.test(text)) {
      if (/(?:^|,)U=1(?:,|$)/.test(text)) virtual.add(Number(id[1]));
      else virtual.delete(Number(id[1]));
    }
    return text;
  };
  var drawAtCursor = kitty._displayImage;
  kitty._displayImage = function (image, cmd) {
    if (!virtual.has(image.id)) return drawAtCursor.call(this, image, cmd);
    return kitty._createBitmap(image).then(shrink).then(function (bitmap) {
      forget(image.id);
      pictures.set(image.id, { cols: cmd.columns, rows: cmd.rows, bitmap: bitmap });
      trim();
      schedule();
    });
  };

  function shrink(bitmap) {
    var scale = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height);
    if (scale === 1) return bitmap;
    return createImageBitmap(bitmap, {
      resizeWidth: Math.max(1, Math.round(bitmap.width * scale)),
      resizeHeight: Math.max(1, Math.round(bitmap.height * scale)),
      resizeQuality: "high",
    }).then(function (small) { bitmap.close(); return small; });
  }

  function forget(id) {
    var old = pictures.get(id);
    if (old) old.bitmap.close();
    pictures.delete(id);
  }

  function trim() {
    var total = 0;
    pictures.forEach(function (p) { total += p.bitmap.width * p.bitmap.height; });
    Array.from(pictures.keys()).forEach(function (id) {
      if (total <= MAX_PIXELS || pictures.size === 1) return;
      var b = pictures.get(id).bitmap;
      total -= b.width * b.height;
      forget(id);
    });
  }

  // The pictures on screen: where each one's top left cell falls, and which of its cells show.
  function findPlacements() {
    var found = new Map(), buffer = term.buffer.active, cell;
    for (var y = 0; y < term.rows; y++) {
      var line = buffer.getLine(buffer.viewportY + y), left = null;
      for (var x = 0; line && x < term.cols; x++) {
        cell = line.getCell(x, cell);
        var chars = cell.getChars();
        if (chars.codePointAt(0) !== CELL) { left = null; continue; }
        var marks = Array.from(chars).slice(1).map(function (c) { return markIndex[c.codePointAt(0)]; });
        var color = cell.isFgDefault() ? 0 : cell.getFgColor();
        var next = left && left.color === color && (marks[0] === undefined || marks[0] === left.row) ? left : null;
        var row = marks[0] !== undefined ? marks[0] : next ? next.row : 0;
        var col = marks[1] !== undefined ? marks[1] : next ? next.col + 1 : 0;
        var high = marks[2] !== undefined ? marks[2] : next ? next.high : 0;
        left = { color: color, row: row, col: col, high: high };
        var id = high * 0x1000000 + color, key = id + ":" + (x - col) + ":" + (y - row);
        var p = found.get(key);
        if (!p) found.set(key, (p = { id: id, x: x - col, y: y - row, cols: 0, rows: 0, runs: [] }));
        p.cols = Math.max(p.cols, col + 1);
        p.rows = Math.max(p.rows, row + 1);
        var run = p.runs[p.runs.length - 1];
        if (run && run.y === y && run.x + run.n === x) run.n++;
        else p.runs.push({ x: x, y: y, n: 1 });
      }
    }
    return found;
  }

  function draw() {
    scheduled = false;
    var placements = findPlacements();
    if (canvas) canvas.style.display = placements.size ? "" : "none";
    var screen = term.element && term.element.querySelector(".xterm-screen");
    if (!placements.size || !screen || !screen.offsetWidth) return;
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;z-index:5";
    }
    if (canvas.parentNode !== screen) screen.appendChild(canvas);
    var w = screen.offsetWidth, h = screen.offsetHeight, ratio = window.devicePixelRatio || 1;
    var cw = w / term.cols, ch = h / term.rows;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    var ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    placements.forEach(function (at) {
      var picture = pictures.get(at.id);
      ctx.save();
      ctx.beginPath();
      at.runs.forEach(function (r) { ctx.rect(r.x * cw, r.y * ch, r.n * cw, ch); });
      ctx.clip();
      var x = at.x * cw, y = at.y * ch;
      var boxW = ((picture && picture.cols) || at.cols) * cw, boxH = ((picture && picture.rows) || at.rows) * ch;
      ctx.fillStyle = picture ? term.options.theme.background : "#161b22";
      ctx.fillRect(x, y, boxW, boxH);
      if (picture) {
        var b = picture.bitmap, scale = Math.min(boxW / b.width, boxH / b.height);
        ctx.drawImage(b, x + (boxW - b.width * scale) / 2, y + (boxH - b.height * scale) / 2, b.width * scale, b.height * scale);
        pictures.delete(at.id);
        pictures.set(at.id, picture);
      } else {
        // hc sends a picture only to viewers attached when it was drawn.
        ctx.fillStyle = "#8b949e";
        ctx.font = "11px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("Tap to load", x + boxW / 2, y + boxH / 2, boxW);
      }
      ctx.restore();
    });
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(draw);
  }

  // Fonts draw a box for the placeholder, wider than its cell.
  function hideGlyphs(range) {
    var rows = term.element && term.element.querySelector(".xterm-rows");
    for (var y = range.start; rows && y <= range.end; y++) {
      var spans = rows.children[y] ? rows.children[y].children : [];
      for (var i = 0; i < spans.length; i++) {
        if (spans[i].textContent.indexOf(PLACEHOLDER) >= 0) spans[i].style.visibility = "hidden";
      }
    }
  }
  term.onRender(function (range) {
    hideGlyphs(range);
    schedule();
  });

  function isMissingAt(col, row) {
    return Array.from(findPlacements().values()).some(function (p) {
      return !pictures.has(p.id) && p.runs.some(function (r) { return r.y === row && col >= r.x && col < r.x + r.n; });
    });
  }

  return { findPlacements: findPlacements, isMissingAt: isMissingAt };
};
