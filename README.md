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
| 要素を削除する | 「要素を選択」→ preview の要素をクリック →「要素を削除」 |
| 余白を変える | 要素を選択して margin / padding / gap に入力（数値のみなら px） |
| 編集を保存する | 「この Story に保存」（Story ファイルの `parameters.storyEditor` に書き込む） |
| AI に頼む | 指示を書いて「実行」。要素を選んでいればその位置も渡る |
| 編集をソースに反映する | 「編集内容をソースに反映」 |
| 2 つの Story を比べる | ツールバーの「左右比較」 |

削除と余白変更は、その Story だけに効くプレビュー上の上書きで、コンポーネントのソースは変わらない。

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
> `storybook dev --host 127.0.0.1` で起動すること。サンプルは有効にしてある。

## 構成

```
packages/addon/      アドオン本体（manager / preview / preset）とテスト
examples/react-vite/ 動作確認用の Storybook
docs/design.md       検討・設計と検証結果
```
