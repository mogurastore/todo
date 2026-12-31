import type { List } from "../lib/lists";
import type { ReturnTo } from "../lib/request";
import type { Subtask } from "../lib/subtasks";
import type { Todo } from "../lib/todos";
import { SiteHeader } from "./layout";

export function TodoSimpleEditSubtaskList({
  todoId,
  subtasks,
}: {
  todoId: number;
  subtasks: Subtask[];
}) {
  return (
    <ul class="todo-list" id="subtask-list">
      {subtasks.map((subtask) => (
        <li
          key={subtask.id}
          class={`todo-item${subtask.isDone ? " todo-done" : ""}`}
        >
          <input
            type="checkbox"
            checked={subtask.isDone}
            aria-label={
              subtask.isDone
                ? `${subtask.title}を未完了に戻す`
                : `${subtask.title}を完了にする`
            }
            hx-post={`/todos/${todoId}/subtasks/${subtask.id}/toggle`}
            hx-trigger="change"
            hx-target="#subtask-list"
            hx-swap="outerHTML"
          />
          <span class="todo-title">{subtask.title}</span>
        </li>
      ))}
    </ul>
  );
}

export function TodoSimpleEditPage({
  todo,
  subtasks,
  returnTo,
  lists,
}: {
  todo: Todo;
  subtasks: Subtask[];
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
        {subtasks.length > 0 ? (
          <fieldset>
            <legend>サブタスク</legend>
            <TodoSimpleEditSubtaskList todoId={todo.id} subtasks={subtasks} />
          </fieldset>
        ) : null}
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
      </main>
    </>
  );
}
