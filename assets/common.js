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

  // 外枠（shell）の中で表示されている画面では、画面間リンクを
  // ページ遷移にせず外枠へ知らせ、保持したまま切り替えてもらう。
  // 読み取り中の凍結（捕捉段階で止める）より後に届くよう通常段階で受ける。
  if (global.parent && global.parent !== global) {
    document.addEventListener("click", function (event) {
      if (event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var link = event.target && event.target.closest &&
        event.target.closest("a[href]");
      if (!link || (link.target && link.target !== "_self")) return;
      var match = /(?:^|\/)(index|maker|reader)\.html(?:[?#].*)?$/
        .exec(link.getAttribute("href") || "");
      if (!match) return;
      event.preventDefault();
      global.parent.postMessage(
        { type: "qr-nav", view: match[1] },
        location.origin === "null" ? "*" : location.origin
      );
    });
    global.addEventListener("message", function (event) {
      if (event.source !== global.parent) return;
      if (location.origin !== "null" && event.origin !== location.origin) return;
      var data = event.data || {};
      if (data.type !== "qr-screen-visibility") return;
      var visible = !!data.visible;
      document.documentElement.dataset.screenVisible = visible ? "1" : "0";
      document.dispatchEvent(new CustomEvent("qr-screen-visibility", {
        detail: { visible: visible }
      }));
    });
  }

  global.QRCommon = {
    downloadBlob: downloadBlob,
    clamp: clamp,
    debounce: debounce
  };
})(window);
