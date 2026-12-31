# Test conventions

テストを書く・変更するときに従う規約。テストファイルは seam（テストが横切る境界）で分ける。

## Seam

seam は公開 interface の境界。3つに分け、describe 名で表す。

- **lib seam**: lib 関数の入出力。純粋なもの（DB・HTTP を使わない検証）と DB を触るものに分かれる。describe 名は関数名を軸にする（`validateTodoForm dueDate` のように aspect を続けてもよい）。純粋なものは `src/lib/<module>.pure.test.ts`、DB を触るものは `src/lib/<module>.test.ts`
- **HTTP seam（画面）**: Hono app へのリクエスト。GET の表示と POST の状態遷移は同一 seam とし、describe 名は `METHOD path` 形式にする。ファイルは `src/routes/<feature>-route.test.ts`
- **HTTP seam（MCP）**: `/mcp` への JSON-RPC。describe 名はツール名やフロー名にする。ファイルは `src/routes/mcp-*.test.ts`

ネストした describe は前提条件のグループ名にしてよい（例: `with D1 session`）。`METHOD path` 形式はトップレベルの describe に適用する。

テストヘルパーは `src/test/` の共有ヘルパーを使う。ファイルごとにローカルコピーを作らない。

### 分岐の担当 seam

- 分岐は実装する seam で検証する。
- 担当は横切る interface で決める。
- lib の分岐は lib seam、HTTP 境界の変換は HTTP seam で検証する。
- HTTP テストでは変換結果を代表入力で確認する。
- 代表入力は境界値ではなく典型ケースでよい。
- `src/lib/request.ts` は画面 HTTP seam、`src/lib/mcp.ts` は MCP HTTP seam として扱う。

## 命名

- `describe` / `it` の名前は英語で書く。日本語の説明文にしない。

## 変更手順

- 一括変換・ファイル移設を行うときは、変換バッチごとに型検査と対象ファイルのテストを実行する。全件実行は最後に1回行う
- 新しい用語や seam の定義を規約に書く前に、関連するスキルの定義とリポジトリ全体の使用例を突き合わせ、出典を確認する

## 共有ヘルパー（src/test/）

一覧は `src/test/session.ts`、`src/test/request.ts`、`src/test/mcp.ts` の export を参照する。

検証対象そのものである手順（例: MCP 認可フローの authorize/consent/token の流れ）はテストファイル内にローカルで書いてよい。
