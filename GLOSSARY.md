# Todo

シンプルなやること管理アプリ。Hono + Cloudflare Workers上で動作する。

## Language

**Todo**:
タイトルを持つ1件のやること。
_Avoid_: タスク、アイテム

**List**:
Todoを保存する入れ物。初回ログイン後に自動作成されるデフォルトのListはisDefaultがTrueになる。
_Avoid_: リスト以外の入れ物の呼称

**Position**:
TodoおよびListの並び順を表す文字列キー。fractional-indexingで生成し、辞書順で整列する。
_Avoid_: 順番
