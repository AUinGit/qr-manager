# qr-manager

学習プリント用QRコードの作成と読み取り。

- `index.html` — 作成／読取の選択
- `maker.html` — QRコードラベル作成（エーワン31555配置）
- `reader.html` — 読み取り（カメラ／画像から複数QRを読み取り、一時リストへためて所在・期限・名称・教科・注釈を一括／個別に登録・変更。情報はlocalStorage保存、JSON書き出し／読み込み可。QRデコードは同梱のjsQR 1.4.0（`assets/jsqr.min.js`、Apache License 2.0、全文は`assets/jsqr-LICENSE.txt`）で、BarcodeDetector対応環境ではそちらを優先）

## 画面の構成（内容は分けて書き、表示は1文書で遷移する）

内容は画面ごとに分けて書く。選択・作成・読取の内容は
`src/screens/index.html`／`src/screens/maker.html`／
`src/screens/reader.html` にあり、編集はそこで行う。

ビルド（`bun run build`）で、`src/template.html` へ3画面分の内容を
組み込んで `index.html`／`maker.html`／`reader.html` を生成する。
生成された3ファイルは中身が同じ1つの文書で、開いたURLの画面から
始まる。indexで「作成」や「読取」を押すと、その内容が同じ文書の
中でその場に表示される。切り替えのたびに文書やガラス部品を
読み込み直さず、入力・一時リストなどの状態も保持される。
生成先のHTMLは直接編集しない。

見た目は公式Liquid Glass UI（https://liquidglass.onemorethink.dev/docs ）の
コンポーネントを改変なしで使用。ソースは `src/`（公式部品は
`src/components/liquid-glass/`、画面ごとの橋渡しは
`src/index-ui.tsx`／`src/maker-ui.tsx`／`src/reader-ui.tsx`、
3画面分をまとめて描く入口は `src/app-ui.tsx`）、
ビルド成果物は `assets/app-ui.js` と `assets/glass.css`。
再ビルドは `bun install && bun run build`。

公開先: GitHub Pages（https://auingit.github.io/qr-manager/）

## キャッシュ（再読み込みを速くする）

Service Worker（`sw.js`、生成元は `src/service-worker.js`）が
HTML・CSS・JS（公式Liquid Glass含む）を版付きで先読みキャッシュし、
再読み込み時はネットワークへ行かずキャッシュから即開く。

更新時は `src/build.mjs` の `VERSION` を上げてビルドする。版が
変わると `sw.js` の中身とキャッシュ名が変わり、ブラウザが
HTTPキャッシュを介さず更新を確認して、新しい資産を丸ごと先読み
してから古いキャッシュを削除する。新しい版は次回の再読み込み
から開き、古い版に固定されない。localStorage のデータ
（一時リスト・登録・maker入力）には触れない。
