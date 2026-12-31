/* app.js — 選択・作成・読取の3画面を1つの文書で保持して切り替える。
 * 以前は外枠＋iframeで、切り替えのたびに文書とガラスが読み込み
 * 直され、素の平面表示まで出ていた。今は3画面とも同じ文書にあり、
 * 切り替えは表示の切り替えだけ。入力・一時リスト・選択などの
 * 状態はそのまま残る。URLは index.html／maker.html／reader.html
 * のままで、直接開いた画面から始まり、戻る・進むでも切り替わる。 */
(function () {
  "use strict";

  var VIEWS = {
    index: { file: "index.html", title: "QR管理" },
    maker: { file: "maker.html", title: "QRラベル作成 — QR管理" },
    reader: { file: "reader.html", title: "QR読取 — QR管理" }
  };
  var screens = {};
  document.querySelectorAll(".screen[data-screen]").forEach(function (el) {
    screens[el.dataset.screen] = el;
  });

  function viewFromPath() {
    var file = location.pathname.split("/").pop();
    if (file === "maker.html") return "maker";
    if (file === "reader.html") return "reader";
    return "index";
  }

  var current = document.documentElement.dataset.screen;
  if (!VIEWS[current] || !screens[current]) current = viewFromPath();
  var scrollPos = { index: 0, maker: 0, reader: 0 };
  var booted = false;

  function notify(view, visible) {
    document.dispatchEvent(new CustomEvent("qr-screen-visibility", {
      detail: { view: view, visible: visible }
    }));
  }

  function applyVisibility() {
    Object.keys(screens).forEach(function (name) {
      var el = screens[name];
      var active = name === current;
      el.hidden = !active;
      // 隠れた画面は操作もフォーカスも受けない
      if ("inert" in el) el.inert = !active;
    });
    document.documentElement.dataset.screen = current;
    document.title = VIEWS[current].title;
  }

  function show(view, push) {
    if (!VIEWS[view] || !screens[view] || view === current) {
      if (view === current && push) {
        // 同じ画面へのリンクは先頭へ戻すだけ
        window.scrollTo(0, 0);
      }
      return;
    }
    var previous = current;
    scrollPos[previous] = window.scrollY;
    current = view;
    // 隠れる画面へ先に知らせる（カメラ停止・長押し終了）
    notify(previous, false);
    applyVisibility();
    window.scrollTo(0, scrollPos[view] || 0);
    notify(view, true);
    if (push) history.pushState({ view: view }, "", VIEWS[view].file);
  }

  // 画面間リンクはページ遷移にせず、保持したまま切り替える。
  // カメラ読み取り中の凍結（reader.jsが捕捉段階で止める）より
  // 後に届くよう通常段階で受ける。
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
    show(match[1], true);
  });

  window.addEventListener("popstate", function (event) {
    var view = event.state && event.state.view;
    if (!VIEWS[view]) view = viewFromPath();
    show(view, false);
  });

  // 起動中は全画面を隠して背景だけを見せる（app.css）。ガラスの
  // 描画が済んだらapp-uiがready()を呼び、最初の画面を表示する。
  // app-uiが読めなかった場合も、素の表示で使えるよう上限で開く。
  function ready() {
    if (booted) return;
    booted = true;
    applyVisibility();
    document.documentElement.classList.remove("app-booting");
    notify(current, true);
  }
  setTimeout(ready, 4000);

  history.replaceState({ view: current }, "", VIEWS[current].file);
  document.documentElement.dataset.screen = current;
  document.title = VIEWS[current].title;

  window.QRRouter = { ready: ready, show: show };

  /* 資産（HTML・CSS・JS、公式Liquid Glass含む）をキャッシュし、
   * 再読み込み時はネットワークへ行かず即開く。
   * 登録は表示を邪魔しないよう読み込み完了後の空き時間に行う。
   * sw.js 自体はHTTPキャッシュを介さず確認し、表示復帰時にも
   * 更新を確認するため、古い版に固定されない。新しい版は
   * 次回の再読み込みから開く（開いている画面は強制再読み込み
   * しない）。localStorage のデータには触れない。 */
  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    if (location.protocol !== "https:" && location.protocol !== "http:") return;
    navigator.serviceWorker.register("sw.js", {
      scope: "./",
      updateViaCache: "none"
    }).then(function (registration) {
      var lastCheck = Date.now();
      registration.update().catch(function () { return null; });
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState !== "visible") return;
        if (Date.now() - lastCheck < 60000) return;
        lastCheck = Date.now();
        registration.update().catch(function () { return null; });
      });
    }).catch(function () { return null; });
  }
  if (document.readyState === "complete") {
    if ("requestIdleCallback" in window) {
      requestIdleCallback(registerServiceWorker, { timeout: 3000 });
    } else {
      setTimeout(registerServiceWorker, 0);
    }
  } else {
    window.addEventListener("load", function () {
      if ("requestIdleCallback" in window) {
        requestIdleCallback(registerServiceWorker, { timeout: 3000 });
      } else {
        setTimeout(registerServiceWorker, 0);
      }
    });
  }
})();
