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

  // ページ全体で文字選択を開始させない。入力欄の中だけは許可し、
  // 入力・選択・貼り付けを保つ。CSSの全要素指定と二重にかける。
  document.addEventListener("selectstart", function (event) {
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
    debounce: debounce
  };
})(window);
