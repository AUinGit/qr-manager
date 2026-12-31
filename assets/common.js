/* common.js — qr-manager 共通ユーティリティ */
(function (global) {
  "use strict";

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var args = arguments, self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, wait);
    };
  }

  /* ---------- ランダムID（4桁・62文字） ----------
   * 文字は 0-9, a-z, A-Z。割り当てはランダムで連番にしない
   * （手入力時に間違えにくくするため）。発行済みの記録は持たず、
   * 発行したらすぐに登録する運用。除外集合（登録済み等）と
   * 同じ発行内での重複を避けて選ぶ。 */
  var ID_CHARS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  var ID_SPACE = 62 * 62 * 62 * 62; // 14,776,336通り

  function encodeRandomId(index) {
    var id = "";
    var n = index;
    for (var i = 0; i < 4; i++) {
      id = ID_CHARS.charAt(n % 62) + id;
      n = Math.floor(n / 62);
    }
    return id;
  }

  // count個のランダムIDを返す。excludeは除外するIDのSet（省略可）。
  // nextUint32は検証用の差し替え口（省略時はcrypto.getRandomValues）。
  // 剰余の偏りを避けるため、範囲外の乱数は捨てて引き直す。
  function randomIds(count, exclude, nextUint32) {
    if (!Number.isInteger(count) || count < 1) {
      throw new Error("発行する個数を1以上の整数で指定してください。");
    }
    var excluded = exclude || new Set();
    if (count > ID_SPACE - excluded.size) {
      throw new Error("空いているIDが足りません。");
    }
    var draw = nextUint32;
    if (!draw) {
      if (typeof crypto === "undefined" || !crypto.getRandomValues) {
        throw new Error("このブラウザでは安全な乱数が使えません。");
      }
      var pool = new Uint32Array(256);
      var poolIndex = pool.length;
      draw = function () {
        if (poolIndex >= pool.length) {
          crypto.getRandomValues(pool);
          poolIndex = 0;
        }
        return pool[poolIndex++];
      };
    }
    var limit = Math.floor(4294967296 / ID_SPACE) * ID_SPACE;
    var picked = new Set();
    var ids = [];
    while (ids.length < count) {
      var value = draw() >>> 0;
      if (value >= limit) continue;
      var id = encodeRandomId(value % ID_SPACE);
      if (excluded.has(id) || picked.has(id)) continue;
      picked.add(id);
      ids.push(id);
    }
    return ids;
  }

  function idsToCsv(ids) {
    return ids.join(",");
  }

  // ページ全体で文字選択を開始させない。入力欄の中だけは許可し、
  // 入力・選択・貼り付けを保つ。CSSの全要素指定と二重にかける。
  if (typeof document !== "undefined") document.addEventListener("selectstart", function (event) {
    var target = event.target;
    if (target && target.closest &&
        target.closest('input, textarea, select, [contenteditable="true"]')) {
      return;
    }
    event.preventDefault();
  }, true);

  global.QRCommon = {
    downloadBlob: downloadBlob,
    clamp: clamp,
    debounce: debounce,
    ID_CHARS: ID_CHARS,
    ID_SPACE: ID_SPACE,
    encodeRandomId: encodeRandomId,
    randomIds: randomIds,
    idsToCsv: idsToCsv
  };
})(typeof window !== "undefined" ? window : globalThis);
