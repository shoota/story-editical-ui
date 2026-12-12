# Story Editor アドオン 検討・設計

対象は Storybook 11.0.1（2026-12-01 リリース）と React + Vite。

## 1. 結論

MVP の機能はすべて Storybook のアドオン機構で実装でき、PoC で動作を確認した。
続けて、優先度の高い追加機能として文言の編集とスタイルの変更を実装した（§3.7）。

| 機能 | 方式 | 主な制約 |
| --- | --- | --- |
| Story を複製して追加 | dev server で Story ファイルを AST 編集し、末尾に export を追加 | CSF2 形式と `function` 宣言の Story は対象外 |
| canvas 上での直接編集 | 編集モードで要素を選び、つまみのドラッグで大きさを変え、ダブルクリックで文言をその場で編集する（§3.8） | 並べ替えと margin / padding のドラッグは未実装 |
| レイヤー | preview の DOM を深さ付きの一覧にして、選択・ホバー・非表示の要素の復元に使う | 上限 300 要素。portal は含めない |
| 元に戻す・やり直す | manager が操作ごとに履歴を持つ（ボタン、Cmd/Ctrl+Z、Delete キー） | 履歴はリロードで消える |
| 要素の削除 | Story 単位の非破壊な上書き（`display: none`） | ソースの JSX は消えない |
| 要素の余白変更 | 同上（margin / padding / gap） | 同上 |
| 文言の編集 | 同上（テキストノードの値だけを書き換える） | 子要素を持たない要素のみ。`input` の value / placeholder や `alt` は対象外 |
| スタイルの変更 | 同上（レイアウト、サイズ、文字、背景・枠、効果の専用入力欄と、任意の CSS の追加） | 余白と同じく、ソースは変わらない。`--*` とベンダー接頭辞は不可 |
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

### 3.7 文言の編集とスタイルの変更

どちらも §3.1 と同じ Story 単位の上書きで、`ElementOverride` に `text` / `textFrom` と `style` のキーを足した。

```ts
{
  selector: '> article:nth-of-type(1) > header:nth-of-type(1) > div:nth-of-type(2) > h2:nth-of-type(1)',
  tag: 'h2',
  text: '新メンバー',
  textFrom: '山田 花子',
  style: { color: '#c92a2a', fontSize: '28px', fontWeight: '700' },
}
```

**スタイル**

- `style` は camelCase のプロパティ名から値への辞書。`shared/protocol.ts` の表（`STYLE_PROPERTY_DEFS`）にあるプロパティは専用の入力欄・候補・単位の補完（数値だけなら px）を受ける。表にないプロパティも「CSS を追加」で書ける。表の既存のキーは変えない。
- 表の種別で値の扱いを分ける。`length` は単位のない数値を px とみなし、`opacity`・`font-weight`・`line-height` の数値はそのまま使う（すべて px にすると無効な値になり、黙って捨てられる）。
- **名前と値の検査は `shared/overrides.ts` の `styleEntries` 1 か所で行い、manager・preview・dev server・プロンプトが同じ基準を使う。**
  - 名前: camelCase の英字だけ（`/^[a-z][a-zA-Z]*$/`）。`--*`（カスタムプロパティ）と `-webkit-` などのベンダー接頭辞は受け付けない。
  - 値: 200 文字以下。`; { } < > \ @` とコメント（`/* */`）を含まない。値の中で呼べる関数は許可リスト（色、`calc` などの数式、グラデーション、transform、filter、`var`）だけで、`url()`・`image-set()`・`expression()` など外部を読み込むものは呼べない。拒否リストでなく許可リストにしたのは、`url/**/(` やエスケープのような抜け道を残さないため。
  - 上に加えて、manager は `CSS.supports` で通る値だけを下書きに入れる（入力途中の `#c9` などは保存しない）。preview も適用前に同じ確認をする。
- 閉じた一覧だった以前の方式（保存できるのは表のプロパティだけ）から、開いた方式（名前と値の形式で絞る）に変えた。表にないプロパティの値は、単位の補完を受けない。

**文言**

- `Text.data` だけを書き換える。React が持っているノードを置き換えないので、再描画や unmount を壊さない。元の文字列は覚えておき、上書きを取り消すと戻す。
- 編集できるのは、子要素を持たず文字列だけを持つ要素。文字列が複数のノードに分かれている場合（`Hi, {name}!`）は、先頭のノードに全文を入れ、残りを空にする。
- **元の文言との照合:** 上書きは、要素の元の文言が `textFrom` と一致するときだけ適用する。セレクタが別の要素を指すようになった場合や、args の変更で元の文言が変わった場合に、別の文章を上書きしないため。適用しないときはパネルに警告を出す（スタイルの上書きは引き続き適用する）。
- パネルが扱う「元の文言」は、上書き中でも上書き前の文言。agent へのプロンプトには「元の文言 → 新しい文言」を書く。描画された HTML と要素名の抜粋は編集後の文言を含むため、そのことも添える。
- **args との関係:** 画面の文言の多くは args から来る。上書きは args を書き換えない。React が同じ Text ノードの値を変えると、元の文言が変わったとみなして上書きを外し、警告を出す（`nodeValue` の直接の書き換えで確認した。実際の Controls での確認は未実施）。「上書きではなく args に書き込む」方式は、次に決めること（§8）。
- play 関数がテキストで要素を探す Story では、編集後の文言が見える。

### 3.8 canvas 上での直接編集（編集モード）

2026-12-12 に、方針を「Figma や Chrome DevTools のように、画面上で直接操作して HTML の見た目を編集し、保存する」に定めた。コンポーネントの実装（args や Props）に関わる部分は別の機能として切り出す（§8）。AI agent 連携は拡張しない。

**編集モード**

- ツールバーの「✎ 編集」（パネルのボタンも同じ）で入る。常時オンで、Esc で選択解除 → もう一度 Esc で終了する。オフにすると Story のボタンがまた押せる。
- オン中は preview が window の capture 段階で `pointerdown` / `mousedown` / `mouseup` / `click` / `contextmenu` を止め、`pointerup` で選択する（disabled な要素は `click` が出ないため）。編集用の UI（`data-se-ui`）への操作は止めない。
- 別の Story に切り替えたとき、docs 表示になったときはオフに戻る。同じ Story の再描画（保存に伴う HMR を含む）ではオフに戻らない。比較ペインには manager の channel が届かないので、編集モードにならない。
- preview だけがリロードされたとき、manager は `previewInitialized` で編集モードと選択を初期状態に戻す。preview は、状態が変わらない切り替えの要求にも現在の状態を返し、表示のずれを直せるようにする。
- つまみは編集モード中だけ出る。ポインターが preview の外に出たら、ホバーの枠は消える。

**preview が守ること**

- Story の要素に、属性・インライン style・子要素を書かない。ホバー・選択・つまみ・ラベルは `<html>` の直下（body の外）に置く。
- ドラッグ中の見た目は、2 つ目の `<style>`（`live`）の一時的なルールで出し、確定したら manager に 1 回だけ通知する。`live` は確定した編集が下書きとして届いたとき（`storage` イベント）に外す。届かなかった場合は 1.5 秒で外す。
- 文言のその場編集は、要素の上に重ねた `<textarea>` で行う。React が持つ要素に `contenteditable` は付けない。編集中は要素自身の文字を `live` で透明にして、入力欄が同じ書式で重なる。Enter か別の要素のクリックで確定、Esc で取り消し。空白だけの文言は上書きとして扱わない（取り消しと同じ）。
- インライン要素（`display: inline`）は width / height が効かないので、リサイズのときに `display: inline-block` を一緒に書く。
- 操作中（ドラッグ、文言の編集中）は、選択情報とレイヤーツリーの送信を止める。

**manager が書き手を 1 つにする**

- 下書きを書くのは manager だけ。パネルの入力も canvas 上の操作も、`store.ts` の `editElement` を通る（preview は `COMMIT_EDIT` で「要素・変更内容」を送るだけ）。
- 履歴は Story ごとに「操作前の編集内容」のスタックで持つ。1 回のドラッグ・1 回の文言の確定が 1 ステップ。同じ項目の入力が 1 秒以内に続く間は 1 ステップにまとめる。変更がない操作は積まない。保存済みと同じ内容に戻ったら下書きを持たない。
- 保存したあとに元に戻すと、保存前の状態が未保存の下書きとして現れ、もう一度保存すると保存した変更が取り消される。リロードで履歴は消える。
- 「未保存分を破棄」も履歴に積むので、元に戻せる。未保存の編集を複製先に移したときは、元の Story の履歴を消す（意味を失うため）。
- キー操作: Cmd/Ctrl+Z（元に戻す）、Cmd/Ctrl+Shift+Z か Ctrl+Y（やり直す）、Delete / Backspace（選択中の要素を削除）。フォーカスが preview にあるときも manager にあるときも効く。manager では入力欄の中を除く（入力欄の元に戻すを優先する）。

**レイヤー**

- preview が story の DOM を深さ付きの一覧にして manager に送る（変化があったときだけ。上限 300 要素）。行のクリックで選択、ホバーで canvas に枠が出る。`display: none` の要素は薄く表示し、選択して「削除を取り消す」で戻せる。

**インスペクタ**

- レイアウト（display、flex の向き・折り返し・揃え、gap、position）、サイズ（幅・高さと最小・最大）、margin、padding、文字、背景・枠、効果（不透明度、影、overflow）の入力欄と、「CSS を追加」。flex の項目は flex / grid のコンテナにだけ出す。長さと数値の入力は ↑↓キーで増減できる（Shift で 10 倍、Alt で 1/10）。

## 4. AI agent

- 既定のコマンドは `claude --print`。使えるツールは `Read,Edit,Write,Glob,Grep` に限り、MCP は読み込まない。
- プロンプトは stdin で渡し、Story、選択要素の JSX 位置と HTML、GUI で行った編集、指示、ルールを含める。
- 同時実行は 1 件。中止でき、10 分でタイムアウトする。
- `options.agent.command` で別の CLI に差し替えられる（stdin でプロンプトを受け取るもの）。

## 5. セキュリティ

- ファイル操作と agent は `storybook dev` でのみ動く。
- WebSocket は Storybook 本体の token と origin の検証を通る（別 origin は 403、token なしは 401 を確認）。
- agent はアドオンの既定では無効で、`.storybook/main.ts` で有効にした場合だけ動く。`examples/react-vite` も既定は無効で、環境変数 `STORY_EDITOR_AGENT=claude` を付けたときだけ有効になる。
- Story ファイル操作は、symlink を解決したうえでプロジェクト内の `*.stories.*` に限る。

残るリスク:

- dev server の画面を開ける人は agent を実行できる。`--host 127.0.0.1` で起動すること。
- preview で動くコードも同じ channel にイベントを送れる。信頼できないコードを表示する Storybook では agent を無効にする。
- agent の実行には、利用者の Claude Code の設定（hooks や許可ルール）が適用される。

## 6. 検証結果

環境: macOS、Node.js 26.14.0、npm 11.21.3、Storybook 11.0.1、Vite 8.4.1、React 19.3.1。

| 確認内容 | 方法 | 結果 |
| --- | --- | --- |
| 型チェック、単体テスト 45 件 | `npm run typecheck`, `npm test` | 成功 |
| 複製（args 保持、未使用名の提案、使用済み名の拒否） | ブラウザ操作 | 成功 |
| 削除、余白変更、保存、リロード後の再現、元の Story が不変 | ブラウザ操作 | 成功 |
| 下書き付きの複製、上書きの取り消しと保存、下書きの破棄 | ブラウザ操作 | 成功 |
| 左右比較、下書きの反映、スクロール同期 | ブラウザ操作 | 成功 |
| 選択中のクリック抑止、Esc で中止、構造不一致の警告 | ブラウザ操作 | 成功 |
| agent の実行、ログ表示、中止、下書きの復元、プロンプトのコピー | ブラウザ操作（agent はスタブ） | 成功 |
| 保存済みの上書きが static build でも適用される（文言・スタイルの追加前） | `storybook build` | 成功 |
| 文言の編集、スタイルの変更（色・サイズ・太さ・不透明度）、色の選択、取り消し | ブラウザ操作 | 成功 |
| 入力途中の値が下書きに入らない、文言だけ・不透明度だけの編集でも保存後に「未保存」が消える | ブラウザ操作 | 成功 |
| リロード後の再現、Story の切り替え（エラーなし）、元の Story が不変、左右比較 | ブラウザ操作 | 成功 |
| 元の文言が変わったときの停止と復帰、複数の文字列に分かれた要素、子要素を持つ要素の案内 | ノードの値を直接書き換える、DOM に要素を足す | 成功 |

2026-12-12 の canvas 上の直接編集（§3.8）。ブラウザ操作は `e2e/flows/` のスクリプトで、再実行できる（Playwright MCP の `browser_run_code_unsafe` に `filename` で渡す）。

| 確認内容 | スクリプト | 結果 |
| --- | --- | --- |
| 編集モードのオン・オフ、オン中は Story のクリックが止まりオフで戻る、ホバーのラベル、クリックで選択 | `01-edit-resize.js` | 成功 |
| つまみのドラッグでリサイズ（確定は 1 回、要素の属性・インライン style は書かない、live が外れる） | 同上 | 成功 |
| 元に戻す・やり直す（ボタン、Cmd/Ctrl+Z、Ctrl+Y。フォーカスが manager でも preview でも）、1 回のドラッグが 1 ステップ | 同上 | 成功 |
| Delete で削除し Undo で戻る、Esc で選択解除 → 編集モード終了、Story の切り替えで編集モードが切れる | 同上 | 成功 |
| インライン要素（`display: inline`）のリサイズが inline-block になり、大きさが変わる。選択中の要素にホバー枠が重ならない | `02-inline-resize.js` | 成功 |
| レイヤーの一覧、ホバーで canvas に枠、クリックで選択 | `03-text-layers-css.js` | 成功 |
| 文言のその場編集（Enter で確定、Esc で取り消し、別の要素のクリックで確定、Storybook のショートカット文字を入力しても URL が変わらない） | 同上 | 成功 |
| 削除 → レイヤーで「非表示」と分かる → 選択して元に戻す | 同上 | 成功 |
| 自由な CSS の追加・削除、`url()` と `--*` の拒否、flex の項目はコンテナにだけ出る | 同上 | 成功 |
| flex-direction の変更、無効な値の表示、↑↓キーの増減、影（関数を含む値）、`url()` を含む値の拒否 | `05-inspector.js` | 成功 |
| 複製（canvas 上の未保存の編集を引き継ぐ）、保存、リロード後の再現（履歴は空）、元の Story が不変、左右比較（比較ペインは編集モードにならない） | `04-save-reload-compare.js` | 成功 |
| 保存してもリロードせず編集を続けられる（HMR 後も編集モードのまま）、保存後の Undo / Redo、「未保存分を破棄」の Undo | `06-save-continue-sync.js` | 成功 |
| 比較を開いて閉じてもレイヤーが今の Story のまま、preview だけのリロード後に manager の表示が初期化される、編集モードを切るとつまみが消える、ホバー枠がパネルへ出ると消える | 同上 | 成功 |
| 静的ビルド（`storybook build`）が通る | `npm run build-storybook -w example-react-vite` | 成功 |

未検証:

- 実際の `claude` による実行。意図せず 1 回だけ実行された結果、`acceptEdits` と `--permission-prompts none` の組み合わせで Edit が通ることは確認した（2026-12-03）。次の 2 点は未確認
  - 実際の `stream-json` の出力がログに正しく整形されるか（テストは手書きの JSON を使用）
  - 実行が完了として表示されるか
- 実際の Controls による args の更新と文言の上書きの組み合わせ（React の更新と同じ操作である `nodeValue` の書き換えで代用した）
- docs ページでの編集モード（パネルとツールバーは story 表示のときだけ出るため、操作できない構成）。ビルドしたものでの編集（編集は dev server 前提）
- 実際の Controls による args の更新とレイヤーツリー・文言のその場編集の組み合わせ
- Safari / Firefox（確認は Chromium のみ）
- 既存プロジェクトへの導入、monorepo の別パッケージにある Story
- webpack builder、React 以外の renderer、Storybook 10 以前
- docs ページ、portal（モーダルなど）内の要素、ダークテーマ
- JSX 位置のクリックでエディタを開く操作

## 7. 既知の制約

- ビルド工程がなく TypeScript ソースを直接公開している。配布には build の追加が必要。
- 未知の prop を受け付けないレンダラー（react-three-fiber など）を使う場合は `sourceStamp: false` を指定する。
- 「編集内容をソースに反映」後、保存済みの上書きの削除は agent に任せている。残った場合はパネルから取り消す。
- 文言は、子要素を持たない要素だけ編集できる。`input` の value / placeholder、`alt`、疑似要素の文字列は対象外。
- 文言の上限は 2000 文字。長すぎる場合は切り詰めずに拒否する。空にした文言は、上書きの取り消しとして扱う。
- リサイズのつまみは右・下・右下の 3 つ。左・上の辺は、通常のフローでは見た目が動かないため付けていない。
- リサイズは `width` / `height` を px で書く（`%` や `auto` には戻らない）。取り消すときは、入力欄を空にするか元に戻す。
- 要素の並べ替え、margin / padding のドラッグ、複数選択、位置の移動（`position` を使ったドラッグ配置）は未実装。
- レイヤーは story の root 配下だけ（portal は含めない）。上限は 300 要素。
- 履歴はリロードで消える。保存済みの内容を超えてさかのぼれない。
- 編集モード中は、story 内のキー操作（Tab でのフォーカス移動後の Enter など）は止めていない。

## 8. 次の機能：args・Props への反映（別機能として切り出す）

2026-12-12 の方針で、コンポーネントの実装に関わる部分は、この編集機能と切り離した別の機能にする。AI agent に任せることもできるので、このアドオンで支える必要性は高くない。

**境界**

- この編集機能の出力は「Story に保存した上書き」（`parameters.storyEditor.overrides`）と、その中の `source`（JSX の位置）・`textFrom`（元の文言）・`style`。別機能はこれを入力にする。
- 別機能は、上書きを読んで args・Props・コンポーネントのソースに落とし込み、落とし込んだ上書きを外す。編集機能は、その過程を知らなくてよい。
- 既存の「編集内容をソースに反映」（agent）は、その最初の形として残してある。

**決めること**

- 文言の上書きを、画面の文言が args と完全に一致するときは args に書き込む方式にするか（一致しない場合は上書きのまま）。
- スタイルの変更を、className・CSS ファイル・インライン style・デザイントークンのどこに書くか。
- args の編集（Controls の値を Story に保存する）。

**その他の候補**

1. 要素の並べ替え（flex / grid の中は CSS `order`）、margin / padding のドラッグ、位置の移動
2. 要素の追加、Story の名前変更・削除
3. 要素の特定の安定化（JSX の位置を使った照合の強化）
4. 比較の拡張（重ね合わせ、差分の強調、args の引き継ぎ）
5. デザイントークンからの値の選択
6. 配布の整備（build、導入手順、対応する Storybook のバージョン方針）

## 9. 編集機能の完了条件（2026-12-12 の `/goal`）

方針: Figma や Chrome DevTools のように、画面上で直接操作して HTML の見た目を編集し、保存できるようにする。args 化・Props 化は別の機能として切り出し、ここには含めない。AI agent 連携は拡張しない。

ブラウザで確認できた項目にだけ ✓ を付ける（確認の内容は §6、スクリプトは `e2e/flows/`）。

- [x] 編集モードを常時オンにでき、オフにすると Story のボタンがまた押せる
- [x] クリックで選択でき、ホバー中の要素に名前と大きさのラベルが出る
- [x] レイヤー（DOM のツリー）から選択・ホバーでき、非表示の要素も選択して元に戻せる
- [x] ダブルクリックで文言をその場で編集できる
- [x] ドラッグでリサイズできる（インライン要素でも何も起きないことがない）
- [x] インスペクタで、レイアウト（flex / grid）・サイズ・余白・文字・背景・枠・効果を編集できる
- [x] 自由な CSS を追加できる（DevTools の「プロパティを追加」）
- [x] Undo / Redo と Delete キーが使え、1 回の操作が 1 ステップになる
- [x] 保存 → リロード → 左右比較が、これまでどおり動く
- [ ] （余裕があれば）flex / grid の中での並べ替え（CSS `order`）、margin / padding のドラッグ … 未実装（§7）
