import { Script } from "vite-ssr-components/hono";
import type { List } from "../lib/lists";
import type { ReturnTo } from "../lib/request";
import type { Subtask, SubtaskBulkRow } from "../lib/subtasks";
import {
  fromWeekdayBitmask,
  RECURRENCE_UNIT_LABELS,
  RECURRENCE_UNITS,
  RECURRENCE_WEEKDAY_LABELS,
  RECURRENCE_WEEKDAYS,
  type Todo,
} from "../lib/todos";
import { SiteHeader } from "./layout";

export function TodoEditPage({
  todo,
  subtasks,
  lists,
  returnTo,
  error,
  titleValue,
  listIdValue,
  memoValue,
  dueDateValue,
  isTodayChecked,
  recurrenceIntervalValue,
  recurrenceUnitValue,
  recurrenceWeekdaysValue,
  subtaskError,
  subtaskRows,
  newSubtaskTitles,
}: {
  todo: Todo;
  subtasks: Subtask[];
  lists: List[];
  returnTo: ReturnTo;
  error?: string;
  titleValue?: string;
  listIdValue?: string;
  memoValue?: string;
  dueDateValue?: string;
  isTodayChecked: boolean;
  recurrenceIntervalValue?: string;
  recurrenceUnitValue?: string;
  recurrenceWeekdaysValue?: string[];
  subtaskError?: string;
  subtaskRows?: SubtaskBulkRow[];
  newSubtaskTitles?: string[];
}) {
  const currentInterval =
    recurrenceIntervalValue ?? todo.recurrenceInterval?.toString() ?? "";
  const currentUnit = recurrenceUnitValue ?? todo.recurrenceUnit ?? "";
  const storedWeekdays =
    fromWeekdayBitmask(todo.recurrenceWeekdays ?? null) ?? [];
  const currentWeekdays = recurrenceWeekdaysValue ?? storedWeekdays.map(String);
  const currentListId = listIdValue ?? String(todo.listId);
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <h3>Todoの編集</h3>
        {error ? <p role="alert">{error}</p> : null}
        <form
          method="post"
          action={`/todos/${todo.id}/full-edit?returnTo=${encodeURIComponent(returnTo)}`}
        >
          <label>
            タイトル
            <input
              type="text"
              name="title"
              aria-label="Todoのタイトル"
              value={titleValue ?? todo.title}
            />
          </label>
          <label>
            所属リスト
            <select name="listId" aria-label="所属リスト">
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
              type="checkbox"
              name="isToday"
              aria-label="今日の予定"
              checked={isTodayChecked}
            />
            今日の予定
          </label>
          <label>
            締め切り日
            <input
              type="date"
              name="dueDate"
              aria-label="締め切り日"
              value={dueDateValue ?? todo.dueDate ?? ""}
            />
          </label>
          <fieldset>
            <legend>繰り返し</legend>
            <div class="grid">
              <label>
                間隔
                <input
                  type="number"
                  name="recurrenceInterval"
                  aria-label="繰り返しの間隔"
                  min="1"
                  max="99"
                  value={currentInterval}
                />
              </label>
              <label>
                単位
                <select
                  name="recurrenceUnit"
                  aria-label="繰り返しの単位"
                  data-recurrence-unit
                >
                  <option value="" selected={currentUnit === ""}>
                    なし
                  </option>
                  {RECURRENCE_UNITS.map((unit) => (
                    <option
                      key={unit}
                      value={unit}
                      selected={currentUnit === unit}
                    >
                      {RECURRENCE_UNIT_LABELS[unit]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <fieldset data-recurrence-weekdays hidden={currentUnit !== "week"}>
              <legend>繰り返し曜日（週のときのみ）</legend>
              {RECURRENCE_WEEKDAYS.map((weekday) => (
                <label key={weekday}>
                  <input
                    type="checkbox"
                    name="recurrenceWeekdays"
                    value={String(weekday)}
                    aria-label={`繰り返し曜日 ${RECURRENCE_WEEKDAY_LABELS[weekday]}`}
                    checked={currentWeekdays.includes(String(weekday))}
                  />
                  {RECURRENCE_WEEKDAY_LABELS[weekday]}
                </label>
              ))}
            </fieldset>
          </fieldset>
          <label>
            メモ
            <textarea name="memo" aria-label="メモ">
              {memoValue ?? todo.memo ?? ""}
            </textarea>
          </label>
          <fieldset>
            <legend>サブタスク</legend>
            {subtaskError ? <p role="alert">{subtaskError}</p> : null}
            <ul class="todo-list" data-subtask-list>
              {subtasks.map((subtask) => {
                const row = subtaskRows?.find((r) => r.id === subtask.id);
                const rowTitle = row?.title ?? subtask.title;
                const rowDone = row?.isDone ?? subtask.isDone;
                const rowDestroy = row?.destroy ?? false;
                return (
                  <li key={subtask.id} class="todo-item">
                    <input
                      type="hidden"
                      name="subtaskId"
                      value={String(subtask.id)}
                    />
                    <fieldset class="todo-form-group">
                      <input
                        type="checkbox"
                        name={`subtaskDone_${subtask.id}`}
                        aria-label="サブタスクの完了"
                        checked={rowDone}
                        value="on"
                      />
                      <input
                        type="text"
                        name={`subtaskTitle_${subtask.id}`}
                        aria-label="サブタスクのタイトル"
                        value={rowTitle}
                      />
                      <label>
                        <input
                          type="checkbox"
                          name={`subtaskDelete_${subtask.id}`}
                          aria-label="サブタスクの削除"
                          checked={rowDestroy}
                          value="on"
                        />
                        削除
                      </label>
                    </fieldset>
                  </li>
                );
              })}
              {(newSubtaskTitles ?? [""]).map((newTitle, index) => (
                <li key={`new-${index}`} class="todo-item" data-new-subtask-row>
                  <fieldset class="todo-form-group">
                    <input
                      type="text"
                      name="newSubtaskTitle"
                      placeholder="サブタスクを追加"
                      aria-label="サブタスクのタイトル"
                      value={newTitle}
                    />
                    <button
                      type="button"
                      class="secondary outline"
                      data-remove-subtask-row
                    >
                      削除
                    </button>
                  </fieldset>
                </li>
              ))}
            </ul>
            <button
              type="button"
              class="secondary outline"
              data-add-subtask-row
            >
              サブタスク行を追加
            </button>
            <template data-subtask-template>
              <li class="todo-item" data-new-subtask-row>
                <fieldset class="todo-form-group">
                  <input
                    type="text"
                    name="newSubtaskTitle"
                    placeholder="サブタスクを追加"
                    aria-label="サブタスクのタイトル"
                  />
                  <button
                    type="button"
                    class="secondary outline"
                    data-remove-subtask-row
                  >
                    削除
                  </button>
                </fieldset>
              </li>
            </template>
          </fieldset>
          <button type="submit">保存</button>
        </form>
        <form
          method="post"
          action={`/todos/${todo.id}/move-to-top?returnTo=${encodeURIComponent(returnTo)}`}
        >
          <button type="submit" class="secondary outline">
            一番上へ
          </button>
        </form>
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
