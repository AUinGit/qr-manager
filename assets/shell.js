/* shell.js — index／maker／readerを保持したまま切り替える外枠。
 * 各画面は ?embed=1 の文書としてiframeに一度だけ読み込み、以降は
 * 表示の切り替えだけを行う。切り替えで入力・一時リスト・選択などの
 * 状態は消えない。未表示の画面は初回に開くまで読み込まない。 */
(function () {
  "use strict";
  if (!document.documentElement.classList.contains("shell-mode")) return;

  var VIEWS = {
    index: { file: "index.html", title: "QR管理" },
    maker: { file: "maker.html", title: "QRラベル作成 — QR管理" },
    reader: { file: "reader.html", title: "QR読取 — QR管理" }
  };
  var frames = {};
  document.querySelectorAll("#qr-shell iframe[data-view]").forEach(function (frame) {
    frames[frame.dataset.view] = frame;
  });
  var current = document.body.dataset.initial || "index";
  if (!VIEWS[current] || !frames[current]) current = "index";

  function notify(frame, visible) {
    if (!frame || !frame.contentWindow || !frame.dataset.loaded) return;
    frame.contentWindow.postMessage(
      { type: "qr-screen-visibility", visible: visible },
      location.origin === "null" ? "*" : location.origin
    );
  }

  function show(view, push) {
    if (!VIEWS[view] || !frames[view]) return;
    var previous = current;
    current = view;
    Object.keys(frames).forEach(function (name) {
      var frame = frames[name];
      var active = name === view;
      if (active && !frame.getAttribute("src") && frame.dataset.src) {
        frame.setAttribute("src", frame.dataset.src);
      }
      frame.hidden = !active;
      if (name !== previous || !active) notify(frame, active);
    });
    document.title = VIEWS[view].title;
    if (push && previous !== view) {
      history.pushState({ view: view }, "", VIEWS[view].file);
    }
    var activeFrame = frames[view];
    if (push && activeFrame.focus) {
      try { activeFrame.focus({ preventScroll: true }); }
      catch (e) { activeFrame.focus(); }
    }
  }

  Object.keys(frames).forEach(function (name) {
    var frame = frames[name];
    if (frame.getAttribute("src")) frame.dataset.loaded = "1";
    frame.addEventListener("load", function () {
      frame.dataset.loaded = "1";
      notify(frame, name === current);
    });
  });

  window.addEventListener("message", function (event) {
    var known = Object.keys(frames).some(function (name) {
      return frames[name].contentWindow === event.source;
    });
    if (!known) return;
    if (location.origin !== "null" && event.origin !== location.origin) return;
    var data = event.data || {};
    if (data.type === "qr-nav") show(data.view, true);
  });

  window.addEventListener("popstate", function (event) {
    var view = event.state && event.state.view;
    if (!VIEWS[view]) {
      var file = location.pathname.split("/").pop();
      view = file === "maker.html" ? "maker"
        : file === "reader.html" ? "reader" : "index";
    }
    show(view, false);
  });

  history.replaceState({ view: current }, "", VIEWS[current].file);
  show(current, false);
})();
