# Test conventions

テストを書く・変更するときに従う規約。テストファイルは seam（テストが横切る境界）で分ける。

## Seam

seam は公開 interface の境界。3つに分け、describe 名で表す。

- **lib seam**: lib 関数の入出力。純粋なもの（DB・HTTP を使わない検証）と DB を触るものに分かれる。describe 名は関数名を軸にする（`validateTodoForm dueDate` のように aspect を続けてもよい）。純粋なものは `src/lib/<module>.pure.test.ts`、DB を触るものは `src/lib/<module>.test.ts`
- **HTTP seam（画面）**: Hono app へのリクエスト。GET の表示と POST の状態遷移は同一 seam とし、describe 名は `METHOD path` 形式にする。ファイルは `src/routes/<feature>-route.test.ts`
- **HTTP seam（MCP）**: `/mcp` への JSON-RPC。describe 名はツール名やフロー名にする。ファイルは `src/routes/mcp-*.test.ts`

ネストした describe は前提条件のグループ名にしてよい（例: `with D1 session`）。`METHOD path` 形式はトップレベルの describe に適用する。

テストヘルパーは `src/test/` の共有ヘルパーを使う。ファイルごとにローカルコピーを作らない。

## 変更手順

- 一括変換・ファイル移設を行うときは、変換バッチごとに型検査と対象ファイルのテストを実行する。全件実行は最後に1回行う
- 新しい用語や seam の定義を規約に書く前に、関連するスキルの定義とリポジトリ全体の使用例を突き合わせ、出典を確認する

## 共有ヘルパー（src/test/）

- `session.ts`: `createTestSession`（セッションクッキー発行）、`createUserSession(name)`（クッキー＋email＋userId を返す）、`createListWithUser(name?)`（ユーザー作成＋デフォルトList作成）
- `request.ts`: `formBody`、`getDashboard`、`createTodoId`、`createListId`、`todoIdsInList`、`todoIdByTitle`、`setFocusDate`
- `mcp.ts`: `makePkce`、`installCimdFetchStub(config)`（CIMD スタブの設置）、`createMcpTestClient({ clientId, clientName, redirectUri })`（`getAccessToken`、`mcpCall`、`mcpTool` を返す）

検証対象そのものである手順（例: MCP 認可フローの authorize/consent/token の流れ）はテストファイル内にローカルで書いてよい。
