# qr-manager

学習プリント用QRコードの作成と読み取り。

- `index.html` — 作成／読取の選択
- `maker.html` — QRコードラベル作成（エーワン31555配置）
- `reader.html` — 読み取り（準備中）

makerの見た目は公式Liquid Glass UI（https://liquidglass.onemorethink.dev/docs ）の
コンポーネントを改変なしで使用。ソースは `src/`（公式部品は
`src/components/liquid-glass/`、橋渡しは `src/maker-ui.tsx`）、
ビルド成果物は `assets/maker-ui.js` と `assets/glass.css`。
再ビルドは `bun install && bun run build`。

公開先: GitHub Pages（予定）
