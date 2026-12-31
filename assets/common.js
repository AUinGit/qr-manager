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

  // 他ページの先読みは、表示とガラスの初期化が済んでから暇なときに。
  // headのprefetchは初期表示の帯域・処理と競合してガラス表示を遅らせる。
  function idlePrefetch() {
    var list = (document.body && document.body.dataset.prefetch) || "";
    if (!list) return;
    var run = function () {
      list.split(" ").forEach(function (href) {
        if (!href) return;
        var link = document.createElement("link");
        link.rel = "prefetch";
        link.href = href;
        document.head.appendChild(link);
      });
    };
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(run, { timeout: 4000 });
    } else {
      setTimeout(run, 1500);
    }
  }
  if (document.readyState === "complete") idlePrefetch();
  else global.addEventListener("load", idlePrefetch);

  global.QRCommon = {
    downloadBlob: downloadBlob,
    clamp: clamp,
    debounce: debounce
  };
})(window);
