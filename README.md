# tatt_str

入力した文字の形に沿ってブロックを並べ、顔や足のある「Tatt文字列」の画像を作ります。

[Tatt文字列生成ツールを開く](https://tatt61880.github.io/tatt_str/)

## 使い方

文字列やフォントサイズを変えると、Tatt文字列の画像が自動で更新されます。改行や空行も画像に反映されます。

- フォントサイズは数字を選ぶか、数字の上を左右になぞって変更できます。
- 線がつながって文字がつぶれるときは、「PixelMplus」にチェックを入れます。
- 画像の幅が表示欄を超えたときだけ、画像の上に「横幅に収める」が表示されます。チェックを外すと、原寸の画像を横にスクロールして確認できます。
- 「PNG画像を保存」で画像を保存できます。対応ブラウザでは「画像をコピー」でクリップボードにコピーできます。どちらも表示倍率にかかわらず原寸です。

## 描画と素材の更新

[描画処理](src/main.js) の `addTatt` は、縦・横・斜めにつながったドットをひとまとまりとして、顔と足の位置を決めます。

- [ブロック画像](images/blocks.png) は1区画が25×19ピクセルです。素材を差し替えるときは `drawBlock` が参照する配置を確認し、読み込みURLの `?v=` に続く日付を更新してください。
- ドットフォントは [PixelMplus](https://github.com/itouhiro/PixelMplus) をjsDelivrから読み込みます。サイズ10ではPixelMplus10、12以上ではPixelMplus12を使います。更新時は `FONT_URL` のコミットと、`FONT_INTEGRITY` の各ファイルのSHA-256を合わせて更新してください。読み込みに失敗した場合や未収録の文字には端末のフォントを使います。

## 作者欄のロゴ

[X](https://about.x.com/ja/who-we-are/brand-toolkit)、[Bluesky](https://bsky.social/about/support/icons)、[GitHub](https://brand.github.com/foundations/logo) のロゴの権利は各社に帰属します。

## ローカルでの確認

PNGの保存まで試すには、リポジトリのルートで次のコマンドを実行し、[ローカルのページ](http://127.0.0.1:8000/) を開きます。

```sh
python -m http.server 8000 --bind 127.0.0.1
```

コードの確認には `npm ci` の後に `npm test` を実行します。`npm run lint` はJavaScriptとCSSの自動修正・整形を含むので、実行後に差分を確認してください。
`npm run lint:check` はファイルを書き換えずに検査します。GitHub Pages には、整形チェックを含む検査に合格したコミットだけを公開します。

公開版のヘッダーには、配信用のHTMLを生成した日付を日本時間で表示します。日付にマウスを合わせるかタップすると、時刻も確認できます。ローカル版は `LOCAL` と表示します。
