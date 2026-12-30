/* reader.js — 読み取り画面（reader.html）
 * 画像（複数・ドラッグ＆ドロップ）とカメラからQRコードを読み取り、
 * IDを一時リストにためて、所在・期限・名称・教科・注釈を
 * 1つずつ／一括で登録・変更する。
 * QRデコードは同梱の jsQR（assets/jsqr.min.js、Apache License 2.0）。
 * BarcodeDetector が使える環境ではそちらを優先し、1枚の画像・映像から
 * 複数のQRコードをまとめて読む。jsQR の場合は重なり付きタイル分割で
 * 走査し、複数個に対応する。
 * 教材情報は localStorage に保存し、JSONで書き出し／読み込みできる。
 * 一時リストは sessionStorage に保持し、再読み込みで消えないようにする。 */
(function (global) {
  "use strict";

  /* ---------- 純粋ロジック（検証用に QRReaderCore として公開） ---------- */

  var ID_PATTERN = /^[0-9A-Za-z]+$/;

  function isValidId(id) {
    return typeof id === "string" && ID_PATTERN.test(id);
  }

  // yyyymmdd 形式で、実在する日付なら true。空文字は「期限なし」で true。
  function isValidDeadline(value) {
    if (value === "" || value == null) return true;
    if (!/^\d{8}$/.test(value)) return false;
    var y = +value.slice(0, 4), m = +value.slice(4, 6), d = +value.slice(6, 8);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    var date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
  }

  function formatDeadline(value) {
    if (!value) return "";
    return value.slice(0, 4) + "/" + value.slice(4, 6) + "/" + value.slice(6, 8);
  }

  // 今日から期限までの日数（期限当日=0、過ぎていれば負）
  function daysUntil(value, today) {
    if (!value) return null;
    var t = today || new Date();
    var base = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    var due = new Date(+value.slice(0, 4), +value.slice(4, 6) - 1, +value.slice(6, 8));
    return Math.round((due - base) / 86400000);
  }

  function emptyData() {
    return { items: {}, locations: [], subjects: [] };
  }

  function blankItem(id) {
    return {
      id: id, name: "", subject: "", deadline: "", note: "", location: "",
      createdAt: "", updatedAt: ""
    };
  }

  // 一時リストへIDを追加。戻り値: "added" / "duplicate" / "invalid"
  function addToTemp(tempIds, rawId) {
    var id = typeof rawId === "string" ? rawId.trim() : "";
    if (!isValidId(id)) return "invalid";
    if (tempIds.indexOf(id) !== -1) return "duplicate";
    tempIds.push(id);
    return "added";
  }

  var EDITABLE_FIELDS = ["name", "subject", "deadline", "note", "location"];

  // 1件を登録・更新する。fields のうち EDITABLE_FIELDS にあるキーだけ反映。
  // 期限が不正なら例外を投げ、何も変更しない。
  function upsertItem(data, id, fields, nowIso) {
    if (!isValidId(id)) throw new Error("IDは英数字で入力してください: " + id);
    if (fields && "deadline" in fields && !isValidDeadline(fields.deadline)) {
      throw new Error("期限は yyyymmdd 形式の実在する日付で入力してください: " + fields.deadline);
    }
    var item = data.items[id] || blankItem(id);
    var isNew = !data.items[id];
    EDITABLE_FIELDS.forEach(function (key) {
      if (fields && key in fields) item[key] = String(fields[key] == null ? "" : fields[key]).trim();
    });
    var now = nowIso || new Date().toISOString();
    if (isNew) item.createdAt = now;
    item.updatedAt = now;
    data.items[id] = item;
    rememberChoice(data.locations, item.location);
    rememberChoice(data.subjects, item.subject);
    return item;
  }

  function rememberChoice(list, value) {
    if (value && list.indexOf(value) === -1) list.push(value);
  }

  // 一括変更: fields に入っているキーだけを全IDへ適用（未登録は登録）。
  // 期限が不正なら例外を投げ、1件も変更しない。
  function applyBulk(data, ids, fields, nowIso) {
    if (fields && "deadline" in fields && !isValidDeadline(fields.deadline)) {
      throw new Error("期限は yyyymmdd 形式の実在する日付で入力してください: " + fields.deadline);
    }
    ids.forEach(function (id) {
      if (!isValidId(id)) throw new Error("IDは英数字で入力してください: " + id);
    });
    ids.forEach(function (id) { upsertItem(data, id, fields, nowIso); });
    return ids.length;
  }

  function exportData(data, nowIso) {
    return {
      app: "qr-manager",
      kind: "reader-data",
      version: 1,
      exportedAt: nowIso || new Date().toISOString(),
      items: Object.keys(data.items).sort().map(function (id) { return data.items[id]; }),
      locations: data.locations.slice(),
      subjects: data.subjects.slice()
    };
  }

  // JSONを取り込む（同じIDは上書き）。戻り値: {added, updated, skipped}
  function importData(data, parsed, nowIso) {
    if (!parsed || typeof parsed !== "object") throw new Error("JSONの形式が違います。");
    var list = Array.isArray(parsed.items) ? parsed.items : null;
    if (!list) throw new Error("items が見つかりません。qr-manager の書き出しファイルを選んでください。");
    var result = { added: 0, updated: 0, skipped: 0 };
    list.forEach(function (raw) {
      if (!raw || !isValidId(raw.id) || !isValidDeadline(raw.deadline || "")) {
        result.skipped++;
        return;
      }
      var existed = !!data.items[raw.id];
      var fields = {};
      EDITABLE_FIELDS.forEach(function (key) { fields[key] = raw[key] || ""; });
      var item = upsertItem(data, raw.id, fields, nowIso);
      if (raw.createdAt) item.createdAt = raw.createdAt;
      if (existed) result.updated++; else result.added++;
    });
    (parsed.locations || []).forEach(function (v) { rememberChoice(data.locations, String(v)); });
    (parsed.subjects || []).forEach(function (v) { rememberChoice(data.subjects, String(v)); });
    return result;
  }


  // ImageData から全QRの文字列を取り出す。
  // jsQR は1枚に複数QRが写ると1個も読めないことがあるため、
  // 全体に加えて重なり付きの正方形タイル（辺 = 短辺/k、半分ずつずらす）を
  // k=1..maxK で走査し、見つけた文字列を重複なく集める。
  // 同じIDが複数写っていても1件にまとまる（一時リストの重複排除と同じ扱い）。
  function decodeImageData(imageData, jsQRfn, maxK) {
    if (typeof jsQRfn !== "function") return [];
    var found = [];
    var seen = {};
    function tryRegion(x, y, w, h) {
      var sub = extractRegion(imageData, x, y, w, h);
      var code = jsQRfn(sub.data, sub.width, sub.height, {
        inversionAttempts: "attemptBoth"
      });
      if (code && !seen[code.data]) {
        seen[code.data] = true;
        found.push(code.data);
      }
    }
    tryRegion(0, 0, imageData.width, imageData.height);
    var minDim = Math.min(imageData.width, imageData.height);
    var limit = maxK == null ? 6 : maxK;
    for (var k = 1; k <= limit; k++) {
      var tile = Math.round(minDim / k);
      if (tile < 120) break;
      var step = Math.max(60, Math.round(tile / 2));
      for (var y = 0; y < imageData.height; y += step) {
        for (var x = 0; x < imageData.width; x += step) {
          var w = Math.min(tile, imageData.width - x);
          var h = Math.min(tile, imageData.height - y);
          if (w >= 100 && h >= 100) tryRegion(x, y, w, h);
          if (x + w >= imageData.width) break;
        }
        if (y + tile >= imageData.height) break;
      }
    }
    return found;
  }

  function extractRegion(imageData, x, y, w, h) {
    var data = new Uint8ClampedArray(w * h * 4);
    for (var row = 0; row < h; row++) {
      var src = ((y + row) * imageData.width + x) * 4;
      data.set(imageData.data.subarray(src, src + w * 4), row * w * 4);
    }
    return { data: data, width: w, height: h };
  }

  global.QRReaderCore = {
    isValidId: isValidId,
    isValidDeadline: isValidDeadline,
    formatDeadline: formatDeadline,
    daysUntil: daysUntil,
    emptyData: emptyData,
    blankItem: blankItem,
    addToTemp: addToTemp,
    upsertItem: upsertItem,
    applyBulk: applyBulk,
    exportData: exportData,
    importData: importData,
    decodeImageData: decodeImageData,
    EDITABLE_FIELDS: EDITABLE_FIELDS
  };

  if (typeof document === "undefined") return;

  /* ---------- 画面 ---------- */

  var STORAGE_KEY = "qr-manager-reader-v1";
  var TEMP_KEY = "qr-manager-reader-temp-v1";
  var DEFAULT_LOCATIONS = ["学校", "家", "家・机", "家・本棚", "家・かばん", "かばん"];
  var DEFAULT_SUBJECTS = ["国語", "数学", "英語", "理科", "社会"];

  var data = loadData();
  var tempIds = loadTemp();
  var editingId = null; // 一時リスト／登録済みで編集中のID（"temp:<id>" / "all:<id>"）

  function loadData() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.items) {
          parsed.locations = parsed.locations || [];
          parsed.subjects = parsed.subjects || [];
          return parsed;
        }
      }
    } catch (e) { /* 壊れていたら空から始める */ }
    return emptyData();
  }

  function saveData() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) { /* 保存失敗は黙る */ }
  }

  function loadTemp() {
    try {
      var raw = sessionStorage.getItem(TEMP_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter(isValidId);
      }
    } catch (e) { /* 無視 */ }
    return [];
  }

  function saveTemp() {
    try { sessionStorage.setItem(TEMP_KEY, JSON.stringify(tempIds)); } catch (e) { /* 無視 */ }
  }

  function $(id) { return document.getElementById(id); }
  var statusEl = $("status");

  function setStatus(message) { statusEl.textContent = message; }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ----- 一覧の描画 ----- */

  function deadlineBadge(item) {
    if (!item.deadline) return "";
    var days = daysUntil(item.deadline);
    if (days < 0) return '<span class="badge overdue">期限切れ ' + (-days) + '日</span>';
    if (days === 0) return '<span class="badge overdue">今日まで</span>';
    if (days <= 3) return '<span class="badge new">あと' + days + '日</span>';
    return "";
  }

  function itemCardHtml(id, where) {
    var item = data.items[id];
    var registered = !!item;
    if (!item) item = blankItem(id);
    var editKey = where + ":" + id;
    var html = '<div class="item-card" data-id="' + escapeHtml(id) + '">';
    html += '<div class="item-main">';
    html += registered && item.name
      ? '<span class="item-name">' + escapeHtml(item.name) + "</span>"
      : '<span class="item-name unregistered">' + (registered ? "名称未設定" : "未登録") + "</span>";
    if (!registered) html += '<span class="badge new">未登録</span>';
    html += deadlineBadge(item);
    html += "</div>";
    html += '<div class="item-meta">';
    html += '<span><span class="k">ID</span> <span class="mono">' + escapeHtml(id) + "</span></span>";
    html += '<span><span class="k">所在</span> ' + escapeHtml(item.location || "—") + "</span>";
    html += '<span><span class="k">期限</span> ' +
      (item.deadline ? '<span class="mono">' + formatDeadline(item.deadline) + "</span>" : "—") + "</span>";
    if (item.subject) html += '<span><span class="k">教科</span> ' + escapeHtml(item.subject) + "</span>";
    html += "</div>";
    if (item.note) html += '<div class="item-note">' + escapeHtml(item.note) + "</div>";

    html += '<div class="item-actions">';
    html += '<button class="btn" type="button" data-act="edit" data-where="' + where + '">' +
      (editingId === editKey ? "編集を閉じる" : registered ? "編集" : "登録する") + "</button>";
    if (where === "temp") {
      html += '<button class="btn" type="button" data-act="remove-temp">一時リストから外す</button>';
    } else {
      html += '<button class="btn" type="button" data-act="to-temp">一時リストへ</button>';
      html += '<button class="btn danger" type="button" data-act="delete">登録を削除</button>';
    }
    html += "</div>";

    if (editingId === editKey) {
      html += '<form class="edit-form" data-edit-form="' + where + '">';
      html += '<div class="form-grid">';
      html += fieldHtml("名称", "name", item.name, 'placeholder="教材名"');
      html += fieldHtml("教科", "subject", item.subject, 'list="subject-list" placeholder="例：数学"');
      html += fieldHtml("所在", "location", item.location, 'list="location-list" placeholder="例：家・机"');
      html += fieldHtml("期限（yyyymmdd）", "deadline", item.deadline,
        'inputmode="numeric" maxlength="8" placeholder="空欄で期限なし"');
      html += '<label class="wide">注釈<input class="field" name="note" type="text" value="' +
        escapeHtml(item.note) + '" placeholder="自由なメモ" autocomplete="off"></label>';
      html += "</div>";
      html += '<p class="form-error" role="alert"></p>';
      html += '<button class="btn primary" type="submit">' + (registered ? "保存" : "登録") + "</button>";
      html += "</form>";
    }
    html += "</div>";
    return html;
  }

  function fieldHtml(label, name, value, attrs) {
    return "<label>" + label + '<input class="field" name="' + name + '" type="text" value="' +
      escapeHtml(value) + '" ' + attrs + ' autocomplete="off"></label>';
  }

  function renderChoices() {
    function fill(listEl, defaults, remembered) {
      var seen = {};
      var values = [];
      defaults.concat(remembered).forEach(function (v) {
        if (v && !seen[v]) { seen[v] = true; values.push(v); }
      });
      listEl.innerHTML = values.map(function (v) {
        return '<option value="' + escapeHtml(v) + '"></option>';
      }).join("");
    }
    fill($("location-list"), DEFAULT_LOCATIONS, data.locations);
    fill($("subject-list"), DEFAULT_SUBJECTS, data.subjects);
  }

  function render() {
    $("temp-count").textContent = tempIds.length + "件";
    $("temp-empty").hidden = tempIds.length > 0;
    $("temp-list").innerHTML = tempIds.map(function (id) { return itemCardHtml(id, "temp"); }).join("");

    var query = $("search").value.trim().toLowerCase();
    var allIds = Object.keys(data.items).filter(function (id) {
      if (!query) return true;
      var it = data.items[id];
      return [id, it.name, it.subject, it.location, it.note].join(" ").toLowerCase().indexOf(query) !== -1;
    }).sort(function (a, b) {
      var da = data.items[a].deadline, db = data.items[b].deadline;
      if (da && db && da !== db) return da < db ? -1 : 1;
      if (da && !db) return -1;
      if (!da && db) return 1;
      return a < b ? -1 : 1;
    });
    $("all-count").textContent = Object.keys(data.items).length + "件";
    $("all-empty").hidden = allIds.length > 0;
    $("all-empty").textContent = Object.keys(data.items).length === 0
      ? "登録はまだありません。" : "検索に合うものがありません。";
    $("all-list").innerHTML = allIds.map(function (id) { return itemCardHtml(id, "all"); }).join("");
    renderChoices();
  }

  /* ----- 読み取り結果の取り込み ----- */

  function ingestIds(rawIds, sourceLabel) {
    var added = 0, duplicate = 0, invalid = 0;
    rawIds.forEach(function (raw) {
      var r = addToTemp(tempIds, raw);
      if (r === "added") added++;
      else if (r === "duplicate") duplicate++;
      else invalid++;
    });
    if (added > 0) {
      saveTemp();
      render();
      flash();
      if (navigator.vibrate) navigator.vibrate(40);
    }
    var parts = [];
    if (added) parts.push(added + "件を一時リストに追加");
    if (duplicate) parts.push("重複" + duplicate + "件は追加なし");
    if (invalid) parts.push("英数字でないQR" + invalid + "件は除外");
    if (!parts.length) parts.push("QRコードが見つかりませんでした");
    setStatus(sourceLabel + "：" + parts.join("、") + "。");
    return added;
  }

  function flash() {
    var el = $("scan-flash");
    el.hidden = false;
    setTimeout(function () { el.hidden = true; }, 160);
  }

  /* ----- QRデコード ----- */

  var barcodeDetector = null;
  if ("BarcodeDetector" in global) {
    try { barcodeDetector = new global.BarcodeDetector({ formats: ["qr_code"] }); }
    catch (e) { barcodeDetector = null; }
  }

  // canvas から全QRの文字列を取り出す。maxK はタイル分割の細かさ
  // （画像インポートは細かく、カメラは速さ優先で粗く）。
  function decodeCanvas(canvas, maxK) {
    if (barcodeDetector) {
      return barcodeDetector.detect(canvas).then(function (codes) {
        return codes.map(function (c) { return c.rawValue; });
      }).catch(function () { return decodeWithJsQr(canvas, maxK); });
    }
    return Promise.resolve(decodeWithJsQr(canvas, maxK));
  }

  function decodeWithJsQr(canvas, maxK) {
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    var imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return decodeImageData(imageData, global.jsQR, maxK);
  }

  function drawToCanvas(source, srcW, srcH, maxDim) {
    var scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    var canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(srcW * scale));
    canvas.height = Math.max(1, Math.round(srcH * scale));
    canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  /* ----- 画像インポート ----- */

  function decodeImageFile(file) {
    var url = URL.createObjectURL(file);
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var canvas = drawToCanvas(img, img.naturalWidth, img.naturalHeight, 2400);
        URL.revokeObjectURL(url);
        decodeCanvas(canvas, 6).then(resolve, function () { resolve([]); });
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve([]); };
      img.src = url;
    });
  }

  function handleImageFiles(fileList) {
    var files = Array.prototype.filter.call(fileList, function (f) {
      return f.type.indexOf("image/") === 0;
    });
    if (!files.length) {
      setStatus("画像ファイルがありませんでした。");
      return;
    }
    setStatus(files.length + "枚の画像を読み取り中…");
    var all = [];
    var chain = Promise.resolve();
    files.forEach(function (file) {
      chain = chain.then(function () {
        return decodeImageFile(file).then(function (ids) { all = all.concat(ids); });
      });
    });
    chain.then(function () { ingestIds(all, "画像" + files.length + "枚"); });
  }

  $("pick-images").addEventListener("click", function () { $("image-input").click(); });
  $("image-input").addEventListener("change", function (e) {
    handleImageFiles(e.target.files);
    e.target.value = "";
  });

  var dropZone = $("drop-zone");
  dropZone.addEventListener("click", function () { $("image-input").click(); });
  dropZone.addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("image-input").click(); }
  });
  ["dragenter", "dragover"].forEach(function (type) {
    dropZone.addEventListener(type, function (e) {
      e.preventDefault();
      dropZone.classList.add("dragging");
    });
  });
  ["dragleave", "drop"].forEach(function (type) {
    dropZone.addEventListener(type, function (e) {
      e.preventDefault();
      dropZone.classList.remove("dragging");
    });
  });
  dropZone.addEventListener("drop", function (e) {
    handleImageFiles(e.dataTransfer.files);
  });
  document.addEventListener("paste", function (e) {
    var files = e.clipboardData && e.clipboardData.files;
    if (files && files.length) handleImageFiles(files);
  });

  /* ----- カメラ ----- */

  var stream = null;
  var cameraTimer = null;
  var decoding = false;

  function stopCamera() {
    if (cameraTimer) { clearTimeout(cameraTimer); cameraTimer = null; }
    if (stream) {
      stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null;
    }
    var video = $("camera-video");
    video.srcObject = null;
    video.hidden = true;
    $("scan-guide").hidden = true;
    $("camera-placeholder").hidden = false;
    $("toggle-camera").textContent = "カメラを起動";
  }

  function cameraLoop() {
    var video = $("camera-video");
    if (!stream || video.readyState < 2 || decoding) {
      cameraTimer = setTimeout(cameraLoop, 180);
      return;
    }
    decoding = true;
    var canvas = drawToCanvas(video, video.videoWidth, video.videoHeight, 960);
    decodeCanvas(canvas, 1).then(function (ids) {
      decoding = false;
      if (ids.length) ingestIds(ids, "カメラ");
      if (stream) cameraTimer = setTimeout(cameraLoop, 180);
    }, function () {
      decoding = false;
      if (stream) cameraTimer = setTimeout(cameraLoop, 180);
    });
  }

  $("toggle-camera").addEventListener("click", function () {
    if (stream) {
      stopCamera();
      setStatus("カメラを停止しました。");
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus("このブラウザではカメラを使えません。画像から読み取ってください。");
      return;
    }
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false
    }).then(function (s) {
      stream = s;
      var video = $("camera-video");
      video.srcObject = s;
      video.hidden = false;
      $("scan-guide").hidden = false;
      $("camera-placeholder").hidden = true;
      $("toggle-camera").textContent = "カメラを停止";
      return video.play();
    }).then(function () {
      setStatus("カメラで読み取り中。QRコードを枠に入れてください。");
      cameraLoop();
    }).catch(function (err) {
      stopCamera();
      setStatus("カメラを起動できませんでした（" + err.name + "）。許可とHTTPS接続を確認してください。");
    });
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden && stream) stopCamera();
  });

  /* ----- 手入力 ----- */

  $("manual-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var input = $("manual-id");
    ingestIds([input.value], "手入力");
    input.value = "";
    input.focus();
  });

  /* ----- 一覧の操作 ----- */

  document.addEventListener("click", function (e) {
    var btn = e.target.closest ? e.target.closest("[data-act]") : null;
    if (!btn) return;
    var card = btn.closest(".item-card");
    if (!card) return;
    var id = card.getAttribute("data-id");
    var act = btn.getAttribute("data-act");
    if (act === "edit") {
      var key = btn.getAttribute("data-where") + ":" + id;
      editingId = editingId === key ? null : key;
      render();
    } else if (act === "remove-temp") {
      tempIds = tempIds.filter(function (t) { return t !== id; });
      saveTemp();
      render();
      setStatus("ID " + id + " を一時リストから外しました。");
    } else if (act === "to-temp") {
      ingestIds([id], "登録済み一覧");
    } else if (act === "delete") {
      if (global.confirm("ID " + id + " の登録を削除しますか。")) {
        delete data.items[id];
        saveData();
        render();
        setStatus("ID " + id + " の登録を削除しました。");
      }
    }
  });

  document.addEventListener("submit", function (e) {
    var form = e.target.closest ? e.target.closest("[data-edit-form]") : null;
    if (!form) return;
    e.preventDefault();
    var card = form.closest(".item-card");
    var id = card.getAttribute("data-id");
    var fields = {};
    EDITABLE_FIELDS.forEach(function (key) {
      fields[key] = form.elements[key].value.trim();
    });
    try {
      upsertItem(data, id, fields);
    } catch (err) {
      form.querySelector(".form-error").textContent = err.message;
      return;
    }
    saveData();
    editingId = null;
    render();
    setStatus("ID " + id + " を保存しました。");
  });

  $("reset-temp").addEventListener("click", function () {
    if (!tempIds.length) return;
    tempIds = [];
    saveTemp();
    render();
    setStatus("一時リストを空にしました。登録済みの情報は残っています。");
  });

  /* ----- 一括変更 ----- */

  $("bulk-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var errorEl = $("bulk-error");
    errorEl.textContent = "";
    if (!tempIds.length) {
      errorEl.textContent = "一時リストが空です。先に読み取ってください。";
      return;
    }
    var fields = {};
    var map = {
      location: "bulk-location", deadline: "bulk-deadline", name: "bulk-name",
      subject: "bulk-subject", note: "bulk-note"
    };
    Object.keys(map).forEach(function (key) {
      var value = $(map[key]).value.trim();
      if (value !== "") fields[key] = value;
    });
    if ($("bulk-clear-deadline").checked) fields.deadline = "";
    if (!Object.keys(fields).length) {
      errorEl.textContent = "変更する項目を1つ以上入力してください。";
      return;
    }
    try {
      applyBulk(data, tempIds.slice(), fields);
    } catch (err) {
      errorEl.textContent = err.message;
      return;
    }
    saveData();
    var count = tempIds.length;
    Object.keys(map).forEach(function (key) { $(map[key]).value = ""; });
    $("bulk-clear-deadline").checked = false;
    if ($("bulk-reset-after").checked) {
      tempIds = [];
      saveTemp();
    }
    render();
    setStatus(count + "件に一括変更を適用しました。");
  });

  /* ----- 検索・JSON入出力 ----- */

  $("search").addEventListener("input", render);

  $("export-json").addEventListener("click", function () {
    var payload = exportData(data);
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    global.QRCommon.downloadBlob(blob, "qr-manager-reader-" + stamp + ".json");
    setStatus(Object.keys(data.items).length + "件をJSONに書き出しました。");
  });

  $("pick-json").addEventListener("click", function () { $("json-input").click(); });
  $("json-input").addEventListener("change", function (e) {
    var file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    file.text().then(function (text) {
      var result = importData(data, JSON.parse(text));
      saveData();
      render();
      setStatus("JSONを読み込みました：新規" + result.added + "件、上書き" +
        result.updated + "件、除外" + result.skipped + "件。");
    }).catch(function (err) {
      setStatus("JSONを読み込めませんでした：" + err.message);
    });
  });

  render();
})(typeof window !== "undefined" ? window : globalThis);
