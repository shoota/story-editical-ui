# story-editical-ui

Storybook の Story を GUI から編集するアドオン `storybook-addon-story-editor` の PoC。
設計と検証結果は [docs/design.md](docs/design.md) を参照。

## 動かす

```sh
npm install
npm run storybook   # http://127.0.0.1:6006
npm test
npm run typecheck
```

動作確認した環境は Node.js 26.14.0 と npm 11.21.3。

## 使い方

画面下の **Story Editor** パネルを開く。

| やりたいこと | 操作 |
| --- | --- |
| Story を複製する | 「Story を複製」で export 名を確認して「複製して追加」 |
| 画面上で編集する | ツールバーの「✎ 編集」で編集モードに入り、preview の要素をクリックして選ぶ（Esc で選択解除、もう一度で終了） |
| 大きさを変える | 選択した要素の右・下・右下のつまみをドラッグ |
| 文言を変える | 要素をダブルクリックしてその場で編集（Enter で確定、Esc で取り消し）。パネルの「文言」でも可（子要素を持たない要素のみ） |
| 要素を選びにくいとき | パネルの「レイヤー」から選ぶ。非表示にした要素もここから選んで戻せる |
| 要素を削除する | 要素を選んで Delete キー、またはパネルの「要素を削除」 |
| 元に戻す・やり直す | パネルのボタン、または Cmd/Ctrl+Z、Cmd/Ctrl+Shift+Z |
| レイアウト・色・サイズ・余白を変える | パネルの「プロパティ」に入力（長さは数値のみなら px、色は色ボタンでも選べる、↑↓キーで増減）。表にないプロパティは「CSS を追加」 |
| 編集を保存する | 「この Story に保存」（Story ファイルの `parameters.storyEditor` に書き込む） |
| AI に頼む | 指示を書いて「実行」。要素を選んでいればその位置も渡る |
| 編集をソースに反映する | 「編集内容をソースに反映」 |
| 2 つの Story を比べる | ツールバーの「左右比較」 |

削除・文言・スタイル・余白・大きさの変更は、その Story だけに効くプレビュー上の上書きで、コンポーネントのソースは変わらない。
args や Props、コンポーネントのソースへの反映は、別の機能として切り出す予定（[docs/design.md](docs/design.md) の 8）。
文言の上書きは、元の文言が変わると適用されなくなる（詳しくは [docs/design.md](docs/design.md) の 3.7）。

## 設定

```ts
// .storybook/main.ts
addons: [
  {
    name: 'storybook-addon-story-editor',
    options: {
      // 既定は無効。true で Claude Code（`claude` コマンド）を使う
      agent: true,
      // 別の CLI を使う場合: { command: 'my-agent', args: [], timeoutMs: 600000 }
      // JSX 位置の埋め込みを止める場合
      // sourceStamp: false,
    },
  },
],
```

> **注意**: `agent` を有効にすると、dev server の画面を開ける人がファイルを書き換える agent を実行できる。
> `storybook dev --host 127.0.0.1` で起動すること。サンプルは既定で無効で、
> `STORY_EDITOR_AGENT=claude npm run storybook` のように環境変数を付けたときだけ有効になる。
> 有効にすると、パネルの「実行」でファイル編集を確認なしで許可した `claude` が起動する。

## 構成

```
packages/addon/      アドオン本体（manager / preview / preset）とテスト
examples/react-vite/ 動作確認用の Storybook
docs/design.md       検討・設計と検証結果
e2e/flows/           ブラウザ操作の確認スクリプト（Playwright MCP の `browser_run_code_unsafe` 用）
```
