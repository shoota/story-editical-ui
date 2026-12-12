# Story Editor アドオン 検討・設計

対象は Storybook 11.0.1（2026-12-01 リリース）と React + Vite。

## 1. 結論

MVP の機能はすべて Storybook のアドオン機構で実装でき、PoC で動作を確認した。

| 機能 | 方式 | 主な制約 |
| --- | --- | --- |
| Story を複製して追加 | dev server で Story ファイルを AST 編集し、末尾に export を追加 | CSF2 形式と `function` 宣言の Story は対象外 |
| 要素の削除 | Story 単位の非破壊な上書き（`display: none`） | ソースの JSX は消えない |
| 要素の余白変更 | 同上（margin / padding / gap） | 同上 |
| AI agent への指示 | 選択要素の JSX 位置などを添えて、dev server がヘッドレス CLI を起動 | 実 agent での編集結果は未検証 |
| Story の左右比較 | manager 上のオーバーレイに preview iframe を 2 つ表示 | Controls で変えた args は引き継がない |

## 2. 構成

```
manager（パネル / 比較ビュー） ── postMessage ──▶ preview（要素ピッカー / 上書きの適用）
        │                                              ▲
        │ WebSocket（server channel）                   │ HMR
        ▼                                              │
dev server preset（Story ファイル編集 / agent 起動） ──▶ ソースファイル
```

| 層 | Storybook の拡張点 | ファイル |
| --- | --- | --- |
| manager | `addons.register`（panel / tool） | `packages/addon/src/manager*` |
| preview | `beforeEach` アノテーション | `packages/addon/src/preview*` |
| server | `experimental_serverChannel`, `viteFinal` | `packages/addon/src/preset.ts`, `node/` |

`experimental_` の付く API に依存しているため、Storybook の更新で壊れる可能性がある。

## 3. 設計判断

### 3.1 削除と余白は「Story 単位の上書き」にする

画面に見える要素の多くは、Story ではなくコンポーネントの JSX に書かれている。
JSX を直接書き換えると同じコンポーネントを使うすべての Story が変わり、
「複製 → 編集 → 元と比較」で差が出なくなる。そのため編集内容は Story に持たせる。

```ts
export const DefaultCopy: Story = {
  args: { /* ... */ },
  parameters: {
    storyEditor: {
      overrides: [
        {
          selector: '> article:nth-of-type(1) > p:nth-of-type(1)',
          tag: 'p',
          label: 'p.card-bio "..."',
          source: 'src/components/ProfileCard.tsx:25:7',
          hidden: true,
        },
      ],
    },
  },
};
```

- 利点: 元の Story に影響しない。`.map()` で生成した要素やライブラリ内の DOM も編集できる。差分としてレビューでき、static build でも再現する。
- 代償: 実装コードは変わらない。ソースへの反映は「編集内容をソースに反映」で agent に依頼する。
- 見送った案: AST で JSX を直接書き換える（上記の理由と、式で組み立てた style などを安全に扱えないため）。

### 3.2 要素の特定

- 適用には、Story のルートからの `nth-of-type` セレクタを使う。CSS として注入するので、React の再描画で消えない。
- 適用前にタグ名と JSX のファイルを照合し、合わなければ適用せずパネルに警告する。
- 同じファイル内で同じタグの兄弟要素が増減すると、別の要素を指す可能性は残る。

### 3.3 JSX の位置

dev server の Vite plugin が、DOM 要素の JSX に `data-se-loc="file:line:column"` を付ける。
React の内部構造には依存しない。パネルからエディタで開く操作と、agent へのプロンプトに使う。
static build には付かない。

### 3.4 Story の複製

組み込みの「Create new story」（`SAVE_STORY_REQUEST`）は、複製時に `args` を空にしてから
渡された値だけを書くため、忠実な複製には使えない。同じ `storybook/internal/csf-tools` を使い、
定義をそのまま複製する。`name` は引き継がず、spread で継承した `parameters` は保つ。

### 3.5 下書き

未保存の編集は `sessionStorage` に置く。本体の preview と比較ペインが `storage` イベントで追従し、
リロードしても残る。保存内容が `parameters` に届いた時点で下書きを消す。

### 3.6 比較ビュー

`iframe.html?id=…` を 2 つ並べる。`data-is-storybook` を付けないことで、manager が本体の preview と
混同しないようにする。その代わり、開くとコンソールに
「not a registered preview iframe」の警告が出る。

## 4. AI agent

- 既定のコマンドは `claude --print`。使えるツールは `Read,Edit,Write,Glob,Grep` に限り、MCP は読み込まない。
- プロンプトは stdin で渡し、Story、選択要素の JSX 位置と HTML、GUI で行った編集、指示、ルールを含める。
- 同時実行は 1 件。中止でき、10 分でタイムアウトする。
- `options.agent.command` で別の CLI に差し替えられる（stdin でプロンプトを受け取るもの）。

## 5. セキュリティ

- ファイル操作と agent は `storybook dev` でのみ動く。
- WebSocket は Storybook 本体の token と origin の検証を通る（別 origin は 403、token なしは 401 を確認）。
- agent はアドオンの既定では無効で、`.storybook/main.ts` で有効にした場合だけ動く。ただし `examples/react-vite` では有効にしてある。
- Story ファイル操作は、symlink を解決したうえでプロジェクト内の `*.stories.*` に限る。

残るリスク:

- dev server の画面を開ける人は agent を実行できる。`--host 127.0.0.1` で起動すること。
- preview で動くコードも同じ channel にイベントを送れる。信頼できないコードを表示する Storybook では agent を無効にする。
- agent の実行には、利用者の Claude Code の設定（hooks や許可ルール）が適用される。

## 6. 検証結果

環境: macOS、Node.js 26.14.0、npm 11.21.3、Storybook 11.0.1、Vite 8.4.1、React 19.3.1。

| 確認内容 | 方法 | 結果 |
| --- | --- | --- |
| 型チェック、単体テスト 16 件 | `npm run typecheck`, `npm test` | 成功 |
| 複製（args 保持、未使用名の提案、使用済み名の拒否） | ブラウザ操作 | 成功 |
| 削除、余白変更、保存、リロード後の再現、元の Story が不変 | ブラウザ操作 | 成功 |
| 下書き付きの複製、上書きの取り消しと保存、下書きの破棄 | ブラウザ操作 | 成功 |
| 左右比較、下書きの反映、スクロール同期 | ブラウザ操作 | 成功 |
| 選択中のクリック抑止、Esc で中止、構造不一致の警告 | ブラウザ操作 | 成功 |
| agent の実行、ログ表示、中止、下書きの復元、プロンプトのコピー | ブラウザ操作（agent はスタブ） | 成功 |
| 保存済みの上書きが static build でも適用される | `storybook build` | 成功 |

未検証:

- 実際の `claude` による実行。確認したのは CLI がフラグを受け付けることまでで、次の 2 点は分かっていない
  - `acceptEdits` と `--permission-prompts none` の組み合わせで Edit / Write が通るか
  - 実際の `stream-json` の出力がログに正しく整形されるか（テストは手書きの JSON を使用）
- 既存プロジェクトへの導入、monorepo の別パッケージにある Story
- webpack builder、React 以外の renderer、Storybook 10 以前
- docs ページ、portal（モーダルなど）内の要素、ダークテーマ
- JSX 位置のクリックでエディタを開く操作

## 7. 既知の制約

- ビルド工程がなく TypeScript ソースを直接公開している。配布には build の追加が必要。
- 未知の prop を受け付けないレンダラー（react-three-fiber など）を使う場合は `sourceStamp: false` を指定する。
- 「編集内容をソースに反映」後、保存済みの上書きの削除は agent に任せている。残った場合はパネルから取り消す。

## 8. 次の候補

1. 実 agent での反映精度の確認と、実行結果の diff 表示・取り消し
2. 余白以外の編集（サイズ、文字、色）と、デザイントークンからの選択
3. 要素の特定の安定化（JSX の位置を使った照合の強化）
4. 比較の拡張（重ね合わせ、差分の強調、args の引き継ぎ）
5. 配布の整備（build、導入手順、対応する Storybook のバージョン方針）
