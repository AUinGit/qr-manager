/*
 * qrcode.js — QRコード生成ライブラリ（qr-manager 用に自前実装）
 * バイトモード（UTF-8）、型番1〜10、誤り訂正レベル L/M/Q/H に対応。
 * ライセンス: MIT License（本ファイルの著作権は qr-manager プロジェクトに帰属）
 *
 * 使い方:
 *   const qr = QRCode.encode("PRT-000001", { ecLevel: "M", version: 0 });
 *   // version: 0 = 自動（入る最小の型番）、1〜10 = 型番指定
 *   // 戻り値: { version, size, modules } modules は size×size の二次元配列（1=黒, 0=白）
 *   // 入りきらない場合は null
 */
(function (global) {
  "use strict";

  // 型番ごとの総コードワード数
  var TOTAL_CODEWORDS = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
  // 誤り訂正表: [ECコードワード数/ブロック, グループ1ブロック数, グループ1データCW,
  //              グループ2ブロック数, グループ2データCW]
  var EC_TABLE = {
    L: [[7,1,19,0,0],[10,1,34,0,0],[15,1,55,0,0],[20,1,80,0,0],[26,1,108,0,0],
        [18,2,68,0,0],[20,2,78,0,0],[24,2,97,0,0],[30,2,116,0,0],[18,2,68,2,69]],
    M: [[10,1,16,0,0],[16,1,28,0,0],[26,1,44,0,0],[18,2,32,0,0],[24,2,43,0,0],
        [16,4,27,0,0],[18,4,31,0,0],[22,2,38,2,39],[22,3,36,2,37],[26,4,43,1,44]],
    Q: [[13,1,13,0,0],[22,1,22,0,0],[18,2,17,0,0],[26,2,24,0,0],[18,2,15,2,16],
        [24,4,19,0,0],[18,2,14,4,15],[22,4,18,2,19],[20,4,16,4,17],[24,6,19,2,20]],
    H: [[17,1,9,0,0],[28,1,16,0,0],[22,2,13,0,0],[16,4,9,0,0],[22,2,11,2,12],
        [28,4,15,0,0],[26,4,13,1,14],[26,4,14,2,15],[24,4,12,4,13],[28,6,15,2,16]]
  };
  var ALIGN_CENTERS = [[], [6,18], [6,22], [6,26], [6,30], [6,34],
                       [6,22,38], [6,24,42], [6,26,46], [6,28,50]];
  var REMAINDER_BITS = [0, 7, 7, 7, 7, 7, 0, 0, 0, 0];
  var EC_FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };

  // GF(256) 演算（原始多項式 x^8+x^4+x^3+x^2+1）
  var GF_EXP = new Array(512), GF_LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      GF_EXP[i] = x; GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) GF_EXP[j] = GF_EXP[j - 255];
  })();
  function gfMul(a, b) {
    return (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }
  function rsGenerator(degree) {
    var poly = [1];
    for (var i = 0; i < degree; i++) {
      var next = new Array(poly.length + 1).fill(0);
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= gfMul(poly[j], GF_EXP[i]);
        next[j + 1] ^= poly[j];
      }
      poly = next;
    }
    return poly; // 次数 degree、係数は低次→高次の順ではなく生成順
  }
  function rsComputeEc(data, ecLength) {
    var gen = rsGenerator(ecLength);
    var result = new Array(ecLength).fill(0);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ result[0];
      result.shift(); result.push(0);
      for (var j = 0; j < ecLength; j++) {
        result[j] ^= gfMul(gen[ecLength - 1 - j], factor);
      }
    }
    return result;
  }

  function utf8Bytes(str) {
    var bytes = [], encoded = unescape(encodeURIComponent(str));
    for (var i = 0; i < encoded.length; i++) bytes.push(encoded.charCodeAt(i));
    return bytes;
  }
  function dataCapacity(version, ecLevel) {
    var t = EC_TABLE[ecLevel][version - 1];
    return t[1] * t[2] + t[3] * t[4];
  }
  function fits(bytes, version, ecLevel) {
    var countBits = version <= 9 ? 8 : 16;
    return 4 + countBits + bytes.length * 8 <= dataCapacity(version, ecLevel) * 8;
  }

  function buildDataCodewords(bytes, version, ecLevel) {
    var capacity = dataCapacity(version, ecLevel);
    var bits = [];
    function push(value, length) {
      for (var i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
    }
    push(0x4, 4);                              // バイトモード
    push(bytes.length, version <= 9 ? 8 : 16); // 文字数
    bytes.forEach(function (b) { push(b, 8); });
    var capBits = capacity * 8;
    var terminator = Math.min(4, capBits - bits.length);
    for (var i = 0; i < terminator; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    var codewords = [];
    for (var j = 0; j < bits.length; j += 8) {
      var v = 0;
      for (var k = 0; k < 8; k++) v = (v << 1) | bits[j + k];
      codewords.push(v);
    }
    var pads = [0xec, 0x11], p = 0;
    while (codewords.length < capacity) codewords.push(pads[p++ % 2]);
    return codewords;
  }

  function interleave(dataCodewords, version, ecLevel) {
    var t = EC_TABLE[ecLevel][version - 1];
    var ecLen = t[0], blocks = [], offset = 0, i, j;
    [[t[1], t[2]], [t[3], t[4]]].forEach(function (group) {
      for (i = 0; i < group[0]; i++) {
        var data = dataCodewords.slice(offset, offset + group[1]);
        offset += group[1];
        blocks.push({ data: data, ec: rsComputeEc(data, ecLen) });
      }
    });
    var result = [], maxData = Math.max.apply(null, blocks.map(function (b) { return b.data.length; }));
    for (i = 0; i < maxData; i++)
      for (j = 0; j < blocks.length; j++)
        if (i < blocks[j].data.length) result.push(blocks[j].data[i]);
    for (i = 0; i < ecLen; i++)
      for (j = 0; j < blocks.length; j++) result.push(blocks[j].ec[i]);
    return result;
  }

  function formatBits(ecLevel, mask) {
    var data = (EC_FORMAT_BITS[ecLevel] << 3) | mask;
    var rem = data;
    for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    return ((data << 10) | rem) ^ 0x5412;
  }
  function versionBits(version) {
    var rem = version;
    for (var i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
    return (version << 12) | rem;
  }

  var MASK_FNS = [
    function (r, c) { return (r + c) % 2 === 0; },
    function (r) { return r % 2 === 0; },
    function (r, c) { return c % 3 === 0; },
    function (r, c) { return (r + c) % 3 === 0; },
    function (r, c) { return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; },
    function (r, c) { var p = r * c; return p % 2 + p % 3 === 0; },
    function (r, c) { var p = r * c; return (p % 2 + p % 3) % 2 === 0; },
    function (r, c) { return ((r + c) % 2 + (r * c) % 3) % 2 === 0; }
  ];

  function buildMatrix(version, ecLevel, codewords, mask) {
    var size = version * 4 + 17;
    var modules = [], reserved = [], r, c, i;
    for (r = 0; r < size; r++) {
      modules.push(new Array(size).fill(0));
      reserved.push(new Array(size).fill(false));
    }
    function set(row, col, value) {
      if (row >= 0 && row < size && col >= 0 && col < size) {
        modules[row][col] = value; reserved[row][col] = true;
      }
    }
    // ファインダパターンと分離パターン
    [[0, 0], [0, size - 7], [size - 7, 0]].forEach(function (origin) {
      for (var dr = -1; dr <= 7; dr++)
        for (var dc = -1; dc <= 7; dc++) {
          var row = origin[0] + dr, col = origin[1] + dc;
          var inCore = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          var dark = inCore && (dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
                                (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          set(row, col, dark ? 1 : 0);
        }
    });
    // タイミングパターン
    for (i = 8; i < size - 8; i++) {
      set(6, i, i % 2 === 0 ? 1 : 0);
      set(i, 6, i % 2 === 0 ? 1 : 0);
    }
    // 配置パターン
    var centers = ALIGN_CENTERS[version - 1];
    centers.forEach(function (cr) {
      centers.forEach(function (cc) {
        if (reserved[cr][cc]) return;
        for (var dr = -2; dr <= 2; dr++)
          for (var dc = -2; dc <= 2; dc++)
            set(cr + dr, cc + dc,
                (Math.max(Math.abs(dr), Math.abs(dc)) !== 1) ? 1 : 0);
      });
    });
    // 暗モジュールと形式情報の予約
    set(size - 8, 8, 1);
    for (i = 0; i < 9; i++) { if (!reserved[8][i]) set(8, i, 0); if (!reserved[i][8]) set(i, 8, 0); }
    for (i = 0; i < 8; i++) { set(8, size - 1 - i, 0); set(size - 1 - i, 8, 0); }
    set(size - 8, 8, 1);
    // 型番情報（型番7以上）
    if (version >= 7) {
      var vb = versionBits(version);
      for (i = 0; i < 18; i++) {
        var bit = (vb >> i) & 1;
        set(Math.floor(i / 3), size - 11 + (i % 3), bit);
        set(size - 11 + (i % 3), Math.floor(i / 3), bit);
      }
    }
    // データ配置（ジグザグ）
    var bits = [];
    codewords.forEach(function (cw) {
      for (var k = 7; k >= 0; k--) bits.push((cw >> k) & 1);
    });
    for (i = 0; i < REMAINDER_BITS[version - 1]; i++) bits.push(0);
    var bitIndex = 0, upward = true;
    for (c = size - 1; c > 0; c -= 2) {
      if (c === 6) c = 5;
      for (var vert = 0; vert < size; vert++) {
        r = upward ? size - 1 - vert : vert;
        for (var dc2 = 0; dc2 < 2; dc2++) {
          var col = c - dc2;
          if (!reserved[r][col]) {
            var value = bitIndex < bits.length ? bits[bitIndex++] : 0;
            if (MASK_FNS[mask](r, col)) value ^= 1;
            modules[r][col] = value;
          }
        }
      }
      upward = !upward;
    }
    // 形式情報
    var fb = formatBits(ecLevel, mask);
    var coords1 = [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],
                   [7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]];
    var coords2 = [[size-1,8],[size-2,8],[size-3,8],[size-4,8],[size-5,8],
                   [size-6,8],[size-7,8],[8,size-8],[8,size-7],[8,size-6],
                   [8,size-5],[8,size-4],[8,size-3],[8,size-2],[8,size-1]];
    for (i = 0; i < 15; i++) {
      var b = (fb >> (14 - i)) & 1;
      modules[coords1[i][0]][coords1[i][1]] = b;
      modules[coords2[i][0]][coords2[i][1]] = b;
    }
    modules[size - 8][8] = 1;
    return modules;
  }

  function penalty(modules) {
    var size = modules.length, score = 0, r, c, i;
    function runPenalty(line) {
      var s = 0, run = 1;
      for (var k = 1; k <= line.length; k++) {
        if (k < line.length && line[k] === line[k - 1]) run++;
        else { if (run >= 5) s += 3 + (run - 5); run = 1; }
      }
      return s;
    }
    for (r = 0; r < size; r++) {
      score += runPenalty(modules[r]);
      score += runPenalty(modules.map(function (row) { return row[r]; }));
    }
    for (r = 0; r < size - 1; r++)
      for (c = 0; c < size - 1; c++)
        if (modules[r][c] === modules[r][c + 1] &&
            modules[r][c] === modules[r + 1][c] &&
            modules[r][c] === modules[r + 1][c + 1]) score += 3;
    var patternA = [1,0,1,1,1,0,1,0,0,0,0], patternB = [0,0,0,0,1,0,1,1,1,0,1];
    function patternPenalty(line) {
      var s = 0;
      for (var k = 0; k + 11 <= line.length; k++) {
        var matchA = true, matchB = true;
        for (var m = 0; m < 11; m++) {
          if (line[k + m] !== patternA[m]) matchA = false;
          if (line[k + m] !== patternB[m]) matchB = false;
        }
        if (matchA || matchB) s += 40;
      }
      return s;
    }
    for (r = 0; r < size; r++) {
      score += patternPenalty(modules[r]);
      score += patternPenalty(modules.map(function (row) { return row[r]; }));
    }
    var dark = 0;
    modules.forEach(function (row) { row.forEach(function (v) { dark += v; }); });
    var percent = dark * 100 / (size * size);
    score += Math.floor(Math.abs(percent - 50) / 5) * 10;
    return score;
  }

  function encode(text, options) {
    options = options || {};
    var ecLevel = options.ecLevel || "M";
    var requested = options.version || 0;
    var bytes = utf8Bytes(String(text));
    var version = requested;
    if (version === 0) {
      version = 0;
      for (var v = 1; v <= 10; v++) {
        if (fits(bytes, v, ecLevel)) { version = v; break; }
      }
      if (version === 0) return null;
    } else if (!fits(bytes, version, ecLevel)) {
      return null;
    }
    var data = buildDataCodewords(bytes, version, ecLevel);
    var codewords = interleave(data, version, ecLevel);
    var best = null, bestScore = Infinity;
    for (var mask = 0; mask < 8; mask++) {
      var modules = buildMatrix(version, ecLevel, codewords, mask);
      var score = penalty(modules);
      if (score < bestScore) { bestScore = score; best = modules; }
    }
    return { version: version, size: version * 4 + 17, modules: best };
  }

  global.QRCode = { encode: encode, MAX_VERSION: 10 };
})(typeof window !== "undefined" ? window : globalThis);
