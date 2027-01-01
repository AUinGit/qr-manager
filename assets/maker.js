/* maker.js — QRラベル作成（maker.html）
 * エーワン31555配置: A4 210×297mm、ラベル20×20mm角丸R2mm、7列×10段、
 * 左余白23mm・上余白30.5mm・間隔4mm・ピッチ24mm。
 * データと設定は localStorage に自動保存する。 */
(function () {
  "use strict";
  var clamp = QRCommon.clamp;

  var PAGE_W = 210, PAGE_H = 297, LABEL = 20, COLS = 7, ROWS = 10;
  var LEFT = 23, TOP = 30.5, PITCH = 24, PER_PAGE = COLS * ROWS;
  var STORAGE_KEY = "qr-manager-maker-v1";

  var DIRECTIONS = [
    "左上から右へ（行優先）", "左上から下へ（列優先）",
    "右上から左へ（行優先）", "右上から下へ（列優先）",
    "左下から右へ（行優先）", "左下から上へ（列優先）",
    "右下から左へ（行優先）", "右下から上へ（列優先）"
  ];
  // 方向ごとの slot(0..69) → [列, 段]
  var SEQUENCES = DIRECTIONS.map(function (_, dir) {
    var seq = [], r, c;
    var rows = [], cols = [];
    for (r = 0; r < ROWS; r++) rows.push(dir >= 4 ? ROWS - 1 - r : r);
    for (c = 0; c < COLS; c++) cols.push(dir === 2 || dir === 3 || dir === 6 || dir === 7 ? COLS - 1 - c : c);
    if (dir % 2 === 0) {
      rows.forEach(function (row) { cols.forEach(function (col) { seq.push([col, row]); }); });
    } else {
      cols.forEach(function (col) { rows.forEach(function (row) { seq.push([col, row]); }); });
    }
    return seq;
  });
  function slotOf(dir, col, row) {
    var seq = SEQUENCES[dir];
    for (var i = 0; i < seq.length; i++)
      if (seq[i][0] === col && seq[i][1] === row) return i;
    return 0;
  }
  function cellOf(index) {
    var page = Math.floor(index / PER_PAGE);
    var slot = SEQUENCES[state.settings.direction][index % PER_PAGE];
    return { page: page, col: slot[0], row: slot[1] };
  }
  function labelXY(col, row) {
    return { x: LEFT + col * PITCH, y: TOP + row * PITCH };
  }

  var defaultSettings = {
    size: 0.8, ec: "L", version: 0, fg: "#000000", bg: "#ffffff",
    direction: 0, showNumbers: true, framesInExport: true,
    commaDelimiter: false, importMode: "append"
  };
  var state = {
    entries: [],
    settings: Object.assign({}, defaultSettings),
    selection: 0,
    page: 0
  };
  var undoStack = [], redoStack = [];
  var entriesVersion = 0; // シートキャッシュと警告件数の鍵

  function pageCount() {
    return Math.max(1, Math.ceil(state.entries.length / PER_PAGE));
  }
  function maxIndex() { return pageCount() * PER_PAGE - 1; }

  /* ---------- 保存・復元 ---------- */
  var saveStateEl = document.getElementById("save-state");
  var saveSoon = QRCommon.debounce(function () {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        entries: state.entries, settings: state.settings
      }));
      var now = new Date();
      saveStateEl.textContent = "保存済み " +
        String(now.getHours()).padStart(2, "0") + ":" +
        String(now.getMinutes()).padStart(2, "0");
    } catch (e) {
      saveStateEl.textContent = "保存できませんでした";
    }
  }, 300);
  function markDirty() {
    if (saveStateEl.textContent !== "保存中…")
      saveStateEl.textContent = "保存中…";
    saveSoon();
  }
  function restore() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (Array.isArray(data.entries))
        state.entries = data.entries.map(function (e) { return String(e); });
      if (data.settings)
        state.settings = Object.assign({}, defaultSettings, data.settings);
    } catch (e) { /* 壊れていたら初期状態で始める */ }
  }

  /* ---------- 履歴（取り消し／やり直し） ---------- */
  function pushHistory() {
    undoStack.push(JSON.stringify(state.entries));
    if (undoStack.length > 200) undoStack.shift();
    redoStack = [];
    updateUndoButtons();
  }
  function applyHistory(from, to) {
    if (from.length === 0) return;
    to.push(JSON.stringify(state.entries));
    state.entries = JSON.parse(from.pop());
    entriesVersion++;
    state.selection = clamp(state.selection, 0, maxIndex());
    state.page = clamp(state.page, 0, pageCount() - 1);
    render();
    markDirty();
    updateUndoButtons();
  }
  function updateUndoButtons() {
    document.getElementById("undo-btn").disabled = undoStack.length === 0;
    document.getElementById("redo-btn").disabled = redoStack.length === 0;
  }

  /* ---------- QR生成（キャッシュ付き） ---------- */
  var qrCache = new Map();
  function encodeCached(text) {
    var s = state.settings;
    var key = s.ec + "|" + s.version + "|" + text;
    if (!qrCache.has(key)) {
      if (qrCache.size > 2000) qrCache.clear();
      qrCache.set(key, QRCode.encode(text, { ecLevel: s.ec, version: s.version }));
    }
    return qrCache.get(key);
  }
  // モジュール列を横方向ランにまとめたパス（モジュール座標系）
  function qrPath(qr) {
    var d = "";
    for (var r = 0; r < qr.size; r++) {
      var c = 0;
      while (c < qr.size) {
        if (qr.modules[r][c]) {
          var start = c;
          while (c < qr.size && qr.modules[r][c]) c++;
          d += "M" + start + " " + r + "h" + (c - start) + "v1h-" + (c - start) + "Z";
        } else c++;
      }
    }
    return d;
  }
  var pathCache = new WeakMap();
  function qrPathCached(qr) {
    if (!pathCache.has(qr)) pathCache.set(qr, qrPath(qr));
    return pathCache.get(qr);
  }

  /* ---------- シート描画（SVG文字列） ---------- */
  function sheetSVG(page, options) {
    var s = state.settings;
    var forExport = options && options.forExport;
    var parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
      PAGE_W + " " + PAGE_H + '">'];
    parts.push('<rect x="0" y="0" width="' + PAGE_W + '" height="' + PAGE_H + '" fill="#ffffff"/>');
    var qrSize = s.size * LABEL;
    var inset = (LABEL - qrSize) / 2;
    for (var slot = 0; slot < PER_PAGE; slot++) {
      var index = page * PER_PAGE + slot;
      var cell = SEQUENCES[s.direction][slot];
      var pos = labelXY(cell[0], cell[1]);
      if (!forExport || s.framesInExport) {
        parts.push('<rect x="' + pos.x + '" y="' + pos.y + '" width="' + LABEL +
          '" height="' + LABEL + '" rx="2" fill="none" stroke="#cfc9b8" stroke-width="0.25"/>');
      }
      var text = index < state.entries.length ? state.entries[index] : "";
      if (text) {
        var qr = encodeCached(text);
        var qx = pos.x + inset, qy = pos.y + inset;
        if (qr) {
          var scale = qrSize / (qr.size + 8);
          parts.push('<rect x="' + qx + '" y="' + qy + '" width="' + qrSize +
            '" height="' + qrSize + '" fill="' + s.bg + '"/>');
          parts.push('<path d="' + qrPathCached(qr) + '" fill="' + s.fg +
            '" transform="translate(' + (qx + 4 * scale) + " " + (qy + 4 * scale) +
            ") scale(" + scale + ')"/>');
        } else {
          parts.push('<g stroke="#c0392b" stroke-width="0.6">' +
            '<line x1="' + qx + '" y1="' + qy + '" x2="' + (qx + qrSize) + '" y2="' + (qy + qrSize) + '"/>' +
            '<line x1="' + (qx + qrSize) + '" y1="' + qy + '" x2="' + qx + '" y2="' + (qy + qrSize) + '"/></g>');
        }
      }
      if (!forExport && s.showNumbers) {
        parts.push('<text x="' + (pos.x + 1.2) + '" y="' + (pos.y + 3.4) +
          '" font-size="2.8" fill="#a39c88" font-family="sans-serif">' +
          (index + 1) + "</text>");
      }
    }
    parts.push("</svg>");
    return parts.join("");
  }

  function overflowCount() {
    var n = 0;
    state.entries.forEach(function (text) {
      if (text && !encodeCached(text)) n++;
    });
    return n;
  }

  /* ---------- プレビューとページ送り ---------- */
  var slotEl = document.getElementById("sheet-slot");
  var viewportEl = document.getElementById("sheet-viewport");
  var baseSheet = null, overlaySheet = null, frameEl = null;
  var transition = null; // {from,to,axis,progress,animating}

  // シートDOMのキャッシュ。70件分のSVGは約123KBあり、組み直すたびに
  // 文字列生成＋HTML解析＋レイアウトが走る。内容が変わっていない
  // ページ（ページ送りの戻り、選択移動、設定の往復など）は再利用する。
  var sheetCache = new Map();
  function sheetKey(page) {
    var st = state.settings;
    return [page, entriesVersion, st.size, st.ec, st.version, st.fg, st.bg,
      st.direction, st.showNumbers].join("|");
  }
  function makeSheet(page, className) {
    var key = sheetKey(page);
    var div = sheetCache.get(key);
    if (!div) {
      div = document.createElement("div");
      div.innerHTML = sheetSVG(page, { forExport: false });
      sheetCache.set(key, div);
      // ページ送りで2枚使う分＋αだけ残す
      while (sheetCache.size > 4)
        sheetCache.delete(sheetCache.keys().next().value);
    } else {
      // 最近使ったものを後ろへ（古いものから捨てるため）
      sheetCache.delete(key);
      sheetCache.set(key, div);
    }
    div.className = "sheet" + (className ? " " + className : "");
    div.style.transform = "";
    div.style.opacity = "";
    div.style.boxShadow = "";
    return div;
  }
  // スライダー・色の連続入力では、1フレームに1回だけ描き直す
  var sheetsRaf = 0;
  function scheduleRenderSheets() {
    if (sheetsRaf) return;
    sheetsRaf = requestAnimationFrame(function () {
      sheetsRaf = 0;
      renderSheets();
    });
  }
  function renderSheets() {
    slotEl.innerHTML = "";
    overlaySheet = null;
    if (transition) {
      // 真ん中のページは動かさず、上にかぶさるページだけ動く
      var forward = transition.to > transition.from;
      var basePage = forward ? transition.to : transition.from;
      var overPage = forward ? transition.from : transition.to;
      baseSheet = makeSheet(basePage);
      overlaySheet = makeSheet(overPage, "overlay");
      slotEl.appendChild(baseSheet);
      slotEl.appendChild(overlaySheet);
      applyTransition();
    } else {
      baseSheet = makeSheet(state.page);
      slotEl.appendChild(baseSheet);
      // キャッシュ再利用時はクリック判定が付いている（向きが変われば別シート）
      if (!baseSheet.dataset.hits) {
        addCellHits(baseSheet);
        baseSheet.dataset.hits = "1";
      }
    }
    frameEl = document.createElement("div");
    frameEl.className = "selection-frame";
    lastFrameStyle = "";
    slotEl.appendChild(frameEl);
    positionFrame(false);
  }
  function applyTransition() {
    if (!transition || !overlaySheet) return;
    var p = transition.progress;
    var forward = transition.to > transition.from;
    if (!transition.dist) {
      var rect = slotRect();
      transition.dist = (transition.axis === "y" ? rect.height : rect.width) + 28;
    }
    var dist = transition.dist;
    var offset, opacity;
    if (forward) {
      offset = -p * dist;          // 今のページが上を滑り去る
      opacity = 1 - p;
    } else {
      offset = -(1 - p) * dist;    // 前のページが上へ滑り込む
      opacity = p;
    }
    overlaySheet.style.transform = transition.axis === "y"
      ? "translateY(" + offset + "px)" : "translateX(" + offset + "px)";
    overlaySheet.style.opacity = String(opacity);
    overlaySheet.style.boxShadow = "0 10px 34px rgba(0,0,0," +
      (0.10 + 0.16 * (forward ? 1 - p : p)) + ")";
  }
  function settleTransition(commit) {
    if (!transition) return;
    var target = commit ? 1 : 0;
    var from = transition.progress;
    var start = performance.now();
    var duration = 320;
    transition.animating = true;
    function step(now) {
      if (!transition) return;
      var t = clamp((now - start) / duration, 0, 1);
      var eased = 1 - Math.pow(1 - t, 3);
      transition.progress = from + (target - from) * eased;
      applyTransition();
      if (t < 1) requestAnimationFrame(step);
      else {
        if (commit) state.page = transition.to;
        transition = null;
        render();
      }
    }
    requestAnimationFrame(step);
  }
  function goToPage(page, axis) {
    page = clamp(page, 0, pageCount() - 1);
    if (page === state.page || transition) return;
    transition = { from: state.page, to: page, axis: axis || "y", progress: 0 };
    renderSheets();
    updateLabels();
    settleTransition(true);
  }

  // ホイール／トラックパッド: 全スクロールを「離れた」ものとして扱い、
  // 入力が止まったら必ずどちらかのページへ着地する。端では何も動かない。
  var wheelRaw = 0, wheelAxis = "y", wheelTimer = null, wheelVelocity = 0, lastWheelAt = 0;
  viewportEl.addEventListener("wheel", function (event) {
    event.preventDefault();
    if (transition && transition.animating) return;
    var dx = event.deltaX, dy = event.deltaY;
    if (event.deltaMode === 1) { dx *= 16; dy *= 16; }
    var axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    var delta = axis === "x" ? dx : dy;
    if (!transition) {
      var to = state.page + (delta > 0 ? 1 : -1);
      if (to < 0 || to > pageCount() - 1) return; // 端の外方向では何も動かさない
      transition = { from: state.page, to: to, axis: axis, progress: 0 };
      wheelRaw = 0; wheelAxis = axis;
      renderSheets();
    }
    if (axis !== wheelAxis) return;
    var forward = transition.to > transition.from;
    wheelRaw += forward ? delta : -delta;
    var rect = slotRect();
    var dist = (wheelAxis === "y" ? rect.height : rect.width) + 28;
    wheelRaw = clamp(wheelRaw, 0, dist);
    transition.progress = wheelRaw / dist;
    var now = performance.now();
    if (lastWheelAt) wheelVelocity = delta / Math.max(1, now - lastWheelAt);
    lastWheelAt = now;
    applyTransition();
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(function () {
      var projected = transition.progress +
        Math.abs(wheelVelocity) * 250 / dist * (wheelRaw > 0 ? 1 : 0);
      settleTransition(projected >= 0.5);
      wheelRaw = 0; wheelVelocity = 0;
    }, 140);
  }, { passive: false });

  /* ---------- 選択枠 ---------- */
  var framePos = null;      // 現在の枠位置（mm、ラベル左上）
  var frameAnim = null;
  function frameTargetPos() {
    var cell = cellOf(state.selection);
    return labelXY(cell.col, cell.row);
  }
  // スロット寸法は長押し・枠アニメーションの毎フレーム読むと
  // レイアウト計算を強いるため、大きさが変わるまで覚えておく
  var cachedSlotRect = null;
  function slotRect() {
    if (!cachedSlotRect) cachedSlotRect = slotEl.getBoundingClientRect();
    return cachedSlotRect;
  }
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(function () {
      cachedSlotRect = null;
      if (transition) transition.dist = 0;
      drawFrame();
    }).observe(slotEl);
  }
  var lastFrameStyle = "";
  function drawFrame() {
    if (!frameEl || !framePos) return;
    var cell = cellOf(state.selection);
    var visible = !transition && cell.page === state.page;
    var display = visible ? "block" : "none";
    if (frameEl.style.display !== display) frameEl.style.display = display;
    if (!visible) return;
    var scale = slotRect().width / PAGE_W;
    var styleKey = scale + "|" + framePos.x + "|" + framePos.y;
    if (styleKey === lastFrameStyle && frameEl.dataset.sized) return;
    lastFrameStyle = styleKey;
    if (!frameEl.dataset.sized || frameEl.dataset.scale !== String(scale)) {
      frameEl.dataset.sized = "1";
      frameEl.dataset.scale = String(scale);
      frameEl.style.width = LABEL * scale + "px";
      frameEl.style.height = LABEL * scale + "px";
      frameEl.style.left = "0";
      frameEl.style.top = "0";
    }
    frameEl.style.transform = "translate(" + framePos.x * scale + "px," +
      framePos.y * scale + "px)";
  }
  function positionFrame(animate, duration) {
    var target = frameTargetPos();
    if (!framePos || !animate) {
      framePos = target;
      drawFrame();
      return;
    }
    var from = { x: framePos.x, y: framePos.y };
    var dist = Math.hypot(target.x - from.x, target.y - from.y);
    var dur = duration || clamp(140 + dist * 1.6, 160, 420);
    var start = performance.now();
    cancelAnimationFrame(frameAnim);
    function step(now) {
      var t = clamp((now - start) / dur, 0, 1);
      var eased = 1 - Math.pow(1 - t, 3);
      framePos = {
        x: from.x + (target.x - from.x) * eased,
        y: from.y + (target.y - from.y) * eased
      };
      drawFrame();
      if (t < 1) frameAnim = requestAnimationFrame(step);
    }
    frameAnim = requestAnimationFrame(step);
  }
  function addCellHits(sheet) {
    for (var slot = 0; slot < PER_PAGE; slot++) {
      (function (slot) {
        var cell = SEQUENCES[state.settings.direction][slot];
        var pos = labelXY(cell[0], cell[1]);
        var hit = document.createElement("div");
        hit.className = "cell-hit";
        hit.style.left = (pos.x / PAGE_W * 100) + "%";
        hit.style.top = (pos.y / PAGE_H * 100) + "%";
        hit.style.width = (LABEL / PAGE_W * 100) + "%";
        hit.style.height = (LABEL / PAGE_H * 100) + "%";
        hit.addEventListener("click", function () {
          select(state.page * PER_PAGE + slot, true);
          // 隠れた結線用入力欄へフォーカスすると矢印キーが捨てられるため、
          // フォーカスは外してキー操作（単押し・長押し）を受け付ける
          if (document.activeElement && document.activeElement.blur) {
            document.activeElement.blur();
          }
        });
        sheet.appendChild(hit);
      })(slot);
    }
  }
  function select(index, animate) {
    index = clamp(index, 0, maxIndex());
    var cell = cellOf(index);
    state.selection = index;
    if (cell.page !== state.page && !transition) {
      // ページまたぎ: 目的地シート上で枠が反対側へ飛ぶ
      state.page = cell.page;
      renderSheets();
      updateLabels();
      syncCellInput();
      positionFrame(animate);
      return;
    }
    updateLabels();
    syncCellInput();
    positionFrame(animate);
  }

  /* ---------- 矢印キー（単発＋長押し連続） ---------- */
  function neighbor(index, dir) {
    var cell = cellOf(index);
    var col = cell.col, row = cell.row, page = cell.page;
    if (dir === "right") {
      if (col < COLS - 1) col++;
      else { col = 0; row++; if (row >= ROWS) { page++; row = 0; } }
    } else if (dir === "left") {
      if (col > 0) col--;
      else { col = COLS - 1; row--; if (row < 0) { page--; row = ROWS - 1; } }
    } else if (dir === "down") {
      if (row < ROWS - 1) row++;
      else { page++; row = 0; }
    } else if (dir === "up") {
      if (row > 0) row--;
      else { page--; row = ROWS - 1; }
    }
    if (page < 0 || page > pageCount() - 1) return null;
    return page * PER_PAGE + slotOf(state.settings.direction, col, row);
  }
  var hold = null;
  function startHold(dir) {
    var seq = [state.selection];
    hold = { dir: dir, seq: seq, progress: 0, startedAt: performance.now(),
             lastAt: performance.now(), raf: 0, timer: 0 };
    hold.timer = setTimeout(function () {
      if (!hold) return;
      hold.startedAt = performance.now();
      hold.lastAt = performance.now();
      hold.raf = requestAnimationFrame(holdStep);
    }, 380);
  }
  function holdStep(now) {
    if (!hold) return;
    var dt = (now - hold.lastAt) / 1000;
    hold.lastAt = now;
    var elapsed = (now - hold.startedAt) / 1000;
    var speed = 7 + 5 * clamp(elapsed / 0.9, 0, 1); // 7→12マス/秒
    hold.progress += speed * dt;
    // 経路を必要分だけ伸ばす
    while (hold.seq.length < Math.floor(hold.progress) + 2) {
      var next = neighbor(hold.seq[hold.seq.length - 1], hold.dir);
      if (next === null) { hold.progress = Math.min(hold.progress, hold.seq.length - 1); break; }
      hold.seq.push(next);
    }
    var k = Math.floor(hold.progress);
    var frac = hold.progress - k;
    var a = cellOf(hold.seq[k]);
    var b = cellOf(hold.seq[Math.min(k + 1, hold.seq.length - 1)]);
    var pa = labelXY(a.col, a.row), pb = labelXY(b.col, b.row);
    // 端の外へ出ないようシート範囲内に収める
    framePos = {
      x: clamp(pa.x + (pb.x - pa.x) * frac, LEFT, LEFT + (COLS - 1) * PITCH),
      y: clamp(pa.y + (pb.y - pa.y) * frac, TOP, TOP + (ROWS - 1) * PITCH)
    };
    var nearest = hold.seq[clamp(Math.round(hold.progress), 0, hold.seq.length - 1)];
    if (nearest !== state.selection) {
      state.selection = nearest;
      var cell = cellOf(nearest);
      if (cell.page !== state.page) { state.page = cell.page; renderSheets(); }
      updateLabels();
      syncCellInput();
    }
    drawFrame();
    hold.raf = requestAnimationFrame(holdStep);
  }
  function endHold() {
    if (!hold) return;
    clearTimeout(hold.timer);
    cancelAnimationFrame(hold.raf);
    var nearest = hold.seq[clamp(Math.round(hold.progress), 0, hold.seq.length - 1)];
    hold = null;
    select(nearest, true);
    positionFrame(true, 140);
  }

  /* ---------- 表示更新 ---------- */
  // 変わっていない文字・状態は書き換えない（長押し移動中は毎フレーム
  // 呼ばれるため、DOM書き込みと警告件数の全件走査を避ける）
  function setText(id, text) {
    var el = document.getElementById(id);
    if (el.textContent !== text) el.textContent = text;
  }
  function setDisabled(id, disabled) {
    var el = document.getElementById(id);
    if (el.disabled !== disabled) el.disabled = disabled;
  }
  var overflowCache = { key: "", n: 0 };
  function overflowCountCached() {
    var key = entriesVersion + "|" + state.settings.ec + "|" +
      state.settings.version;
    if (overflowCache.key !== key)
      overflowCache = { key: key, n: overflowCount() };
    return overflowCache.n;
  }
  function updateLabels() {
    setText("count-label", state.entries.length + "件");
    setText("page-label", (state.page + 1) + " / " + pageCount());
    setDisabled("prev-page", state.page <= 0);
    setDisabled("next-page", state.page >= pageCount() - 1);
    var cell = cellOf(state.selection);
    setText("selection-label",
      "選択中：" + (state.selection + 1) + "番目（" + (cell.page + 1) +
      "ページ・" + (cell.row + 1) + "段・" + (cell.col + 1) + "列）");
    setText("cell-label", "選択中のマス（" + (state.selection + 1) + "番目）");
    var warn = document.getElementById("overflow-warn");
    var n = overflowCountCached();
    if (warn.hidden !== (n === 0)) warn.hidden = n === 0;
    if (n > 0) setText("overflow-warn",
      n + "件がこの型番・誤り訂正レベルに入りません。" +
      "型番を自動にするか、大きい型番を選んでください。");
  }
  function render() {
    state.page = clamp(state.page, 0, pageCount() - 1);
    state.selection = clamp(state.selection, 0, maxIndex());
    renderSheets();
    updateLabels();
    syncCellInput();
  }
  function syncCellInput() {
    var input = document.getElementById("cell-input");
    if (document.activeElement === input && input.dataset.dirty === "1") return;
    input.value = state.selection < state.entries.length
      ? state.entries[state.selection] : "";
    input.dataset.dirty = "";
  }

  /* ---------- 入力・編集 ---------- */
  function mutate(fn) {
    pushHistory();
    fn();
    entriesVersion++;
    render();
    markDirty();
  }
  var seqInput = document.getElementById("seq-input");
  function addSequential() {
    var text = seqInput.value.trim();
    if (!text) return;
    mutate(function () {
      state.entries.push(text);
      state.selection = state.entries.length - 1;
      state.page = cellOf(state.selection).page;
    });
    seqInput.value = "";
    seqInput.focus();
  }
  document.getElementById("seq-add").addEventListener("click", addSequential);
  seqInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") addSequential();
  });

  var cellInput = document.getElementById("cell-input");
  cellInput.addEventListener("input", function () { cellInput.dataset.dirty = "1"; });
  function commitCell() {
    if (cellInput.dataset.dirty !== "1") return;
    var text = cellInput.value.trim();
    var index = state.selection;
    var current = index < state.entries.length ? state.entries[index] : "";
    cellInput.dataset.dirty = "";
    if (text === current) return;
    mutate(function () {
      while (state.entries.length <= index) state.entries.push("");
      state.entries[index] = text;
      while (state.entries.length && state.entries[state.entries.length - 1] === "")
        state.entries.pop();
    });
  }
  cellInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") { commitCell(); cellInput.blur(); }
  });
  cellInput.addEventListener("blur", commitCell);

  function deleteSelected() {
    if (state.selection >= state.entries.length) return;
    mutate(function () {
      state.entries.splice(state.selection, 1);
      state.selection = clamp(state.selection, 0, maxIndex());
    });
  }
  document.getElementById("delete-btn").addEventListener("click", deleteSelected);

  var clearDialog = document.getElementById("clear-dialog");
  document.getElementById("clear-all").addEventListener("click", function () {
    if (state.entries.length) clearDialog.classList.add("open");
  });
  document.getElementById("clear-cancel").addEventListener("click", function () {
    clearDialog.classList.remove("open");
  });
  clearDialog.addEventListener("click", function (event) {
    if (event.target === clearDialog) clearDialog.classList.remove("open");
  });
  document.getElementById("clear-confirm").addEventListener("click", function () {
    clearDialog.classList.remove("open");
    mutate(function () { state.entries = []; state.selection = 0; state.page = 0; });
  });

  /* ---------- インポート ---------- */
  function parseImport(text) {
    var lines = String(text).split(/\r\n|\r|\n/);
    var items = [];
    lines.forEach(function (line) {
      var parts = state.settings.commaDelimiter ? line.split(",") : [line];
      parts.forEach(function (part) {
        var trimmed = part.trim();
        if (trimmed) items.push(trimmed);
      });
    });
    return items;
  }
  function importItems(items) {
    if (!items.length) return;
    mutate(function () {
      if (state.settings.importMode === "replace") state.entries = items.slice();
      else state.entries = state.entries.concat(items);
      state.selection = clamp(state.selection, 0, maxIndex());
    });
  }
  /* ドロップ枠・貼り付け欄は見た目層（maker-ui）がサイドバーの
   * その場に描くため、このスクリプトの実行時点ではまだ無い。
   * 直接結線せず、文書への委譲で受ける。 */
  var fileInput = document.getElementById("file-input");
  function dropZoneOf(event) {
    return event.target.closest ? event.target.closest("#maker-drop-zone") : null;
  }
  document.addEventListener("click", function (event) {
    if (dropZoneOf(event)) fileInput.click();
  });
  document.addEventListener("keydown", function (event) {
    if (dropZoneOf(event) && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault(); fileInput.click();
    }
  });
  fileInput.addEventListener("change", function () {
    if (fileInput.files.length) readFile(fileInput.files[0]);
    fileInput.value = "";
  });
  function readFile(file) {
    var reader = new FileReader();
    reader.onload = function () { importItems(parseImport(reader.result)); };
    reader.readAsText(file);
  }
  ["dragenter", "dragover"].forEach(function (name) {
    document.addEventListener(name, function (event) {
      var zone = dropZoneOf(event);
      if (!zone) return;
      event.preventDefault();
      zone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach(function (name) {
    document.addEventListener(name, function (event) {
      var zone = dropZoneOf(event);
      if (!zone) return;
      event.preventDefault();
      zone.classList.remove("dragover");
    });
  });
  document.addEventListener("drop", function (event) {
    if (!dropZoneOf(event)) return;
    var files = event.dataTransfer.files;
    if (files.length) readFile(files[0]);
    else importItems(parseImport(event.dataTransfer.getData("text/plain")));
  });
  document.getElementById("paste-import").addEventListener("click", function () {
    var area = document.getElementById("paste-area");
    if (!area) return;
    importItems(parseImport(area.value));
    area.value = "";
  });

  /* ---------- ランダムID発行 ----------
   * IDは4桁・0-9a-zA-Zの62文字、割り当てはランダム（連番にしない）。
   * CraftのJSON（readerのCraft連携と同じ接続設定を共有）を読み、
   * 登録済みIDを除外して空きから選ぶ。あわせてシート内の既存と
   * reader側ローカルの登録済みも除外する（Craftが古い場合の保険）。
   * 発行済みの記録はどこにも書かない。発行したらすぐに登録する運用。
   * Craft未設定・接続失敗時は発行を止める（登録済み除外ができない
   * 発行は重複の元になるため）。 */
  var randomBusy = false;
  var lastIssuedIds = [];
  function setRandomStatus(message) {
    var el = document.getElementById("random-status");
    if (el) el.textContent = message;
  }
  function loadCraftSettings() {
    try {
      var parsed = JSON.parse(localStorage.getItem("qr-manager-craft-v1") || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) { return {}; }
  }
  function localRegisteredIds() {
    var ids = [];
    try {
      var parsed = JSON.parse(localStorage.getItem("qr-manager-reader-v1") || "{}");
      if (parsed && parsed.items && typeof parsed.items === "object") {
        ids = Object.keys(parsed.items);
      }
    } catch (e) { /* 読めなければ除外なし */ }
    return ids;
  }
  function issueRandomIds() {
    if (randomBusy) return;
    var countEl = document.getElementById("random-count");
    var count = Number(countEl && countEl.value);
    if (!Number.isInteger(count) || count < 1 || count > 10000) {
      setRandomStatus("発行する個数を1〜10000の整数で指定してください。");
      return;
    }
    var settings = loadCraftSettings();
    if (!settings.apiUrl) {
      setRandomStatus("Craft連携が未設定のため発行を止めました。" +
        "読取画面の「Craft連携」でAPI URLとキーを設定してください。" +
        "登録済みを除外できない発行は重複の元になります。");
      return;
    }
    var core = window.QRReaderCore;
    if (!core || typeof core.createCraftClient !== "function") {
      setRandomStatus("Craft連携の読み込みが終わっていません。再読み込みしてください。");
      return;
    }
    randomBusy = true;
    var issueBtn = document.getElementById("random-issue");
    if (issueBtn) issueBtn.disabled = true;
    setRandomStatus("Craftの登録済みIDを確認しています…");
    var client;
    try {
      client = core.createCraftClient({
        apiUrl: settings.apiUrl, apiKey: settings.apiKey || ""
      });
    } catch (err) {
      randomBusy = false;
      if (issueBtn) issueBtn.disabled = false;
      setRandomStatus("発行を止めました：" + (err && err.message ? err.message : err));
      return;
    }
    client.load(settings.documentId || "").then(function (result) {
      var exclude = new Set();
      (result.parsed.items || []).forEach(function (item) {
        if (item && item.id) exclude.add(String(item.id));
      });
      var craftCount = exclude.size;
      state.entries.forEach(function (entry) { if (entry) exclude.add(entry); });
      localRegisteredIds().forEach(function (id) { exclude.add(id); });
      var ids = QRCommon.randomIds(count, exclude);
      lastIssuedIds = ids;
      var output = document.getElementById("random-output");
      if (output) output.value = QRCommon.idsToCsv(ids);
      importItems(ids);
      setRandomStatus(ids.length + "件発行しました（Craft登録済み" + craftCount +
        "件を除外、シートへ" +
        (state.settings.importMode === "replace" ? "置き換え" : "追加") +
        "）。発行済みの記録は残らないため、すぐに登録してください。");
    }).catch(function (err) {
      setRandomStatus("発行を止めました。Craftを確認できませんでした：" +
        (err && err.message ? err.message : err));
    }).then(function () {
      randomBusy = false;
      if (issueBtn) issueBtn.disabled = false;
    });
  }
  document.getElementById("random-issue").addEventListener("click", issueRandomIds);
  document.getElementById("random-copy").addEventListener("click", function () {
    var output = document.getElementById("random-output");
    var text = output ? output.value : "";
    if (!text) { setRandomStatus("まだ発行していません。"); return; }
    var done = function () {
      setRandomStatus(lastIssuedIds.length + "件のCSVをコピーしました。");
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () {
        output.focus(); output.select();
        setRandomStatus("コピーできませんでした。欄を選んだので手動でコピーしてください。");
      });
    } else {
      output.focus(); output.select();
      setRandomStatus("欄を選んだので手動でコピーしてください。");
    }
  });
  document.getElementById("random-download").addEventListener("click", function () {
    if (!lastIssuedIds.length) { setRandomStatus("まだ発行していません。"); return; }
    QRCommon.downloadBlob(
      new Blob([QRCommon.idsToCsv(lastIssuedIds) + "\n"],
        { type: "text/csv;charset=utf-8" }),
      "random-ids.csv");
    setRandomStatus(lastIssuedIds.length + "件のCSVをダウンロードしました。");
  });

  /* ---------- 設定UI ---------- */
  function bindSegmented(id, get, set) {
    var root = document.getElementById(id);
    function refresh() {
      root.querySelectorAll("button").forEach(function (btn) {
        btn.classList.toggle("active", btn.dataset.value === String(get()));
      });
    }
    root.querySelectorAll("button").forEach(function (btn) {
      btn.addEventListener("click", function () { set(btn.dataset.value); refresh(); });
    });
    refresh();
    return refresh;
  }
  function bindSwitch(id, get, set) {
    var el = document.getElementById(id);
    function refresh() { el.setAttribute("aria-checked", get() ? "true" : "false"); }
    el.addEventListener("click", function () { set(!get()); refresh(); });
    refresh();
    return refresh;
  }
  function settingsChanged() {
    render();
    markDirty();
  }
  bindSegmented("import-mode",
    function () { return state.settings.importMode; },
    function (v) { state.settings.importMode = v; markDirty(); });
  bindSwitch("comma-switch",
    function () { return state.settings.commaDelimiter; },
    function (v) { state.settings.commaDelimiter = v; markDirty(); });
  bindSegmented("ec-segmented",
    function () { return state.settings.ec; },
    function (v) { state.settings.ec = v; settingsChanged(); });
  bindSwitch("numbers-switch",
    function () { return state.settings.showNumbers; },
    function (v) { state.settings.showNumbers = v; settingsChanged(); });
  bindSwitch("frames-switch",
    function () { return state.settings.framesInExport; },
    function (v) { state.settings.framesInExport = v; settingsChanged(); });

  var sizeSlider = document.getElementById("size-slider");
  var sizeValue = document.getElementById("size-value");
  function refreshSize() {
    sizeSlider.value = state.settings.size;
    sizeValue.textContent = state.settings.size.toFixed(2) +
      "（" + (state.settings.size * LABEL).toFixed(1) + "mm）";
  }
  sizeSlider.addEventListener("input", function () {
    state.settings.size = parseFloat(sizeSlider.value);
    refreshSize();
    scheduleRenderSheets();
    markDirty();
  });

  var versionSelect = document.getElementById("version-select");
  versionSelect.innerHTML = '<option value="0">自動（入る最小の型番）</option>' +
    Array.from({ length: QRCode.MAX_VERSION }, function (_, i) {
      return '<option value="' + (i + 1) + '">型番' + (i + 1) +
        "（" + (21 + i * 4) + "×" + (21 + i * 4) + "）</option>";
    }).join("");
  versionSelect.addEventListener("change", function () {
    state.settings.version = parseInt(versionSelect.value, 10);
    settingsChanged();
  });

  var directionSelect = document.getElementById("direction-select");
  directionSelect.innerHTML = DIRECTIONS.map(function (name, i) {
    return '<option value="' + i + '">' + name + "</option>";
  }).join("");
  directionSelect.addEventListener("change", function () {
    state.settings.direction = parseInt(directionSelect.value, 10);
    framePos = null;
    settingsChanged();
  });

  /* 色欄も見た目層がその場に描くため、委譲で受け、要素が
   * 現れた時点で設定値を写す（下の監視）。 */
  function bindColor(colorId, hexId, key) {
    function refresh() {
      var color = document.getElementById(colorId);
      var hex = document.getElementById(hexId);
      if (color) color.value = state.settings[key];
      if (hex) hex.value = state.settings[key].toUpperCase();
    }
    document.addEventListener("input", function (event) {
      if (event.target.id !== colorId) return;
      state.settings[key] = event.target.value;
      var hex = document.getElementById(hexId);
      if (hex) hex.value = event.target.value.toUpperCase();
      scheduleRenderSheets();
      markDirty();
    });
    document.addEventListener("change", function (event) {
      if (event.target.id !== hexId) return;
      var value = event.target.value.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(value)) {
        state.settings[key] = value.toLowerCase();
        settingsChanged();
      }
      refresh();
    });
    refresh();
    return refresh;
  }
  var refreshFg = bindColor("fg-color", "fg-hex", "fg");
  var refreshBg = bindColor("bg-color", "bg-hex", "bg");
  (function watchColorFields() {
    var sidebar = document.getElementById("sidebar-root");
    if (!sidebar || !window.MutationObserver) return;
    var mo = new MutationObserver(function () {
      if (document.getElementById("fg-color")) {
        refreshFg(); refreshBg();
        mo.disconnect();
      }
    });
    mo.observe(sidebar, { childList: true, subtree: true });
  })();

  function refreshSettingsUI() {
    refreshSize();
    versionSelect.value = String(state.settings.version);
    directionSelect.value = String(state.settings.direction);
    refreshFg(); refreshBg();
    document.querySelectorAll("#ec-segmented button").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.value === state.settings.ec);
    });
    document.querySelectorAll("#import-mode button").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.value === state.settings.importMode);
    });
    document.getElementById("comma-switch").setAttribute("aria-checked",
      state.settings.commaDelimiter ? "true" : "false");
    document.getElementById("numbers-switch").setAttribute("aria-checked",
      state.settings.showNumbers ? "true" : "false");
    document.getElementById("frames-switch").setAttribute("aria-checked",
      state.settings.framesInExport ? "true" : "false");
  }

  /* ---------- キーボード ---------- */
  var ARROWS = { ArrowRight: "right", ArrowLeft: "left", ArrowDown: "down", ArrowUp: "up" };
  document.addEventListener("keydown", function (event) {
    if (document.documentElement.dataset.screen !== "maker") return;
    var target = event.target;
    // 隠れた結線用要素（.native-staging内）は入力欄として扱わない。
    // ここにフォーカスがあると矢印キーの単押し・長押しが効かなくなる
    var inStaging = target && target.closest &&
      target.closest(".native-staging");
    var inField = !inStaging && target && (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" || target.tagName === "SELECT");
    var mod = event.metaKey || event.ctrlKey;
    if (mod && (event.key === "z" || event.key === "Z")) {
      // 未確定の入力がある間はブラウザ標準の取り消しに任せる
      if (inField && target.value && target.dataset.dirty === "1") return;
      if (inField && target === seqInput && seqInput.value) return;
      event.preventDefault();
      if (event.shiftKey) applyHistory(redoStack, undoStack);
      else applyHistory(undoStack, redoStack);
      return;
    }
    if (event.ctrlKey && (event.key === "y" || event.key === "Y")) {
      event.preventDefault();
      applyHistory(redoStack, undoStack);
      return;
    }
    if (inField) return;
    if (ARROWS[event.key]) {
      event.preventDefault();
      if (event.repeat || hold) return;
      var next = neighbor(state.selection, ARROWS[event.key]);
      if (next !== null) select(next, true);
      startHold(ARROWS[event.key]);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      deleteSelected();
    } else if (event.key === "Escape") {
      clearDialog.classList.remove("open");
    }
  });
  document.addEventListener("keyup", function (event) {
    if (document.documentElement.dataset.screen !== "maker") return;
    if (ARROWS[event.key] && hold && hold.dir === ARROWS[event.key]) endHold();
  });
  window.addEventListener("blur", function () { if (hold) endHold(); });
  // 別の画面へ切り替えたら長押し移動を残さず、戻ったら枠を取り直す
  document.addEventListener("qr-screen-visibility", function (event) {
    if (!event.detail || event.detail.view !== "maker") return;
    if (!event.detail.visible) {
      if (hold) endHold();
    } else {
      cachedSlotRect = null;
      drawFrame();
    }
  });
  window.addEventListener("resize", function () {
    cachedSlotRect = null;
    if (transition) transition.dist = 0;
    drawFrame();
  });

  document.getElementById("prev-page").addEventListener("click", function () {
    goToPage(state.page - 1, "y");
  });
  document.getElementById("next-page").addEventListener("click", function () {
    goToPage(state.page + 1, "y");
  });
  document.getElementById("undo-btn").addEventListener("click", function () {
    applyHistory(undoStack, redoStack);
  });
  document.getElementById("redo-btn").addEventListener("click", function () {
    applyHistory(redoStack, undoStack);
  });

  /* ---------- 書き出し ---------- */
  function hexToRgb(hex) {
    return [parseInt(hex.slice(1, 3), 16) / 255,
            parseInt(hex.slice(3, 5), 16) / 255,
            parseInt(hex.slice(5, 7), 16) / 255];
  }
  // ページ内の描画要素を共通形式で返す（PDF・画像で共用）
  function pageElements(page) {
    var s = state.settings;
    var elements = [];
    var qrSize = s.size * LABEL;
    var inset = (LABEL - qrSize) / 2;
    for (var slot = 0; slot < PER_PAGE; slot++) {
      var index = page * PER_PAGE + slot;
      var cell = SEQUENCES[s.direction][slot];
      var pos = labelXY(cell[0], cell[1]);
      if (s.framesInExport)
        elements.push({ type: "frame", x: pos.x, y: pos.y, w: LABEL, h: LABEL });
      var text = index < state.entries.length ? state.entries[index] : "";
      if (!text) continue;
      var qr = encodeCached(text);
      if (!qr) continue;
      var qx = pos.x + inset, qy = pos.y + inset;
      elements.push({ type: "rect", x: qx, y: qy, w: qrSize, h: qrSize, color: s.bg });
      var moduleSize = qrSize / (qr.size + 8);
      for (var r = 0; r < qr.size; r++) {
        var c = 0;
        while (c < qr.size) {
          if (qr.modules[r][c]) {
            var start = c;
            while (c < qr.size && qr.modules[r][c]) c++;
            elements.push({
              type: "rect",
              x: qx + (4 + start) * moduleSize,
              y: qy + (4 + r) * moduleSize,
              w: (c - start) * moduleSize,
              h: moduleSize,
              color: s.fg
            });
          } else c++;
        }
      }
    }
    return elements;
  }

  function exportPDF() {
    var pt = 72 / 25.4;
    var pageW = (PAGE_W * pt).toFixed(2), pageH = (PAGE_H * pt).toFixed(2);
    var pages = pageCount();
    var catalogId = 1, pagesId = 2;
    // 1番=Catalog、2番=Pages（中身は後で埋める）として席を確保しておく
    var objects = ["<< /Type /Catalog /Pages " + pagesId + " 0 R >>", ""];
    function addObject(body) { objects.push(body); return objects.length; }
    var pageIds = [];
    for (var p = 0; p < pages; p++) {
      var stream = "";
      var lastColor = "";
      pageElements(p).forEach(function (el) {
        var x = (el.x * pt).toFixed(2);
        var y = ((PAGE_H - el.y - el.h) * pt).toFixed(2);
        var w = (el.w * pt).toFixed(2), h = (el.h * pt).toFixed(2);
        if (el.type === "frame") {
          stream += "0.81 0.79 0.72 RG 0.7 w " + x + " " + y + " " + w + " " + h + " re S\n";
          lastColor = "";
        } else {
          if (el.color !== lastColor) {
            var rgb = hexToRgb(el.color);
            stream += rgb.map(function (v) { return v.toFixed(3); }).join(" ") + " rg\n";
            lastColor = el.color;
          }
          stream += x + " " + y + " " + w + " " + h + " re f\n";
        }
      });
      var contentId = addObject("<< /Length " + stream.length + " >>\nstream\n" +
        stream + "endstream");
      var pageId = addObject("<< /Type /Page /Parent " + pagesId +
        " 0 R /MediaBox [0 0 " + pageW + " " + pageH +
        "] /Contents " + contentId + " 0 R >>");
      pageIds.push(pageId);
    }
    objects[pagesId - 1] = "<< /Type /Pages /Kids [" +
      pageIds.map(function (id) { return id + " 0 R"; }).join(" ") +
      "] /Count " + pages + " >>";
    var pdf = "%PDF-1.4\n";
    var offsets = [0];
    objects.forEach(function (body, i) {
      offsets.push(pdf.length);
      pdf += (i + 1) + " 0 obj\n" + body + "\nendobj\n";
    });
    var xrefAt = pdf.length;
    pdf += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
    for (var i = 1; i <= objects.length; i++)
      pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    pdf += "trailer\n<< /Size " + (objects.length + 1) + " /Root " + catalogId +
      " 0 R >>\nstartxref\n" + xrefAt + "\n%%EOF";
    QRCommon.downloadBlob(new Blob([pdf], { type: "application/pdf" }),
      "qr-labels-31555.pdf");
  }

  function exportImage(type) {
    var scale = 300 / 25.4; // 300dpi相当
    var canvas = document.createElement("canvas");
    canvas.width = Math.round(PAGE_W * scale);
    canvas.height = Math.round(PAGE_H * scale);
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    pageElements(state.page).forEach(function (el) {
      if (el.type === "frame") {
        ctx.strokeStyle = "#cfc9b8";
        ctx.lineWidth = Math.max(1, 0.25 * scale);
        ctx.beginPath();
        ctx.roundRect(el.x * scale, el.y * scale, el.w * scale, el.h * scale, 2 * scale);
        ctx.stroke();
      } else {
        ctx.fillStyle = el.color;
        ctx.fillRect(el.x * scale, el.y * scale, el.w * scale, el.h * scale);
      }
    });
    canvas.toBlob(function (blob) {
      QRCommon.downloadBlob(blob,
        "qr-labels-31555-p" + (state.page + 1) + "." + (type === "image/png" ? "png" : "jpg"));
    }, type, 0.95);
  }

  function printSheets() {
    var area = document.getElementById("print-area");
    var html = "";
    for (var p = 0; p < pageCount(); p++)
      html += '<div class="print-page">' + sheetSVG(p, { forExport: true }) + "</div>";
    area.innerHTML = html;
    window.print();
  }
  window.addEventListener("afterprint", function () {
    document.getElementById("print-area").innerHTML = "";
  });

  document.getElementById("export-pdf").addEventListener("click", exportPDF);
  document.getElementById("export-png").addEventListener("click", function () {
    exportImage("image/png");
  });
  document.getElementById("export-jpeg").addEventListener("click", function () {
    exportImage("image/jpeg");
  });
  document.getElementById("print-btn").addEventListener("click", printSheets);

  /* ---------- 初期化 ---------- */
  restore();
  refreshSettingsUI();
  render();
  updateUndoButtons();
})();
