// Kitty pictures placed by placeholder cells (U=1), which the image addon draws at the cursor
// instead. Each U+10EEEE cell names a picture by its color and a slice of it by its combining
// marks. https://sw.kovidgoyal.net/kitty/graphics-protocol/#unicode-placeholders
globalThis.attachPictures = function (term, addon) {
  var CELL = 0x10eeee, PLACEHOLDER = String.fromCodePoint(CELL);
  // The protocol's row and column marks, in order (kitty's gen/rowcolumn-diacritics.txt).
  var MARKS = (
    "0305 030D 030E 0310 0312 033D 033E 033F 0346 034A 034B 034C 0350 0351 0352 0357 035B 0363 0364 0365 " +
    "0366 0367 0368 0369 036A 036B 036C 036D 036E 036F 0483 0484 0485 0486 0487 0592 0593 0594 0595 0597 " +
    "0598 0599 059C 059D 059E 059F 05A0 05A1 05A8 05A9 05AB 05AC 05AF 05C4 0610 0611 0612 0613 0614 0615 " +
    "0616 0617 0657 0658 0659 065A 065B 065D 065E 06D6 06D7 06D8 06D9 06DA 06DB 06DC 06DF 06E0 06E1 06E2 " +
    "06E4 06E7 06E8 06EB 06EC 0730 0732 0733 0735 0736 073A 073D 073F 0740 0741 0743 0745 0747 0749 074A " +
    "07EB 07EC 07ED 07EE 07EF 07F0 07F1 07F3 0816 0817 0818 0819 081B 081C 081D 081E 081F 0820 0821 0822 " +
    "0823 0825 0826 0827 0829 082A 082B 082C 082D 0951 0953 0954 0F82 0F83 0F86 0F87 135D 135E 135F 17DD " +
    "193A 1A17 1A75 1A76 1A77 1A78 1A79 1A7A 1A7B 1A7C 1B6B 1B6D 1B6E 1B6F 1B70 1B71 1B72 1B73 1CD0 1CD1 " +
    "1CD2 1CDA 1CDB 1CE0 1DC0 1DC1 1DC3 1DC4 1DC5 1DC6 1DC7 1DC8 1DC9 1DCB 1DCC 1DD1 1DD2 1DD3 1DD4 1DD5 " +
    "1DD6 1DD7 1DD8 1DD9 1DDA 1DDB 1DDC 1DDD 1DDE 1DDF 1DE0 1DE1 1DE2 1DE3 1DE4 1DE5 1DE6 1DFE 20D0 20D1 " +
    "20D4 20D5 20D6 20D7 20DB 20DC 20E1 20E7 20E9 20F0 2CEF 2CF0 2CF1 2DE0 2DE1 2DE2 2DE3 2DE4 2DE5 2DE6 " +
    "2DE7 2DE8 2DE9 2DEA 2DEB 2DEC 2DED 2DEE 2DEF 2DF0 2DF1 2DF2 2DF3 2DF4 2DF5 2DF6 2DF7 2DF8 2DF9 2DFA " +
    "2DFB 2DFC 2DFD 2DFE 2DFF A66F A67C A67D A6F0 A6F1 A8E0 A8E1 A8E2 A8E3 A8E4 A8E5 A8E6 A8E7 A8E8 A8E9 " +
    "A8EA A8EB A8EC A8ED A8EE A8EF A8F0 A8F1 AAB0 AAB2 AAB3 AAB7 AAB8 AABE AABF AAC1 FE20 FE21 FE22 FE23 " +
    "FE24 FE25 FE26 10A0F 10A38 1D185 1D186 1D187 1D188 1D189 1D1AA 1D1AB 1D1AC 1D1AD 1D242 1D243 1D244"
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
  var canvas = null, scheduled = false;

  // The addon drops the U key, so note it on each parsed command. An upload in pieces is
  // displayed with its first piece's command; one without a payload is displayed at once.
  var kitty = addon._handlers.get("kitty");
  var readControl = kitty._parseControlDataString, isVirtual = false, parsed = null;
  kitty._parseControlDataString = function () {
    var text = readControl.call(this);
    isVirtual = /(?:^|,)U=1(?:,|$)/.test(text);
    return text;
  };
  Object.defineProperty(kitty, "_parsedCommand", {
    get: function () { return parsed; },
    set: function (cmd) {
      if (cmd) cmd.isVirtual = isVirtual;
      parsed = cmd;
    },
  });
  var drawAtCursor = kitty._displayImage;
  kitty._displayImage = function (image, cmd) {
    if (!(cmd.isVirtual === undefined ? isVirtual : cmd.isVirtual)) return drawAtCursor.call(this, image, cmd);
    return kitty._createBitmap(image).then(shrink).then(function (bitmap) {
      forget(image.id);
      pictures.set(image.id, { cols: cmd.columns, rows: cmd.rows, bitmap: bitmap });
      trim();
      schedule();
      return true;
    }).catch(function () { return false; });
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
        var isPlain = !cell.isCombined() && cell.getCode() !== CELL;
        var chars = isPlain ? "" : cell.getChars();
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
    var w = screen.offsetWidth, h = screen.offsetHeight;
    // A desktop-sized terminal at a phone's pixel ratio would pass the size limits for a canvas.
    var ratio = Math.min(window.devicePixelRatio || 1, 4096 / w, 4096 / h);
    var cw = w / term.cols, ch = h / term.rows;
    var pixelW = Math.floor(w * ratio), pixelH = Math.floor(h * ratio);
    if (canvas.width !== pixelW) canvas.width = pixelW;
    if (canvas.height !== pixelH) canvas.height = pixelH;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    var ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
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
        var first = at.runs[0], last = at.runs[at.runs.length - 1];
        var label = term.buffer.active.type === "alternate" ? "Tap to load" : "Picture not loaded";
        ctx.fillText(label, (first.x + first.n / 2) * cw, (first.y + last.y + 1) / 2 * ch, first.n * cw);
      }
      ctx.restore();
    });
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(draw);
  }

  // Fonts draw a box for the placeholder, wider than its cell. Watching the rows also
  // catches the redraws xterm doesn't report, as when a selection changes.
  function hideGlyphs(changes) {
    changes.forEach(function (change) {
      change.addedNodes.forEach(function (node) {
        if (node.style && node.textContent.indexOf(PLACEHOLDER) >= 0) node.style.visibility = "hidden";
      });
    });
  }
  var rows = term.element && term.element.querySelector(".xterm-rows");
  if (rows) new MutationObserver(hideGlyphs).observe(rows, { childList: true, subtree: true });
  term.onRender(schedule);

  function isMissingAt(col, row) {
    return Array.from(findPlacements().values()).some(function (p) {
      return !pictures.has(p.id) && p.runs.some(function (r) { return r.y === row && col >= r.x && col < r.x + r.n; });
    });
  }

  return { findPlacements: findPlacements, isMissingAt: isMissingAt };
};
