# qr-manager

学習プリント用QRコードの作成と読み取り。

- `index.html` — 作成／読取の選択
- `maker.html` — QRコードラベル作成（エーワン31555配置）
- `reader.html` — 読み取り（カメラ／画像から複数QRを読み取り、一時リストへためて所在・期限・名称・教科・注釈を一括／個別に登録・変更。情報はlocalStorage保存、JSON書き出し／読み込み可。QRデコードは同梱のjsQR 1.4.0（`assets/jsqr.min.js`、Apache License 2.0、全文は`assets/jsqr-LICENSE.txt`）で、BarcodeDetector対応環境ではそちらを優先）

makerの見た目は公式Liquid Glass UI（https://liquidglass.onemorethink.dev/docs ）の
コンポーネントを改変なしで使用。ソースは `src/`（公式部品は
`src/components/liquid-glass/`、橋渡しは `src/maker-ui.tsx`）、
ビルド成果物は `assets/maker-ui.js` と `assets/glass.css`。
再ビルドは `bun install && bun run build`。

公開先: GitHub Pages（予定）
