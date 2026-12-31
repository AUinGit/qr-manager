/* reader.js — 読み取り画面（reader.html）
 * 画像（複数・ドラッグ＆ドロップ）とカメラからQRコードを読み取り、
 * IDを一時リストにためて、所在・期限・名称・教科・注釈を
 * 1つずつ／一括で登録・変更する。
 * QRデコードは同梱の jsQR（assets/jsqr.min.js、Apache License 2.0）。
 * BarcodeDetector が使える環境ではそちらも使うが、画像では1回の
 * detect で返る件数が限られるため、読めた分をマスクして jsQR の
 * 候補塊走査を繰り返し、残りも読む。カメラでは読み取れたQRの位置に枠とIDを
 * リアルタイム表示し、新しく記録したものと記録済みを色で分ける。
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


  /* ---------- Craft連携（純粋ロジック＋API呼び出し） ----------
   * CraftのAPI接続（Connectionsタブで作成）のURL
   * https://connect.craft.do/links/<LINK_ID>/api/v1 へ、
   * Authorization: Bearer <APIキー> で呼ぶ。
   * 対象ドキュメント「qr-manager データ」のJSONコードブロックを
   * 正本とし、読み込みは既存JSONインポートと同じ合算・上書き、
   * 書き込みはコードブロックだけの更新（他のブロックは消さない）。 */

  var CRAFT_DOC_TITLE = "qr-manager データ";

  function normalizeCraftApiUrl(raw) {
    var value = typeof raw === "string" ? raw.trim() : "";
    if (!value) throw new Error("API URLを入力してください。");
    var url;
    try { url = new URL(value); } catch (e) {
      throw new Error("API URLの形式が違います: " + value);
    }
    var isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(isLocal && url.protocol === "http:")) {
      throw new Error("API URLは https:// で始まるものを入力してください。");
    }
    var path = url.pathname.replace(/\/+$/, "");
    // 末尾にエンドポイントまで貼られた場合は土台へ戻す
    path = path.replace(/\/(documents|blocks|connection)$/, "");
    return url.origin + path;
  }

  function craftDocumentsFromPayload(payload) {
    var list = null;
    if (Array.isArray(payload)) list = payload;
    else if (payload && Array.isArray(payload.documents)) list = payload.documents;
    else if (payload && Array.isArray(payload.data)) list = payload.data;
    else if (payload && Array.isArray(payload.items)) list = payload.items;
    if (!list) return [];
    return list.map(function (doc) {
      if (!doc || typeof doc !== "object") return null;
      var id = doc.id || doc.documentId || doc.rootBlockId || "";
      var title = doc.title || doc.name || "";
      return id ? { id: String(id), title: String(title || id) } : null;
    }).filter(Boolean);
  }

  // 対象ドキュメントの決定: 明示選択 → 題名一致 → 1件だけならそれ。
  // 決められなければ null（画面で選んでもらう）。
  function chooseCraftDocument(documents, selectedId) {
    if (selectedId) {
      var picked = documents.filter(function (d) { return d.id === selectedId; })[0];
      if (picked) return picked;
    }
    var titled = documents.filter(function (d) { return d.title === CRAFT_DOC_TITLE; })[0];
    if (titled) return titled;
    if (documents.length === 1) return documents[0];
    return null;
  }

  function flattenCraftBlocks(payload) {
    var out = [];
    var seen = new Set();
    function walk(node) {
      if (!node || typeof node !== "object" || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node)) { node.forEach(walk); return; }
      if (node.id || node.type || node.markdown || node.rawCode) out.push(node);
      ["content", "children", "blocks", "data"].forEach(function (key) {
        if (node[key] && typeof node[key] === "object") walk(node[key]);
      });
    }
    walk(payload);
    return out;
  }

  function craftBlockText(block) {
    if (!block) return "";
    if (typeof block.rawCode === "string") return block.rawCode;
    if (typeof block.markdown === "string") return block.markdown;
    if (typeof block.text === "string") return block.text;
    if (typeof block.content === "string") return block.content;
    return "";
  }

  function extractJsonText(text) {
    if (typeof text !== "string") return null;
    var fenced = text.match(/```(?:json)?\s*\n?([\s\S]*?)```/i);
    if (fenced) return fenced[1].trim();
    var trimmed = text.trim();
    return trimmed.charAt(0) === "{" ? trimmed : null;
  }

  // {"items": {...}} 形式（初期状態）も取り込めるよう配列へそろえる
  function normalizeCraftParsed(parsed) {
    if (!parsed || typeof parsed !== "object") return null;
    if (Array.isArray(parsed.items)) return parsed;
    if (parsed.items && typeof parsed.items === "object") {
      var items = Object.keys(parsed.items).map(function (id) {
        var item = parsed.items[id] || {};
        if (!item.id) item = Object.assign({}, item, { id: id });
        return item;
      });
      return Object.assign({}, parsed, { items: items });
    }
    return null;
  }

  function craftCodeBlockCandidates(payload) {
    return flattenCraftBlocks(payload).filter(function (block) {
      var type = String(block.type || "").toLowerCase();
      var language = String(block.language || "").toLowerCase();
      return type.indexOf("code") !== -1 || language === "json" ||
        extractJsonText(craftBlockText(block)) !== null;
    });
  }

  function parseCraftDataPayload(payload) {
    var candidates = craftCodeBlockCandidates(payload);
    for (var i = 0; i < candidates.length; i++) {
      var jsonText = extractJsonText(craftBlockText(candidates[i]));
      if (!jsonText) continue;
      var parsed;
      try { parsed = JSON.parse(jsonText); } catch (e) { continue; }
      var normalized = normalizeCraftParsed(parsed);
      if (normalized) return normalized;
    }
    throw new Error("対象ドキュメントにJSONコードブロックが見つかりませんでした。");
  }

  function findCraftCodeBlock(payload) {
    var candidates = craftCodeBlockCandidates(payload);
    for (var i = 0; i < candidates.length; i++) {
      var jsonText = extractJsonText(craftBlockText(candidates[i]));
      if (!jsonText) continue;
      try {
        if (normalizeCraftParsed(JSON.parse(jsonText))) return candidates[i];
      } catch (e) { /* 次の候補へ */ }
    }
    return candidates.filter(function (b) { return b.id; })[0] || null;
  }

  function craftCodeMarkdown(jsonText) {
    return "```json\n" + jsonText + "\n```";
  }

  function createCraftClient(options) {
    var base = normalizeCraftApiUrl(options && options.apiUrl);
    var apiKey = options && options.apiKey ? String(options.apiKey).trim() : "";
    var fetchFn = (options && options.fetchFn) ||
      (typeof fetch === "function" ? fetch : null);
    if (!fetchFn) throw new Error("このブラウザでは fetch が使えません。");

    function request(path, init) {
      var headers = { "Accept": "application/json" };
      if (apiKey) headers["Authorization"] = "Bearer " + apiKey;
      if (init && init.body) headers["Content-Type"] = "application/json";
      return Promise.resolve()
        .then(function () {
          return fetchFn(base + path, Object.assign({}, init, { headers: headers }));
        })
        .catch(function (err) {
          throw new Error("Craftへ接続できませんでした（" +
            (err && err.name ? err.name + ": " : "") +
            (err && err.message ? err.message : err) +
            "）。ブラウザから直接呼べない（CORS等）可能性があります。");
        })
        .then(function (res) {
          return Promise.resolve(res.text()).then(function (text) {
            if (!res.ok) {
              throw new Error("Craft APIエラー " + res.status +
                (text ? ": " + text.slice(0, 300) : ""));
            }
            if (!text) return null;
            try { return JSON.parse(text); } catch (e) { return text; }
          });
        });
    }

    function listDocuments() {
      return request("/documents").then(craftDocumentsFromPayload);
    }

    function resolveDocument(selectedId) {
      return listDocuments().then(function (documents) {
        var doc = chooseCraftDocument(documents, selectedId);
        return { documents: documents, document: doc };
      });
    }

    function requireDocument(selectedId) {
      return resolveDocument(selectedId).then(function (resolved) {
        if (!resolved.document) {
          throw new Error(resolved.documents.length
            ? "対象ドキュメントが決められませんでした。「" + CRAFT_DOC_TITLE +
              "」が見つからないため、一覧から選んでください。"
            : "API接続の対象ドキュメントがありません。Craft側の接続設定を確認してください。");
        }
        return resolved;
      });
    }

    function getBlocks(documentId) {
      return request("/blocks?id=" + encodeURIComponent(documentId));
    }

    return {
      base: base,
      listDocuments: listDocuments,
      resolveDocument: resolveDocument,
      // 接続確認: 一覧取得と対象決定まで
      test: function (selectedId) { return resolveDocument(selectedId); },
      load: function (selectedId) {
        return requireDocument(selectedId).then(function (resolved) {
          return getBlocks(resolved.document.id).then(function (payload) {
            return {
              documents: resolved.documents,
              document: resolved.document,
              parsed: parseCraftDataPayload(payload)
            };
          });
        });
      },
      save: function (selectedId, payloadObject) {
        var jsonText = JSON.stringify(payloadObject, null, 2);
        return requireDocument(selectedId).then(function (resolved) {
          return getBlocks(resolved.document.id).then(function (payload) {
            var existing = findCraftCodeBlock(payload);
            var done = function (updated) {
              return {
                documents: resolved.documents,
                document: resolved.document,
                updated: updated
              };
            };
            if (existing && existing.id) {
              return request("/blocks", {
                method: "PUT",
                body: JSON.stringify({
                  blocks: [{
                    id: existing.id,
                    type: "code",
                    language: "json",
                    rawCode: jsonText,
                    markdown: craftCodeMarkdown(jsonText)
                  }]
                })
              }).then(function () { return done(true); });
            }
            return request("/blocks", {
              method: "POST",
              body: JSON.stringify({
                markdown: craftCodeMarkdown(jsonText),
                position: { position: "end", pageId: resolved.document.id }
              })
            }).then(function () { return done(false); });
          });
        });
      }
    };
  }


  // ImageData から全QRを位置付きで取り出す。
  // jsQR は1枚に複数QRが写ると1個も読めないことがあるため、
  // 全体に加えて重なり付きの正方形タイル（辺 = 短辺/k、半分ずつずらす）を
  // k=1..maxK で走査する。タイル内で読めた位置はタイルの左上を足して
  // 全体座標へ戻す。同じQRを複数のタイルで読んだ分は、文字列が同じで
  // 中心が近いものを同一とみなして1件にまとめる（同じIDが離れた場所に
  // 複数写っていれば、それぞれ別の枠として残る）。
  // 戻り値: [{data, corners: [{x,y}×4]}]（corners は左上→右上→右下→左下）
  // scanMode: "wholeOnly" なら全体走査だけ（カメラの高速フレーム用。
  // 1個だけ写っている通常の読み取りはこれで足り、タイル走査を省ける）。
  function decodeImageDataLocated(imageData, jsQRfn, maxK, minK, inversionAttempts, scanMode, options) {
    if (typeof jsQRfn !== "function") return [];
    var found = [];
    function tryRegion(x, y, w, h) {
      var sub = extractRegion(imageData, x, y, w, h);
      var code = jsQRfn(sub.data, sub.width, sub.height, {
        inversionAttempts: inversionAttempts || "attemptBoth"
      });
      if (!code || !code.location) return;
      var loc = code.location;
      var corners = [
        loc.topLeftCorner, loc.topRightCorner,
        loc.bottomRightCorner, loc.bottomLeftCorner
      ].map(function (p) { return { x: p.x + x, y: p.y + y }; });
      var center = cornersCenter(corners);
      var size = cornersSize(corners);
      var duplicate = found.some(function (f) {
        if (f.data !== code.data) return false;
        var c = cornersCenter(f.corners);
        var threshold = Math.max(30, size * 0.5);
        return Math.abs(c.x - center.x) < threshold &&
               Math.abs(c.y - center.y) < threshold;
      });
      if (!duplicate) found.push({ data: code.data, corners: corners });
    }
    if (!options || !options.skipWhole) {
      tryRegion(0, 0, imageData.width, imageData.height);
    }
    if (scanMode === "wholeOnly") return found;
    var minDim = Math.min(imageData.width, imageData.height);
    var limit = maxK == null ? 6 : maxK;
    var startK = minK == null ? 1 : minK;
    for (var k = startK; k <= limit; k++) {
      var tile = Math.round(minDim / k);
      if (tile < 120) break;
      var step = Math.max(60, Math.round(tile / 2));
      var tiles = [];
      for (var y = 0; y < imageData.height; y += step) {
        for (var x = 0; x < imageData.width; x += step) {
          var w = Math.min(tile, imageData.width - x);
          var h = Math.min(tile, imageData.height - y);
          if (w >= 100 && h >= 100) tiles.push({ x: x, y: y, w: w, h: h });
          if (x + w >= imageData.width) break;
        }
        if (y + tile >= imageData.height) break;
      }
      if (options && options.focusRegions && options.focusRegions.length) {
        // 既知QRでほぼ埋まっているタイルは後回し／省略し、
        // 未登録が残っていそうなタイルから走査する。
        tiles.forEach(function (t) {
          t.knownCoverage = regionCoverage(t, options.focusRegions);
        });
        tiles = tiles.filter(function (t) { return t.knownCoverage < 0.85; });
        tiles.sort(function (a, b) { return a.knownCoverage - b.knownCoverage; });
        if (options.maxTiles) tiles = tiles.slice(0, options.maxTiles);
      }
      tiles.forEach(function (t) { tryRegion(t.x, t.y, t.w, t.h); });
    }
    return found;
  }

  function cornersCenter(corners) {
    var x = 0, y = 0;
    corners.forEach(function (p) { x += p.x; y += p.y; });
    return { x: x / corners.length, y: y / corners.length };
  }

  // 四隅を囲む矩形の大きい方の辺
  function cornersSize(corners) {
    var xs = corners.map(function (p) { return p.x; });
    var ys = corners.map(function (p) { return p.y; });
    return Math.max(
      Math.max.apply(null, xs) - Math.min.apply(null, xs),
      Math.max.apply(null, ys) - Math.min.apply(null, ys)
    );
  }

  function cornersBBox(corners) {
    var xs = corners.map(function (p) { return p.x; });
    var ys = corners.map(function (p) { return p.y; });
    return {
      x: Math.min.apply(null, xs), y: Math.min.apply(null, ys),
      w: Math.max.apply(null, xs) - Math.min.apply(null, xs),
      h: Math.max.apply(null, ys) - Math.min.apply(null, ys)
    };
  }

  // 四隅を中心から少し広げる（既知QRをマスクするとき、縁の
  // ファインダパターンが残らないようにする。広げすぎると隣の
  // 未登録QRまで覆うので、大きさの8%程度に留める）。
  function expandCorners(corners, ratio) {
    var center = cornersCenter(corners);
    var r = ratio == null ? 0.08 : ratio;
    return corners.map(function (p) {
      return {
        x: center.x + (p.x - center.x) * (1 + r * 2),
        y: center.y + (p.y - center.y) * (1 + r * 2)
      };
    });
  }

  function pointInPolygon(x, y, polygon) {
    var inside = false;
    for (var i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      var xi = polygon[i].x, yi = polygon[i].y;
      var xj = polygon[j].x, yj = polygon[j].y;
      if ((yi > y) !== (yj > y) &&
          x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  // 既知（記録済み／対象外と分かった）QRの領域を白で塗った複製を返す。
  // regions は [{corners}]。元の imageData は変更しない。
  function maskKnownRegions(imageData, regions) {
    var data = new Uint8ClampedArray(imageData.data);
    (regions || []).forEach(function (region) {
      if (!region || !region.corners || region.corners.length < 3) return;
      var polygon = expandCorners(region.corners);
      var box = cornersBBox(polygon);
      var x0 = Math.max(0, Math.floor(box.x));
      var x1 = Math.min(imageData.width - 1, Math.ceil(box.x + box.w));
      var y0 = Math.max(0, Math.floor(box.y));
      var y1 = Math.min(imageData.height - 1, Math.ceil(box.y + box.h));
      for (var y = y0; y <= y1; y++) {
        for (var x = x0; x <= x1; x++) {
          if (!pointInPolygon(x + 0.5, y + 0.5, polygon)) continue;
          var i = (y * imageData.width + x) * 4;
          data[i] = data[i + 1] = data[i + 2] = 255;
          data[i + 3] = 255;
        }
      }
    });
    return { data: data, width: imageData.width, height: imageData.height };
  }

  // 矩形 tile のうち既知領域の外接矩形に覆われている割合（0〜1）。
  function regionCoverage(tile, regions) {
    var covered = 0;
    (regions || []).forEach(function (region) {
      if (!region || !region.corners) return;
      var box = cornersBBox(expandCorners(region.corners));
      var ix = Math.max(0, Math.min(tile.x + tile.w, box.x + box.w) -
        Math.max(tile.x, box.x));
      var iy = Math.max(0, Math.min(tile.y + tile.h, box.y + box.h) -
        Math.max(tile.y, box.y));
      covered += ix * iy;
    });
    return Math.min(1, covered / Math.max(1, tile.w * tile.h));
  }

  function medianOf(values) {
    if (!values.length) return 0;
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    return sorted[Math.floor(sorted.length / 2)];
  }

  // 既知領域をマスクした画像から、残っている黒い塊（＝未登録QRの
  // 候補）を探す。8px格子で暗いセルを数え、隣り合うセルを塊にする。
  // 既知QRの大きさの中央値が分かれば、それとかけ離れた塊
  // （文字や影など）は候補から外し、近いものから順に返す。
  function findCandidateClusters(imageData, knownRegions) {
    var masked = maskKnownRegions(imageData, knownRegions);
    var cell = 8;
    var gw = Math.ceil(masked.width / cell);
    var gh = Math.ceil(masked.height / cell);
    var dark = new Uint8Array(gw * gh);
    for (var gy = 0; gy < gh; gy++) {
      for (var gx = 0; gx < gw; gx++) {
        var n = 0, tot = 0;
        for (var y = gy * cell; y < Math.min(masked.height, (gy + 1) * cell); y += 2) {
          for (var x = gx * cell; x < Math.min(masked.width, (gx + 1) * cell); x += 2) {
            tot++;
            if (masked.data[(y * masked.width + x) * 4] < 128) n++;
          }
        }
        if (tot && n / tot > 0.08) dark[gy * gw + gx] = 1;
      }
    }
    var seen = new Uint8Array(gw * gh);
    var clusters = [];
    for (var i = 0; i < dark.length; i++) {
      if (!dark[i] || seen[i]) continue;
      var queue = [i];
      seen[i] = 1;
      var minX = Infinity, minY = Infinity, maxX = -1, maxY = -1, cells = 0;
      while (queue.length) {
        var cur = queue.pop();
        var cx = cur % gw, cy = Math.floor(cur / gw);
        cells++;
        minX = Math.min(minX, cx); maxX = Math.max(maxX, cx);
        minY = Math.min(minY, cy); maxY = Math.max(maxY, cy);
        for (var yy = cy - 1; yy <= cy + 1; yy++) {
          for (var xx = cx - 1; xx <= cx + 1; xx++) {
            if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
            var j = yy * gw + xx;
            if (dark[j] && !seen[j]) { seen[j] = 1; queue.push(j); }
          }
        }
      }
      clusters.push({
        x: minX * cell, y: minY * cell,
        w: (maxX - minX + 1) * cell, h: (maxY - minY + 1) * cell,
        cells: cells
      });
    }
    var knownSize = medianOf((knownRegions || [])
      .filter(function (r) { return r && r.corners; })
      .map(function (r) { return cornersSize(r.corners); }));
    clusters = clusters.filter(function (c) {
      if (c.w < 24 || c.h < 24) return false;
      var aspect = c.w / c.h;
      if (aspect < 0.45 || aspect > 2.2) return false;
      if (knownSize > 0) {
        var size = Math.max(c.w, c.h);
        if (size < knownSize * 0.45 || size > knownSize * 1.9) return false;
      }
      return true;
    });
    clusters.sort(function (a, b) {
      if (!knownSize) return b.cells - a.cells;
      var da = Math.abs(Math.log(Math.max(a.w, a.h) / knownSize));
      var db = Math.abs(Math.log(Math.max(b.w, b.h) / knownSize));
      return da - db;
    });
    return { masked: masked, clusters: clusters.slice(0, 24), knownSize: knownSize };
  }

  function extractScaledRegion(imageData, x, y, w, h, scale) {
    var ow = Math.max(1, Math.round(w * scale));
    var oh = Math.max(1, Math.round(h * scale));
    var data = new Uint8ClampedArray(ow * oh * 4);
    for (var oy = 0; oy < oh; oy++) {
      for (var ox = 0; ox < ow; ox++) {
        var sx = Math.min(imageData.width - 1,
          Math.max(0, x + Math.floor(ox / scale)));
        var sy = Math.min(imageData.height - 1,
          Math.max(0, y + Math.floor(oy / scale)));
        var si = (sy * imageData.width + sx) * 4;
        var di = (oy * ow + ox) * 4;
        data[di] = imageData.data[si];
        data[di + 1] = imageData.data[si + 1];
        data[di + 2] = imageData.data[si + 2];
        data[di + 3] = 255;
      }
    }
    return { data: data, width: ow, height: oh };
  }

  // 候補の塊だけを切り取って（必要なら拡大して）1個ずつ読む。
  // 既知QRを何度も検出する労力を使わず、未登録だけに集中できる。
  function decodeCandidateClusters(imageData, jsQRfn, knownRegions) {
    if (typeof jsQRfn !== "function") return [];
    var found = findCandidateClusters(imageData, knownRegions);
    var hits = [];
    found.clusters.forEach(function (c) {
      // QR内の白い帯で塊が割れていると、塊ぴったりの切り取りでは
      // 全体が入らない。読めなければ余白を広げて読み直す。
      var code = null, x = 0, y = 0, scale = 1;
      [0.28, 0.75].forEach(function (ratio) {
        if (code) return;
        var pad = Math.round(Math.max(c.w, c.h) * ratio);
        x = c.x - pad; y = c.y - pad;
        var w = c.w + pad * 2, h = c.h + pad * 2;
        scale = Math.max(1, Math.min(3, 192 / Math.max(w, h)));
        var sub = extractScaledRegion(found.masked, x, y, w, h, scale);
        var foundCode = jsQRfn(sub.data, sub.width, sub.height, {
          inversionAttempts: "dontInvert"
        });
        if (foundCode && foundCode.location) code = foundCode;
      });
      if (!code) return;
      var loc = code.location;
      var corners = [
        loc.topLeftCorner, loc.topRightCorner,
        loc.bottomRightCorner, loc.bottomLeftCorner
      ].map(function (p) {
        return { x: x + p.x / scale, y: y + p.y / scale };
      });
      var center = cornersCenter(corners);
      var duplicate = hits.some(function (hit) {
        if (hit.data !== code.data) return false;
        var cc = cornersCenter(hit.corners);
        return Math.abs(cc.x - center.x) < 30 && Math.abs(cc.y - center.y) < 30;
      });
      if (!duplicate) hits.push({ data: code.data, corners: corners });
    });
    return hits;
  }

  // 画像インポート用に、候補の塊を繰り返し読んで全QRを取り出す。
  // BarcodeDetector は1回の detect で返す件数が限られることがあり
  // （70面シート画像でちょうど10件だけ返り、再試行しても同じ10件
  // だった）、全体を1回検出するだけでは残りが読めない。読めた分を
  // マスクして残りの黒い塊だけを読み直すことを、新しく読めなくなる
  // まで繰り返す。knownRegions には BarcodeDetector 等で先に読めた
  // 分の位置を渡せる（その分は読み直さない）。
  // 戻り値: [{data, corners}]（knownRegions の分は含まない）
  function decodeImageDataCandidates(imageData, jsQRfn, knownRegions) {
    if (typeof jsQRfn !== "function") return [];
    var known = (knownRegions || []).filter(function (r) {
      return r && r.corners && r.corners.length >= 3;
    }).slice();
    var found = [];
    // 1回で候補は最大24件まで読むため、70件なら3回で足りる。
    // 塊が文字等と混ざる画像でも際限なく回らないよう上限を付ける。
    for (var iter = 0; iter < 12; iter++) {
      var hits = decodeCandidateClusters(imageData, jsQRfn, known);
      var progress = 0;
      hits.forEach(function (hit) {
        var center = cornersCenter(hit.corners);
        var already = known.some(function (r) {
          var c = cornersCenter(r.corners);
          return Math.abs(c.x - center.x) < 30 &&
                 Math.abs(c.y - center.y) < 30;
        });
        if (already) return;
        known.push(hit);
        found.push(hit);
        progress++;
      });
      if (!progress) break;
    }
    return found;
  }

  // ImageData から全QRの文字列を取り出す（同じIDは1件にまとまる）。
  function decodeImageData(imageData, jsQRfn, maxK) {
    var seen = {};
    var found = [];
    decodeImageDataLocated(imageData, jsQRfn, maxK).forEach(function (hit) {
      if (!seen[hit.data]) {
        seen[hit.data] = true;
        found.push(hit.data);
      }
    });
    return found;
  }

  // カメラ用デコード。tileK が 0 なら全体走査だけ（高速フレーム）、
  // 2〜4 なら全体＋その分割のタイル走査。タイルはQRがちょうど収まる
  // 大きさでないと読めないため、呼び出し側がフレームごとに分割数を
  // 回すことで、単体QRは毎フレーム速く、複数QRも大きさに応じて
  // 拾える。ラベルは白地に黒なので反転試行は省く。
  // knownRegions と mode を渡すと未登録への集中走査になる。
  // mode "candidate": 既知をマスクし、残った黒い塊だけを読む。
  // mode "masked": 既知をマスクして通常走査（タイルは既知の少ない順）。
  // mode 省略／"normal": 従来どおり全体＋タイル。
  function decodeCameraImageData(imageData, jsQRfn, tileK, knownRegions, mode) {
    if (mode === "candidate" && knownRegions && knownRegions.length) {
      return decodeCandidateClusters(imageData, jsQRfn, knownRegions);
    }
    if (mode === "masked" && knownRegions && knownRegions.length) {
      var masked = maskKnownRegions(imageData, knownRegions);
      if (!tileK) {
        return decodeImageDataLocated(masked, jsQRfn, 2, 2, "dontInvert",
          "wholeOnly");
      }
      return decodeImageDataLocated(masked, jsQRfn, tileK, tileK,
        "dontInvert", null,
        { skipWhole: true, focusRegions: knownRegions, maxTiles: 28 });
    }
    if (!tileK) {
      return decodeImageDataLocated(imageData, jsQRfn, 2, 2, "dontInvert",
        "wholeOnly");
    }
    return decodeImageDataLocated(imageData, jsQRfn, tileK, tileK, "dontInvert");
  }

  // object-fit: cover で srcW×srcH の映像を dstW×dstH の枠に表示するときの
  // 換算。映像は枠を覆うまで拡大され、はみ出した分は中央基準で切り取られる。
  // 戻り値 {scale, offsetX, offsetY} で、表示座標 = 映像座標 × scale + offset。
  function coverTransform(srcW, srcH, dstW, dstH) {
    var scale = Math.max(dstW / srcW, dstH / srcH);
    return {
      scale: scale,
      offsetX: (dstW - srcW * scale) / 2,
      offsetY: (dstH - srcH * scale) / 2
    };
  }

  function mapPointCover(point, srcW, srcH, dstW, dstH) {
    var t = coverTransform(srcW, srcH, dstW, dstH);
    return { x: point.x * t.scale + t.offsetX, y: point.y * t.scale + t.offsetY };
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
    CRAFT_DOC_TITLE: CRAFT_DOC_TITLE,
    normalizeCraftApiUrl: normalizeCraftApiUrl,
    craftDocumentsFromPayload: craftDocumentsFromPayload,
    chooseCraftDocument: chooseCraftDocument,
    parseCraftDataPayload: parseCraftDataPayload,
    findCraftCodeBlock: findCraftCodeBlock,
    createCraftClient: createCraftClient,
    decodeImageData: decodeImageData,
    decodeImageDataCandidates: decodeImageDataCandidates,
    decodeImageDataLocated: decodeImageDataLocated,
    decodeCameraImageData: decodeCameraImageData,
    maskKnownRegions: maskKnownRegions,
    expandCorners: expandCorners,
    regionCoverage: regionCoverage,
    findCandidateClusters: findCandidateClusters,
    decodeCandidateClusters: decodeCandidateClusters,
    coverTransform: coverTransform,
    mapPointCover: mapPointCover,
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

  var dataVersion = 0; // 一覧描画キャッシュの鍵
  function saveData() {
    dataVersion++;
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

  /* カメラ読み取り中の凍結。
   * 読み取り中は「カメラを停止」以外を動かせなくし、カメラ映像と
   * 枠表示以外の描画（一覧の再描画、状態表示）を止める。件数だけは
   * カメラ表示の中の数字書き換えで更新し続ける。
   * 記録自体は内部で続け、停止したときにまとめて反映する。
   * 一覧の再描画はカード生成に加えてガラス部品の置換（Reactルートと
   * canvasの生成）まで連鎖するため、読み取りのたびに走ると重い。 */
  var scanningFrozen = false;
  var pendingRender = false;
  var pendingStatus = null;
  var cameraSessionAdded = 0;
  var cameraSessionInvalid = 0;
  var frozenInertEls = [];

  function setStatus(message) {
    if (scanningFrozen) { pendingStatus = message; return; }
    if (statusEl.textContent !== message) statusEl.textContent = message;
  }

  // カメラ表示の中の件数。凍結の例外として、数字のテキスト書き換え
  // だけで更新する（一覧やガラス部品の再描画は伴わない）。
  var cameraCountEl = $("camera-count");
  function updateCameraCount() {
    if (!cameraCountEl) return;
    var text = "一時リスト " + tempIds.length + "件（今回 +" +
      cameraSessionAdded + "）";
    if (cameraCountEl.textContent !== text) cameraCountEl.textContent = text;
  }

  function enterScanningFreeze() {
    scanningFrozen = true;
    pendingRender = false;
    pendingStatus = null;
    cameraSessionAdded = 0;
    cameraSessionInvalid = 0;
    updateCameraCount();
    if (cameraCountEl) cameraCountEl.hidden = false;
    document.documentElement.classList.add("camera-scanning");
    document.body.classList.add("camera-scanning");
    // 停止ボタン以外を操作不能にする（見た目は変えない）。
    frozenInertEls = [];
    var targets = [$("reader-header-root"), $("drop-zone"),
      $("manual-root"), $("manual-form")];
    // ガラス表示時はsectionがGlassCardの中へ移っているため子孫で探す
    var panels = document.querySelectorAll(".reader-main section.panel");
    for (var i = 1; i < panels.length; i++) targets.push(panels[i]);
    targets.forEach(function (el) {
      if (el && "inert" in el) { el.inert = true; frozenInertEls.push(el); }
    });
    var active = document.activeElement;
    if (active && active !== document.body &&
        !isCameraStopTarget(active) && active.blur) active.blur();
  }

  function exitScanningFreeze() {
    if (!scanningFrozen) return;
    scanningFrozen = false;
    if (cameraCountEl) cameraCountEl.hidden = true;
    document.documentElement.classList.remove("camera-scanning");
    document.body.classList.remove("camera-scanning");
    frozenInertEls.forEach(function (el) { el.inert = false; });
    frozenInertEls = [];
    if (pendingRender) { pendingRender = false; render(); }
    if (pendingStatus != null) {
      statusEl.textContent = pendingStatus;
      pendingStatus = null;
    }
  }

  function isCameraStopTarget(el) {
    return !!(el && el.closest &&
      el.closest("#toggle-camera, .camera-stop-btn"));
  }

  // 初期化の一部が失敗しても全体が止まらないよう分離する。
  // 失敗は状態表示に出し、カメラボタンなど他の操作は生き残る。
  function safeInit(label, fn) {
    try { fn(); }
    catch (e) {
      setStatus(label + "の初期化に失敗しました（" +
        (e && e.message ? e.message : e) + "）。再読み込みしてください。");
    }
  }

  /* ----- カメラの起動・停止（リスナーは初期化の早い段階で登録） -----
   * 後段の初期化で例外が起きても、ボタンだけは必ず反応して
   * 理由が状態表示に出るようにする。 */
  var stream = null;
  var cameraTimer = null;
  var decoding = false;
  var cameraStarting = false;
  function cameraErrorMessage(err) {
    var name = err && err.name ? err.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      return "カメラの許可が得られませんでした。ブラウザのサイト設定で" +
        "カメラを許可してから、もう一度押してください。";
    }
    if (name === "NotFoundError" || name === "OverconstrainedError") {
      return "使えるカメラが見つかりませんでした。";
    }
    if (name === "NotReadableError" || name === "AbortError") {
      return "カメラを開始できませんでした。他のアプリがカメラを使っていないか確認してください。";
    }
    return "カメラを起動できませんでした" + (name ? "（" + name + "）" : "") +
      "。許可とHTTPS接続を確認してください。";
  }

  function onToggleCamera() {
    if (stream) {
      var added = cameraSessionAdded;
      var invalid = cameraSessionInvalid;
      stopCamera();
      var message = "カメラを停止しました。";
      if (added) message += added + "件を一時リストに追加しました。";
      if (invalid) message += "英数字でないQR" + invalid + "件は除外しました。";
      setStatus(message);
      return;
    }
    if (cameraStarting) {
      setStatus("カメラを起動中です。少し待ってください。");
      return;
    }
    if (!global.isSecureContext) {
      setStatus("カメラはHTTPS（またはlocalhost）で開いたときだけ使えます。" +
        "今のURLでは起動できません。画像から読み取ってください。");
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus("このブラウザではカメラを使えません。画像から読み取ってください。");
      return;
    }
    cameraStarting = true;
    setStatus("カメラを起動中…許可を求められたら許可してください。");
    navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 }, height: { ideal: 720 }
      },
      audio: false
    }).then(function (s) {
      stream = s;
      var video = $("camera-video");
      video.srcObject = s;
      video.hidden = false;
      $("scan-guide").hidden = false;
      $("scan-overlay").hidden = false;
      $("scan-legend").hidden = false;
      $("camera-placeholder").hidden = true;
      $("toggle-camera").textContent = "カメラを停止";
      return video.play();
    }).then(function () {
      cameraStarting = false;
      setStatus("カメラで読み取り中。読み取れたQRコードに枠が付きます。");
      enterScanningFreeze();
      cameraLoop();
      wakeOverlay();
    }).catch(function (err) {
      cameraStarting = false;
      try { stopCamera(); } catch (e) { /* 表示を優先 */ }
      setStatus(cameraErrorMessage(err));
    });
  }

  safeInit("カメラボタン", function () {
    $("toggle-camera").addEventListener("click", onToggleCamera);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden && stream) stopCamera();
    });
    // 別の画面へ切り替えたら、隠れたまま読み取りを続けない。
    // 一時リストは保持され、停止時にまとめて反映される。
    document.addEventListener("qr-screen-visibility", function (event) {
      if (!event.detail || event.detail.view !== "reader") return;
      if (event.detail.visible || !stream) return;
      var added = cameraSessionAdded;
      stopCamera();
      setStatus("カメラを停止しました。" +
        (added ? added + "件を一時リストに追加しました。" : ""));
    });
    // 読み取り中の凍結: 停止ボタン以外の操作・スクロール・貼り付けを
    // 捕捉段階で止める（inertとCSSの保険）。
    ["click", "submit", "input", "change", "paste", "drop", "dragover"]
      .forEach(function (type) {
        document.addEventListener(type, function (e) {
          if (!scanningFrozen || isCameraStopTarget(e.target)) return;
          e.preventDefault();
          e.stopPropagation();
        }, true);
      });
    document.addEventListener("keydown", function (e) {
      if (!scanningFrozen) return;
      if (isCameraStopTarget(e.target) &&
          (e.key === "Enter" || e.key === " ")) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    ["wheel", "touchmove"].forEach(function (type) {
      document.addEventListener(type, function (e) {
        if (!scanningFrozen || isCameraStopTarget(e.target)) return;
        e.preventDefault();
      }, { capture: true, passive: false });
    });
    document.addEventListener("focusin", function (e) {
      if (scanningFrozen && !isCameraStopTarget(e.target) &&
          e.target.blur) e.target.blur();
    }, true);
  });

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

  var choicesCache = { location: null, subject: null };
  function renderChoices() {
    function fill(listEl, defaults, remembered, cacheKey) {
      var seen = {};
      var values = [];
      defaults.concat(remembered).forEach(function (v) {
        if (v && !seen[v]) { seen[v] = true; values.push(v); }
      });
      var html = values.map(function (v) {
        return '<option value="' + escapeHtml(v) + '"></option>';
      }).join("");
      if (choicesCache[cacheKey] !== html) {
        choicesCache[cacheKey] = html;
        listEl.innerHTML = html;
      }
    }
    fill($("location-list"), DEFAULT_LOCATIONS, data.locations, "location");
    fill($("subject-list"), DEFAULT_SUBJECTS, data.subjects, "subject");
  }

  // 一覧は項目ごとに同一性を保って差分更新する。以前は一覧全体を
  // innerHTMLで差し替えていたため、1件外す・リセットする・検索する
  // たびに残っている項目までDOMが作り直され、ボタン・入力欄の
  // Liquid Glassが解除されて再度かかる（Reactルートとcanvasの
  // 再生成）状態になっていた。内容が変わっていない項目はDOMに
  // 一切触らず、変わった項目もガラスの付いたボタン・入力欄を
  // 残したまま文字部分だけを書き換える。
  var renderCache = { tempKey: null, allKey: null };

  function parseCardHtml(html) {
    var tpl = document.createElement("template");
    tpl.innerHTML = html;
    return tpl.content.firstElementChild;
  }

  // ガラスの付いていない文字部分（名称・メタ・注釈）だけを差し替える
  function syncCardSection(card, next, selector) {
    var oldSec = card.querySelector(selector);
    var nextSec = next.querySelector(selector);
    if (oldSec && nextSec) {
      if (oldSec.outerHTML !== nextSec.outerHTML) oldSec.replaceWith(nextSec);
    } else if (nextSec) {
      var actions = card.querySelector(".item-actions");
      if (actions) card.insertBefore(nextSec, actions);
      else card.appendChild(nextSec);
    } else if (oldSec) {
      oldSec.remove();
    }
  }

  // ボタンの並びが同じなら素のボタンを残し、ラベルだけ書き換える。
  // ガラス側はreader-uiが素のボタンの文字変化を追って同じ部品の
  // まま表示を更新するので、効果は切れない。
  function syncCardButtons(oldBox, nextBox) {
    if (!oldBox || !nextBox) return false;
    var oldBtns = oldBox.querySelectorAll("button.btn");
    var nextBtns = nextBox.querySelectorAll("button.btn");
    if (oldBtns.length !== nextBtns.length) return false;
    for (var i = 0; i < oldBtns.length; i++) {
      if (oldBtns[i].getAttribute("data-act") !==
            nextBtns[i].getAttribute("data-act") ||
          oldBtns[i].className !== nextBtns[i].className) return false;
    }
    for (var j = 0; j < oldBtns.length; j++) {
      if (oldBtns[j].textContent !== nextBtns[j].textContent) {
        oldBtns[j].textContent = nextBtns[j].textContent;
      }
      var where = nextBtns[j].getAttribute("data-where");
      if (where && oldBtns[j].getAttribute("data-where") !== where) {
        oldBtns[j].setAttribute("data-where", where);
      }
    }
    return true;
  }

  function patchCard(card, html, oldHtml) {
    var next = parseCardHtml(html);
    if (!next) return;
    syncCardSection(card, next, ".item-main");
    syncCardSection(card, next, ".item-meta");
    syncCardSection(card, next, ".item-note");

    var oldActions = card.querySelector(".item-actions");
    var nextActions = next.querySelector(".item-actions");
    if (!syncCardButtons(oldActions, nextActions)) {
      if (oldActions && nextActions) oldActions.replaceWith(nextActions);
      else if (nextActions) card.appendChild(nextActions);
      else if (oldActions) oldActions.remove();
    }

    var oldForm = card.querySelector(".edit-form");
    var nextForm = next.querySelector(".edit-form");
    if (oldForm && nextForm) {
      // 編集フォームは残す。入力欄は、ユーザーが書き換えていない
      // ものだけ新しい値へ寄せる（編集中の入力を消さない）。
      var prev = oldHtml ? parseCardHtml(oldHtml) : null;
      var prevForm = prev ? prev.querySelector(".edit-form") : null;
      Array.prototype.forEach.call(
        nextForm.querySelectorAll("input.field"), function (nextInput) {
          var name = nextInput.getAttribute("name");
          var input = oldForm.querySelector(
            'input.field[name="' + name + '"]');
          if (!input || input.value === nextInput.value) return;
          var prevInput = prevForm ? prevForm.querySelector(
            'input.field[name="' + name + '"]') : null;
          if (prevInput && input.value !== prevInput.value) return;
          input.value = nextInput.value;
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
      syncCardButtons(oldForm, nextForm);
    } else if (nextForm) {
      card.appendChild(nextForm);
    } else if (oldForm) {
      oldForm.remove();
    }
  }

  function renderList(listEl, ids, where) {
    var existing = {};
    Array.prototype.forEach.call(listEl.children, function (card) {
      var id = card.getAttribute("data-id");
      if (id != null && !existing[id]) existing[id] = card;
    });
    var keep = {};
    ids.forEach(function (id) { keep[id] = true; });
    // 消えた項目だけ外す。残る項目には触らない。
    Object.keys(existing).forEach(function (id) {
      if (!keep[id]) existing[id].remove();
    });
    var cursor = listEl.firstElementChild;
    ids.forEach(function (id) {
      var html = itemCardHtml(id, where);
      var card = existing[id];
      if (!card) {
        card = parseCardHtml(html);
        card._cardHtml = html;
      } else if (card._cardHtml !== html) {
        patchCard(card, html, card._cardHtml);
        card._cardHtml = html;
      }
      // 並びが合っている項目は動かさない（移動自体がガラスの
      // 再描画を招くため）。ずれているときだけ差し込む。
      if (cursor === card) {
        cursor = card.nextElementSibling;
      } else {
        listEl.insertBefore(card, cursor);
      }
    });
  }
  function setTextIfChanged(id, text) {
    var el = $(id);
    if (el.textContent !== text) el.textContent = text;
  }
  function setHiddenIfChanged(id, hidden) {
    var el = $(id);
    if (el.hidden !== hidden) el.hidden = hidden;
  }
  function render() {
    if (scanningFrozen) { pendingRender = true; return; }
    setTextIfChanged("temp-count", tempIds.length + "件");
    setHiddenIfChanged("temp-empty", tempIds.length > 0);
    var tempKey = dataVersion + "|" + tempIds.join(",") + "|" +
      (editingId && editingId.indexOf("temp:") === 0 ? editingId : "");
    if (renderCache.tempKey !== tempKey) {
      renderCache.tempKey = tempKey;
      renderList($("temp-list"), tempIds, "temp");
    }

    var query = $("search").value.trim().toLowerCase();
    var allKey = dataVersion + "|" + query + "|" +
      (editingId && editingId.indexOf("all:") === 0 ? editingId : "");
    if (renderCache.allKey !== allKey) {
      renderCache.allKey = allKey;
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
      setHiddenIfChanged("all-empty", allIds.length > 0);
      renderList($("all-list"), allIds, "all");
    }
    setTextIfChanged("all-count", Object.keys(data.items).length + "件");
    setTextIfChanged("all-empty", Object.keys(data.items).length === 0
      ? "登録はまだありません。" : "検索に合うものがありません。");
    renderChoices();
  }
  // 検索入力は1フレームに1回へまとめる
  var renderRaf = 0;
  function scheduleRender() {
    if (renderRaf) return;
    renderRaf = global.requestAnimationFrame(function () {
      renderRaf = 0;
      render();
    });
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
    if (scanningFrozen) {
      cameraSessionAdded += added;
      cameraSessionInvalid += invalid;
      if (added > 0) updateCameraCount();
    }
    if (added > 0) {
      saveTemp();
      render(); // 読み取り中は停止時まで遅らせる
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


  /* ----- QRデコード ----- */


  /* jsQR（約131KB）は初期表示に不要なので遅延読み込みする。
   * BarcodeDetector経路でも候補クラスタ走査と画像インポートで使うため、
   * 初期化後の空き時間に先読みし、必要になった時点で未着なら待つ。 */
  var jsQrPromise = null;
  function ensureJsQr() {
    if (typeof global.jsQR === "function") return Promise.resolve(global.jsQR);
    if (!jsQrPromise) {
      jsQrPromise = new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = "assets/jsqr.min.js?v=20261231br";
        script.onload = function () { resolve(global.jsQR); };
        script.onerror = function () { jsQrPromise = null; reject(new Error("jsQRを読み込めませんでした")); };
        document.head.appendChild(script);
      });
    }
    return jsQrPromise;
  }
  function prefetchJsQr() {
    var idle = global.requestIdleCallback || function (fn) { return setTimeout(fn, 1200); };
    idle(function () { ensureJsQr().catch(function () {}); });
  }

  var barcodeDetector = null;
  if ("BarcodeDetector" in global) {
    try { barcodeDetector = new global.BarcodeDetector({ formats: ["qr_code"] }); }
    catch (e) { barcodeDetector = null; }
  }

  // canvas から全QRの文字列を取り出す（画像インポート用）。
  // BarcodeDetector の detect は1回で返す件数が限られることがあり
  // （70面シート画像で10件だけ返った）、それだけに頼ると残りが
  // 読めない。先に読めた分の位置をマスクし、jsQR の候補塊走査を
  // 繰り返して残りを取り、両方を合わせて重複を除く。
  function decodeCanvas(canvas, maxK) {
    if (!barcodeDetector) return decodeWithJsQr(canvas, maxK, []);
    return barcodeDetector.detect(canvas).then(function (codes) {
      var hits = codes.map(function (c) {
        var corners = null;
        if (c.cornerPoints && c.cornerPoints.length === 4) {
          corners = c.cornerPoints.map(function (p) {
            return { x: p.x, y: p.y };
          });
        } else if (c.boundingBox) {
          var b = c.boundingBox;
          corners = [
            { x: b.x, y: b.y }, { x: b.x + b.width, y: b.y },
            { x: b.x + b.width, y: b.y + b.height },
            { x: b.x, y: b.y + b.height }
          ];
        }
        return { data: c.rawValue, corners: corners };
      });
      var known = hits.filter(function (h) { return h.corners; });
      return decodeWithJsQr(canvas, maxK, known).then(function (rest) {
        var seen = {};
        var all = [];
        hits.map(function (h) { return h.data; }).concat(rest)
          .forEach(function (id) {
            if (!seen[id]) { seen[id] = true; all.push(id); }
          });
        return all;
      }, function () {
        // jsQR が読み込めなくても BarcodeDetector の分は返す
        return hits.map(function (h) { return h.data; });
      });
    }).catch(function () { return decodeWithJsQr(canvas, maxK, []); });
  }

  function decodeWithJsQr(canvas, maxK, knownRegions) {
    return ensureJsQr().then(function (jsQRfn) {
      var ctx = canvas.getContext("2d", { willReadFrequently: true });
      var imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      var hits = decodeImageDataCandidates(imageData, jsQRfn, knownRegions);
      var seen = {};
      var found = [];
      hits.forEach(function (hit) {
        if (!seen[hit.data]) { seen[hit.data] = true; found.push(hit.data); }
      });
      // 候補塊で1件も読めない画像（反転QR、塊が背景とつながる写真
      // など）は、従来のタイル分割走査へ落とす。先に読めた分がある
      // ときはタイル走査の重さに見合わないため行わない。
      if (!found.length && !(knownRegions && knownRegions.length)) {
        return decodeImageData(imageData, jsQRfn, maxK);
      }
      return found;
    });
  }

  // canvas から全QRを位置付きで取り出す（カメラの枠表示用）。
  // corners は canvas のピクセル座標。tileK は jsQR 経路のタイル分割数
  // （0=全体のみ）。
  // knownRegions＋mode で未登録への集中走査になる:
  //   "masked"    既知QRを白で塗ってから検出（BarcodeDetectorでも有効）
  //   "candidate" 既知を消した後に残る黒い塊だけを jsQR で読む
  //   "normal"    従来どおり（既知の位置更新用に定期的に挟む）
  function decodeCanvasLocated(canvas, tileK, knownRegions, mode) {
    if (mode === "candidate" && knownRegions && knownRegions.length) {
      return Promise.resolve(decodeLocatedWithJsQr(canvas, tileK,
        knownRegions, mode));
    }
    if (barcodeDetector) {
      if (mode === "masked" && knownRegions && knownRegions.length) {
        var mctx = canvas.getContext("2d", { willReadFrequently: true });
        mctx.fillStyle = "#ffffff";
        knownRegions.forEach(function (region) {
          var polygon = expandCorners(region.corners);
          mctx.beginPath();
          polygon.forEach(function (p, i) {
            if (i === 0) mctx.moveTo(p.x, p.y); else mctx.lineTo(p.x, p.y);
          });
          mctx.closePath();
          mctx.fill();
        });
      }
      return barcodeDetector.detect(canvas).then(function (codes) {
        return codes.map(function (c) {
          var corners = null;
          if (c.cornerPoints && c.cornerPoints.length === 4) {
            corners = c.cornerPoints.map(function (p) { return { x: p.x, y: p.y }; });
          } else if (c.boundingBox) {
            var b = c.boundingBox;
            corners = [
              { x: b.x, y: b.y }, { x: b.x + b.width, y: b.y },
              { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height }
            ];
          }
          return { data: c.rawValue, corners: corners };
        }).filter(function (hit) { return hit.corners; });
      }).catch(function () {
        return decodeLocatedWithJsQr(canvas, tileK, knownRegions, mode);
      });
    }
    return Promise.resolve(decodeLocatedWithJsQr(canvas, tileK,
      knownRegions, mode));
  }

  function decodeLocatedWithJsQr(canvas, tileK, knownRegions, mode) {
    return ensureJsQr().then(function (jsQRfn) {
      var ctx = canvas.getContext("2d", { willReadFrequently: true });
      var imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return decodeCameraImageData(imageData, jsQRfn, tileK,
        knownRegions, mode);
    });
  }

  // カメラ走査用 canvas（使い回す）。表示枠は正方形で object-fit: cover
  // のため、映像の中央の正方形しか見えていない。見えている範囲だけを
  // 切り取って縮小する（jsQR 経路は512px、BarcodeDetector 経路は
  // ネイティブ処理で速いので、小さいQRも拾えるよう768px）。
  // 戻り値の crop は canvas 座標→映像座標の換算用。
  var cameraCanvas = null;
  function drawCameraCanvas(video) {
    var vw = video.videoWidth, vh = video.videoHeight;
    var side = Math.min(vw, vh);
    var cropX = Math.floor((vw - side) / 2);
    var cropY = Math.floor((vh - side) / 2);
    var target = Math.min(side, barcodeDetector ? 768 : 512);
    if (!cameraCanvas) cameraCanvas = document.createElement("canvas");
    if (cameraCanvas.width !== target || cameraCanvas.height !== target) {
      cameraCanvas.width = target;
      cameraCanvas.height = target;
    }
    var ctx = cameraCanvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(video, cropX, cropY, side, side, 0, 0, target, target);
    return {
      canvas: cameraCanvas,
      cropX: cropX, cropY: cropY, side: side, target: target
    };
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

  safeInit("画像インポート", function () {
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
      if (document.documentElement.dataset.screen !== "reader") return;
      var files = e.clipboardData && e.clipboardData.files;
      if (files && files.length) handleImageFiles(files);
    });

  });

  /* ----- カメラ ----- */

  /* 読み取れたQRの枠表示。
   * overlayHits は映像の実解像度座標で保持し、描画のたびに
   * object-fit: cover の換算で表示座標へ直す。
   * state: "new"（今回新しく記録、アンバー）/ "known"（記録済み、緑）/
   *        "invalid"（英数字でない、灰色）。
   * ちらつきを抑えるため、最後に見えてから OVERLAY_HOLD_MS は枠を残し、
   * それを過ぎたら消す。新しく記録した枠は NEW_HIGHLIGHT_MS の間
   * アンバーのままにして、その後は記録済みの緑になる。 */
  // 集中走査では既知QRをマスクするフレームが挟まるため、枠の保持は
  // 少し長めにする（無マスクの更新フレームで位置は追従する）。
  var OVERLAY_HOLD_MS = 1400;
  var NEW_HIGHLIGHT_MS = 1200;
  var OVERLAY_COLORS = {
    "new": { line: "#ffd60a", fill: "rgba(255, 214, 10, 0.14)", text: "#1a1400" },
    known: { line: "#2fbf71", fill: "rgba(47, 191, 113, 0.12)", text: "#ffffff" },
    invalid: { line: "#9aa0a6", fill: "rgba(154, 160, 166, 0.10)", text: "#ffffff" }
  };
  var overlayHits = [];
  var overlayRaf = null;
  var overlayDirty = true; // 枠に変化があったときだけ描き直す
  var cameraInvalidSeen = {};

  /* 既知QRの位置（走査canvas座標）。未登録への集中走査で、
   * 記録済み・対象外と分かったQRをマスクするために覚える。
   * カメラが動くと位置は古くなるので、集中走査の合間に無マスクの
   * 更新フレームを挟んで追従し、古いものは捨てる。 */
  var cameraKnownRegions = [];
  var KNOWN_REGION_MAX_AGE_MS = 4000;

  function updateKnownRegions(hits, crop) {
    var now = Date.now();
    hits.forEach(function (hit) {
      if (!hit.corners) return;
      var center = cornersCenter(hit.corners);
      var existing = null;
      cameraKnownRegions.forEach(function (r) {
        if (r.data !== hit.data) return;
        var c = cornersCenter(r.corners);
        if (Math.abs(c.x - center.x) < 60 && Math.abs(c.y - center.y) < 60) {
          existing = r;
        }
      });
      if (existing) {
        existing.corners = hit.corners;
        existing.lastSeen = now;
        existing.target = crop.target;
      } else {
        cameraKnownRegions.push({
          data: hit.data, corners: hit.corners,
          lastSeen: now, target: crop.target
        });
      }
    });
    cameraKnownRegions = cameraKnownRegions.filter(function (r) {
      return now - r.lastSeen <= KNOWN_REGION_MAX_AGE_MS;
    }).slice(-160);
  }

  // 今マスクしてよい既知領域。一時リストから外されたIDは対象に戻すため
  // マスクしない。走査canvasの大きさが変わっていたら座標を換算する。
  function currentKnownRegions(crop) {
    var now = Date.now();
    return cameraKnownRegions.filter(function (r) {
      if (now - r.lastSeen > KNOWN_REGION_MAX_AGE_MS) return false;
      var id = typeof r.data === "string" ? r.data.trim() : "";
      if (isValidId(id)) return tempIds.indexOf(id) !== -1;
      return !!cameraInvalidSeen[r.data];
    }).map(function (r) {
      if (r.target === crop.target) return r;
      var scale = crop.target / r.target;
      return {
        data: r.data,
        corners: r.corners.map(function (p) {
          return { x: p.x * scale, y: p.y * scale };
        })
      };
    });
  }

  // crop は drawCameraCanvas の戻り値（切り取り位置と縮小率）。
  function updateOverlay(hits, crop) {
    var now = Date.now();
    var scale = crop.side / crop.target;
    hits.forEach(function (hit) {
      var corners = hit.corners.map(function (p) {
        return { x: crop.cropX + p.x * scale, y: crop.cropY + p.y * scale };
      });
      var center = cornersCenter(corners);
      var existing = null;
      overlayHits.forEach(function (o) {
        if (o.data !== hit.data) return;
        var c = cornersCenter(o.corners);
        if (Math.abs(c.x - center.x) < 80 && Math.abs(c.y - center.y) < 80) existing = o;
      });
      if (existing) {
        existing.corners = corners;
        existing.lastSeen = now;
      } else {
        overlayHits.push({
          data: hit.data, corners: corners, lastSeen: now,
          newUntil: 0, state: "known"
        });
      }
    });
    overlayHits = overlayHits.filter(function (o) {
      return now - o.lastSeen <= OVERLAY_HOLD_MS;
    });
    overlayDirty = true;
    wakeOverlay();
  }

  // 記録の前後で枠の状態を決める。ingestIds の前に呼ぶと、
  // 一時リストに無い有効IDが「今回新しく記録」になる。
  function markOverlayStates() {
    var now = Date.now();
    overlayHits.forEach(function (o) {
      var before = o.state;
      var id = typeof o.data === "string" ? o.data.trim() : "";
      if (!isValidId(id)) {
        o.state = "invalid";
      } else if (tempIds.indexOf(id) === -1) {
        o.state = "new";
        if (!o.newUntil) o.newUntil = now + NEW_HIGHLIGHT_MS;
      } else if (o.newUntil && now < o.newUntil) {
        o.state = "new";
      } else {
        o.state = "known";
        o.newUntil = 0;
      }
      if (o.state !== before) overlayDirty = true;
    });
  }

  function drawOverlay() {
    var canvas = $("scan-overlay");
    var video = $("camera-video");
    var frame = $("camera-frame");
    if (!stream || video.hidden || !video.videoWidth) return;
    var dpr = global.devicePixelRatio || 1;
    var displayW = frame.clientWidth;
    var displayH = frame.clientHeight;
    var now = Date.now();
    // 枠の失効と「新しく記録」→「記録済み」の切り替わりだけは
    // 検出が無くても反映する。それ以外で変化が無ければ描き直さない
    // （映像自体はvideo要素が更新し続ける）。
    var beforeCount = overlayHits.length;
    overlayHits = overlayHits.filter(function (o) {
      return now - o.lastSeen <= OVERLAY_HOLD_MS;
    });
    if (overlayHits.length !== beforeCount) overlayDirty = true;
    overlayHits.forEach(function (o) {
      if (o.state === "new" && o.newUntil && now >= o.newUntil) {
        o.state = "known";
        o.newUntil = 0;
        overlayDirty = true;
      }
    });
    var sizeChanged = canvas.width !== Math.round(displayW * dpr) ||
      canvas.height !== Math.round(displayH * dpr);
    if (!overlayDirty && !sizeChanged) return;
    overlayDirty = false;
    if (sizeChanged) {
      canvas.width = Math.round(displayW * dpr);
      canvas.height = Math.round(displayH * dpr);
    }
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, displayW, displayH);
    overlayHits.forEach(function (o) {
      if (now - o.lastSeen > OVERLAY_HOLD_MS) return;
      var colors = OVERLAY_COLORS[o.state] || OVERLAY_COLORS.known;
      var pts = o.corners.map(function (p) {
        return mapPointCover(p, video.videoWidth, video.videoHeight, displayW, displayH);
      });
      ctx.beginPath();
      pts.forEach(function (p, i) {
        if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.fillStyle = colors.fill;
      ctx.fill();
      ctx.strokeStyle = colors.line;
      ctx.lineWidth = 3;
      ctx.lineJoin = "round";
      ctx.stroke();
      drawOverlayLabel(ctx, o.data, pts, colors, displayW);
    });
  }

  function drawOverlayLabel(ctx, text, pts, colors, displayW) {
    var label = String(text == null ? "" : text);
    if (label.length > 24) label = label.slice(0, 24) + "…";
    ctx.font = "700 12px -apple-system, BlinkMacSystemFont, 'Hiragino Sans', sans-serif";
    var textW = ctx.measureText(label).width;
    var padX = 7;
    var boxW = textW + padX * 2;
    var boxH = 20;
    var minX = Math.min.apply(null, pts.map(function (p) { return p.x; }));
    var minY = Math.min.apply(null, pts.map(function (p) { return p.y; }));
    var x = Math.max(2, Math.min(minX, displayW - boxW - 2));
    var y = minY - boxH - 4;
    if (y < 2) y = minY + 4;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, boxW, boxH, boxH / 2);
    else ctx.rect(x, y, boxW, boxH);
    ctx.fillStyle = colors.line;
    ctx.fill();
    ctx.fillStyle = colors.text;
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + padX, y + boxH / 2 + 0.5);
  }

  // 枠が何も無く変化も無い間はrAFを回さない（映像はvideoが更新する）。
  // 検出で枠が付いたらupdateOverlayから起こす。枠がある間は失効と
  // 「新しく記録」→「記録済み」の切り替わりのため回し続ける。
  function overlayLoop() {
    overlayRaf = null;
    if (!stream) return;
    drawOverlay();
    if (overlayHits.length || overlayDirty)
      overlayRaf = global.requestAnimationFrame(overlayLoop);
  }
  function wakeOverlay() {
    if (stream && !overlayRaf)
      overlayRaf = global.requestAnimationFrame(overlayLoop);
  }

  function stopCamera() {
    if (cameraTimer) { clearTimeout(cameraTimer); cameraTimer = null; }
    if (overlayRaf) { global.cancelAnimationFrame(overlayRaf); overlayRaf = null; }
    overlayHits = [];
    cameraInvalidSeen = {};
    cameraKnownRegions = [];
    if (stream) {
      stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null;
    }
    var video = $("camera-video");
    video.srcObject = null;
    video.hidden = true;
    $("scan-guide").hidden = true;
    $("scan-overlay").hidden = true;
    $("scan-legend").hidden = true;
    $("camera-placeholder").hidden = false;
    $("toggle-camera").textContent = "カメラを起動";
    // 凍結を解き、読み取り中にためた一覧・状態表示をまとめて反映する。
    exitScanningFreeze();
  }

  // jsQR経路の走査スケジュール。全体走査は毎フレーム行い（単体QRは
  // これで即読める）、3フレームに1回タイル走査を足す。タイル分割数は
  // 2→3→4 と回し、写っているQRの大きさ・個数によらず拾えるようにする。
  var CAMERA_TILE_SCHEDULE = [0, 0, 2, 0, 0, 3, 0, 0, 4];
  var CAMERA_INTERVAL_MS = 50;
  var cameraFrame = 0;

  /* 既知QRが3個以上写っているときは未登録への集中走査に切り替える。
   * 4フレーム周期で [マスク走査, 候補クラスタ, マスク走査, 無マスク更新]。
   * マスク走査は既知QRを白で消してから検出するので、残りの未登録が
   * 検出器の候補から押し出されにくい。候補クラスタは既知を消した後に
   * 残る黒い塊だけを切り取って読む。無マスク更新は既知の位置追従と、
   * マスクで覆ってしまった未登録の救済のため。 */
  var FOCUS_MIN_KNOWN = 3;
  function planCameraFrame(frame, knownCount) {
    var tileK = CAMERA_TILE_SCHEDULE[frame % CAMERA_TILE_SCHEDULE.length];
    if (knownCount < FOCUS_MIN_KNOWN) return { tileK: tileK, mode: "normal" };
    var phase = frame % 4;
    if (phase === 1) return { tileK: tileK, mode: "candidate" };
    if (phase === 3) return { tileK: tileK, mode: "normal" };
    return { tileK: tileK, mode: "masked" };
  }

  function cameraLoop() {
    var video = $("camera-video");
    if (!stream || video.readyState < 2 || decoding) {
      cameraTimer = setTimeout(cameraLoop, CAMERA_INTERVAL_MS);
      return;
    }
    decoding = true;
    var crop = drawCameraCanvas(video);
    var knownRegions = currentKnownRegions(crop);
    var plan = planCameraFrame(cameraFrame, knownRegions.length);
    cameraFrame++;
    decodeCanvasLocated(crop.canvas, plan.tileK, knownRegions, plan.mode)
      .then(function (hits) {
      decoding = false;
      if (hits.length) {
        updateKnownRegions(hits, crop);
        updateOverlay(hits, crop);
        markOverlayStates();
        // 新しく記録できるもの、または初めて見る対象外QRがあるときだけ
        // 取り込む（同じQRを映し続けても状態表示を繰り返さない）。
        var ids = hits.map(function (h) { return h.data; });
        var hasNew = ids.some(function (raw) {
          var id = typeof raw === "string" ? raw.trim() : "";
          if (isValidId(id)) return tempIds.indexOf(id) === -1;
          return !cameraInvalidSeen[raw];
        });
        if (hasNew) {
          ids.forEach(function (raw) {
            if (!isValidId(typeof raw === "string" ? raw.trim() : "")) {
              cameraInvalidSeen[raw] = true;
            }
          });
          ingestIds(ids, "カメラ");
          markOverlayStates();
        }
      }
      if (stream) cameraTimer = setTimeout(cameraLoop, CAMERA_INTERVAL_MS);
    }, function () {
      decoding = false;
      if (stream) cameraTimer = setTimeout(cameraLoop, CAMERA_INTERVAL_MS);
    });
  }


  /* ----- 手入力 ----- */

  safeInit("手入力", function () {
    $("manual-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var input = $("manual-id");
      ingestIds([input.value], "手入力");
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
    });

  });

  /* ----- 一覧の操作 ----- */

  safeInit("一覧の操作", function () {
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

  });

  safeInit("リセット", function () {
    $("reset-temp").addEventListener("click", function () {
      if (!tempIds.length) return;
      tempIds = [];
      saveTemp();
      render();
      setStatus("一時リストを空にしました。登録済みの情報は残っています。");
    });

  });

  /* ----- 一括変更 ----- */

  safeInit("一括変更", function () {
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
      Object.keys(map).forEach(function (key) {
        var field = $(map[key]);
        field.value = "";
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      var clearDeadline = $("bulk-clear-deadline");
      clearDeadline.checked = false;
      clearDeadline.dispatchEvent(new Event("change", { bubbles: true }));
      if ($("bulk-reset-after").checked) {
        tempIds = [];
        saveTemp();
      }
      render();
      setStatus(count + "件に一括変更を適用しました。");
    });

  });

  /* ----- 検索・JSON入出力 ----- */

  safeInit("検索とJSON入出力", function () {
    $("search").addEventListener("input", scheduleRender);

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

  });

  /* ----- Craft連携 -----
   * API URLとAPIキーはこの端末のlocalStorageにだけ保存する
   * （公開リポジトリには入れない）。読み込みは既存JSONインポートと
   * 同じ合算・上書き、書き込みはコードブロックだけの更新。 */
  safeInit("Craft連携", function () {
    var CRAFT_KEY = "qr-manager-craft-v1";
    var urlEl = $("craft-api-url");
    var keyEl = $("craft-api-key");
    var selectEl = $("craft-doc-select");
    var statusCraftEl = $("craft-status");
    if (!urlEl || !keyEl || !selectEl || !statusCraftEl) return;
    var busy = false;

    function loadSettings() {
      try {
        var parsed = JSON.parse(localStorage.getItem(CRAFT_KEY) || "{}");
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch (e) { return {}; }
    }
    function saveSettings() {
      try {
        localStorage.setItem(CRAFT_KEY, JSON.stringify({
          apiUrl: urlEl.value.trim(),
          apiKey: keyEl.value.trim(),
          documentId: selectEl.value || ""
        }));
      } catch (e) { /* 保存失敗は黙る */ }
    }
    var settings = loadSettings();
    if (settings.apiUrl) urlEl.value = settings.apiUrl;
    if (settings.apiKey) keyEl.value = settings.apiKey;
    if (settings.documentId) {
      var opt = document.createElement("option");
      opt.value = settings.documentId;
      opt.textContent = "保存済みの対象ドキュメント";
      selectEl.appendChild(opt);
      selectEl.value = settings.documentId;
    }
    if (settings.apiUrl) {
      statusCraftEl.textContent = "保存済みの接続先があります。「接続確認」で対象ドキュメントを確認できます。";
    }
    [urlEl, keyEl].forEach(function (el) {
      el.addEventListener("input", saveSettings);
    });
    selectEl.addEventListener("change", saveSettings);

    function setCraftStatus(message) {
      statusCraftEl.textContent = message;
    }
    function populateDocuments(documents, selectedId) {
      var current = selectedId || selectEl.value;
      selectEl.innerHTML = "";
      var auto = document.createElement("option");
      auto.value = "";
      auto.textContent = "自動（" + CRAFT_DOC_TITLE + "）";
      selectEl.appendChild(auto);
      documents.forEach(function (doc) {
        var option = document.createElement("option");
        option.value = doc.id;
        option.textContent = doc.title;
        selectEl.appendChild(option);
      });
      var chosen = chooseCraftDocument(documents, current);
      selectEl.value = chosen ? chosen.id : "";
      saveSettings();
      return chosen;
    }
    function client() {
      return createCraftClient({ apiUrl: urlEl.value, apiKey: keyEl.value });
    }
    function run(label, action) {
      if (busy) return;
      busy = true;
      saveSettings();
      setCraftStatus(label + "中…");
      Promise.resolve()
        .then(action)
        .catch(function (err) {
          setCraftStatus(label + "できませんでした：" +
            (err && err.message ? err.message : err));
        })
        .then(function () { busy = false; });
    }

    $("craft-test").addEventListener("click", function () {
      run("接続確認", function () {
        return client().test(selectEl.value).then(function (resolved) {
          var chosen = populateDocuments(resolved.documents, selectEl.value);
          setCraftStatus(chosen
            ? "接続できました。対象は「" + chosen.title + "」です（" +
              resolved.documents.length + "件中）。"
            : "接続できました。対象ドキュメントを選んでください（" +
              resolved.documents.length + "件）。");
        });
      });
    });

    $("craft-load").addEventListener("click", function () {
      run("Craftから読み込み", function () {
        return client().load(selectEl.value).then(function (result) {
          populateDocuments(result.documents, result.document.id);
          var imported = importData(data, result.parsed);
          saveData();
          render();
          var message = "Craftから読み込みました（「" + result.document.title +
            "」）：新規" + imported.added + "件、上書き" + imported.updated +
            "件、除外" + imported.skipped + "件。";
          setCraftStatus(message);
          setStatus(message);
        });
      });
    });

    $("craft-save").addEventListener("click", function () {
      run("Craftへ書き込み", function () {
        var payload = exportData(data);
        return client().save(selectEl.value, payload).then(function (result) {
          populateDocuments(result.documents, result.document.id);
          var message = "Craftへ書き込みました（「" + result.document.title +
            "」、" + payload.items.length + "件、" +
            (result.updated ? "既存コードブロックを更新" : "コードブロックを追加") +
            "）。";
          setCraftStatus(message);
          setStatus(message);
        });
      });
    });
  });

  safeInit("一覧の表示", render);
  if (typeof global.__qrReaderReady === "function") global.__qrReaderReady();
  prefetchJsQr();
  if (statusEl.textContent === "読み込み中…") {
    setStatus("読み込み完了。「カメラを起動」を押すか、画像を選んでください。");
  }
})(typeof window !== "undefined" ? window : globalThis);
