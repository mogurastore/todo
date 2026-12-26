import { Script } from "vite-ssr-components/hono";
import type { List } from "../lib/lists";
import type { ReturnTo } from "../lib/request";
import type { Todo } from "../lib/todos";
import { SiteHeader } from "./layout";

export function TodoSimpleEditPage({
  todo,
  returnTo,
  lists,
}: {
  todo: Todo;
  returnTo: ReturnTo;
  lists: List[];
}) {
  const currentListId = String(todo.listId);
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <h3>簡易編集</h3>
        <label>
          タイトル
          <input
            type="text"
            name="title"
            aria-label="Todoのタイトル"
            value={todo.title}
            hx-post={`/todos/${todo.id}/edit`}
            hx-trigger="blur changed"
            hx-swap="none"
          />
        </label>
        <label>
          所属リスト
          <select
            name="listId"
            aria-label="所属リスト"
            hx-post={`/todos/${todo.id}/edit`}
            hx-trigger="change"
            hx-swap="none"
          >
            {lists.map((list) => (
              <option
                key={list.id}
                value={String(list.id)}
                selected={currentListId === String(list.id)}
              >
                {list.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          メモ
          <textarea
            name="memo"
            aria-label="メモ"
            hx-post={`/todos/${todo.id}/edit`}
            hx-trigger="blur changed"
            hx-swap="none"
          >
            {todo.memo ?? ""}
          </textarea>
        </label>
        <button
          type="button"
          commandfor="delete-dialog"
          command="show-modal"
          class="secondary"
        >
          削除
        </button>
        <dialog id="delete-dialog" closedby="any">
          <article>
            <p>「{todo.title}」を削除しますか？</p>
            <form
              method="post"
              action={`/todos/${todo.id}/delete?returnTo=${encodeURIComponent(returnTo)}`}
            >
              <div class="grid">
                <button
                  type="submit"
                  value="cancel"
                  formmethod="dialog"
                  class="secondary outline"
                >
                  キャンセル
                </button>
                <button type="submit" class="secondary">
                  削除する
                </button>
              </div>
            </form>
          </article>
        </dialog>
        <p>
          <a href={returnTo}>戻る</a>
        </p>
        <Script src="/src/client.ts" />
      </main>
    </>
  );
}
