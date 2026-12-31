/* service-worker.js — HTML・CSS・JS（公式Liquid Glass含む）を
 * 版付きでキャッシュし、再読み込み時はネットワークへ行かず
 * キャッシュから即開くためのもの。
 *
 * 更新の仕組み:
 * - 資産の版（src/build.mjs の VERSION）が変わると、このファイルの
 *   中身とキャッシュ名が変わる。ブラウザは登録時・表示復帰時に
 *   sw.js をHTTPキャッシュを介さず確認する（app.js の
 *   updateViaCache: "none" と registration.update()）。
 * - 新しいService Workerは新しい版の資産を丸ごと先読みしてから
 *   有効化し、古い版のキャッシュを削除する。途中まで新しい、
 *   という混在は起きない。
 * - 有効化後は次回の再読み込みから新しい版が開く。開いている
 *   画面は強制再読み込みしない（カメラ・入力を邪魔しないため）。
 * - localStorage のデータ（一時リスト・登録・maker入力）には
 *   一切触れない。キャッシュは資産だけ。 */
"use strict";

var VERSION = "20261231bb";
var CACHE = "qr-manager-" + VERSION;
var PRECACHE = [
  "./",
  "index.html",
  "maker.html",
  "reader.html",
  "assets/common.css?v=20261231bb",
  "assets/glass.css?v=20261231bb",
  "assets/maker.css?v=20261231bb",
  "assets/reader.css?v=20261231bb",
  "assets/app.css?v=20261231bb",
  "assets/common.js?v=20261231bb",
  "assets/app.js?v=20261231bb",
  "assets/qrcode.js?v=20261231bb",
  "assets/maker.js?v=20261231bb",
  "assets/reader.js?v=20261231bb",
  "assets/app-ui.js?v=20261231bb",
  "assets/jsqr.min.js?v=20261231bb"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(PRECACHE.map(function (url) {
        /* 版付き資産はURL自体が新しいので通常取得でよい。
           HTMLはURLが変わらないため、HTTPキャッシュの古い版を
           新しいキャッシュへ入れないよう再取得する。 */
        return url.indexOf("?v=") >= 0
          ? new Request(url)
          : new Request(url, { cache: "reload" });
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        if (name.indexOf("qr-manager-") === 0 && name !== CACHE) {
          return caches.delete(name);
        }
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function isCacheable(response) {
  return response && response.ok && response.type === "basic";
}

/* 開いたURLの画面のHTMLをキャッシュから返す。
   /qr-manager/ は index.html と同じ文書。 */
function navigationFromCache(request) {
  var url = new URL(request.url);
  var file = url.pathname.split("/").pop();
  if (file !== "maker.html" && file !== "reader.html") file = "index.html";
  return caches.open(CACHE).then(function (cache) {
    return cache.match(file).then(function (hit) {
      return hit || cache.match("./");
    });
  });
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.headers.has("range")) return;

  /* 画面の再読み込み: キャッシュから即開く。
     更新確認はページ側の registration.update() が担う。 */
  if (request.mode === "navigate") {
    event.respondWith(
      navigationFromCache(request).then(function (hit) {
        if (hit) return hit;
        return fetch(request).catch(function () {
          return navigationFromCache(request);
        });
      })
    );
    return;
  }

  var version = url.searchParams.get("v");
  if (version) {
    /* 版付き資産: キャッシュ優先。古い版の画面が遅延読み込み
       （jsQR等）で古いクエリを要求しても、同じ資産の新しい版が
       キャッシュにあればそちらを返す（更新直後・オフラインでも
       壊れない）。 */
    event.respondWith(
      caches.open(CACHE).then(function (cache) {
        return cache.match(request).then(function (hit) {
          if (hit) return hit;
          var current = new URL(request.url);
          current.searchParams.set("v", VERSION);
          return cache.match(current.href).then(function (currentHit) {
            if (currentHit) return currentHit;
            return fetch(request).then(function (response) {
              if (version === VERSION && isCacheable(response)) {
                cache.put(request, response.clone());
              }
              return response;
            });
          });
        });
      })
    );
    return;
  }

  /* その他の同一オリジン資産: キャッシュを返しつつ裏で更新。 */
  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(request).then(function (hit) {
        var network = fetch(request).then(function (response) {
          if (isCacheable(response)) cache.put(request, response.clone());
          return response;
        });
        if (hit) {
          event.waitUntil(network.catch(function () { return null; }));
          return hit;
        }
        return network;
      });
    })
  );
});
