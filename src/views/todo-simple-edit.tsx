import type { List } from "../lib/lists";
import type { ReturnTo } from "../lib/request";
import { SUBTASK_TITLE_MAX_LENGTH, type Subtask } from "../lib/subtasks";
import { type Todo, todayDateString } from "../lib/todos";
import { SiteHeader } from "./layout";
import { doneToggleAriaLabel } from "./todo-list";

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
            aria-label={doneToggleAriaLabel(subtask.title, subtask.isDone)}
            hx-post={`/todos/${todoId}/subtasks/${subtask.id}/toggle`}
            hx-trigger="change"
            hx-target="#subtask-list"
            hx-swap="outerHTML"
          />
          <input
            type="text"
            name="title"
            class="todo-title"
            aria-label={`サブタスクのタイトル「${subtask.title}」`}
            value={subtask.title}
            required
            pattern=".*\S.*"
            maxlength={SUBTASK_TITLE_MAX_LENGTH}
            hx-post={`/todos/${todoId}/subtasks/${subtask.id}/title`}
            hx-trigger="blur changed"
            hx-swap="none"
          />
          <button
            type="button"
            class="todo-subtask-delete"
            aria-label={`サブタスク「${subtask.title}」を削除`}
            hx-post={`/todos/${todoId}/subtasks/${subtask.id}/delete`}
            hx-target="#subtask-list"
            hx-swap="outerHTML"
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

export function TodoSimpleEditSubtaskSection({
  todoId,
  subtasks,
  subtaskError,
  subtaskTitleValue,
}: {
  todoId: number;
  subtasks: Subtask[];
  subtaskError?: string;
  subtaskTitleValue?: string;
}) {
  return (
    <div id="subtask-section">
      {subtaskError ? <p role="alert">{subtaskError}</p> : null}
      <form
        hx-post={`/todos/${todoId}/subtasks`}
        hx-target="#subtask-section"
        hx-swap="outerHTML"
      >
        <fieldset class="todo-form-group">
          <input
            type="text"
            name="title"
            aria-label="サブタスクのタイトル"
            placeholder="サブタスクを追加"
            required
            pattern=".*\S.*"
            value={subtaskTitleValue ?? ""}
          />
          <button type="submit" class="todo-add">
            追加
          </button>
        </fieldset>
      </form>
      <TodoSimpleEditSubtaskList todoId={todoId} subtasks={subtasks} />
    </div>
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
  const isTodayChecked = todo.focusDate === todayDateString(new Date());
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
          <input
            type="hidden"
            id="is-today-hidden"
            name="isToday"
            value="false"
          />
          <input
            type="checkbox"
            name="isToday"
            value="true"
            aria-label="今日の予定"
            checked={isTodayChecked}
            hx-post={`/todos/${todo.id}/edit`}
            hx-trigger="change"
            hx-swap="none"
            hx-include="#is-today-hidden"
          />
          今日の予定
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
        <fieldset>
          <legend>サブタスク</legend>
          <TodoSimpleEditSubtaskSection todoId={todo.id} subtasks={subtasks} />
        </fieldset>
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
