import type { List } from "../lib/lists";
import { parseListIdFromReturnTo, type ReturnTo } from "../lib/request";
import {
  dueDateStatus,
  formatRecurrenceLabel,
  fromWeekdayBitmask,
  type Todo,
  todayDateString,
} from "../lib/todos";
import { SiteHeader } from "./layout";

export function getRecurrenceLabel(todo: Todo): string | null {
  if (todo.recurrenceInterval === null || todo.recurrenceUnit === null) {
    return null;
  }
  return formatRecurrenceLabel(
    todo.recurrenceInterval,
    todo.recurrenceUnit as "day" | "week" | "month" | "year",
    fromWeekdayBitmask(todo.recurrenceWeekdays ?? null),
  );
}

export function TodoToggleCheckbox({
  todo,
  returnTo,
}: {
  todo: Todo;
  returnTo: ReturnTo;
}) {
  return (
    <input
      type="checkbox"
      checked={todo.isDone}
      aria-label={
        todo.isDone
          ? `${todo.title}を未完了に戻す`
          : `${todo.title}を完了にする`
      }
      hx-post={`/todos/${todo.id}/toggle`}
      hx-trigger="change"
      hx-target="#todo-lists"
      hx-swap="outerHTML"
      hx-vals={JSON.stringify({ returnTo })}
    />
  );
}

export function DueDateLabel({
  dueDate,
  today,
}: {
  dueDate: string;
  today: string;
}) {
  const status = dueDateStatus(dueDate, today);
  const modifier =
    status === "overdue"
      ? " todo-due-overdue"
      : status === "today"
        ? " todo-due-today"
        : "";
  return <span class={`todo-two-line-date${modifier}`}>{dueDate}</span>;
}

export type SubtaskCount = { total: number; done: number };

export function TodoTwoLineItem({
  todo,
  returnTo,
  count,
  isTodayOnly,
}: {
  todo: Todo;
  returnTo: ReturnTo;
  count?: SubtaskCount;
  isTodayOnly?: boolean;
}) {
  const recurrenceLabel = getRecurrenceLabel(todo);
  const fullEditHref = `/todos/${todo.id}/full-edit?returnTo=${encodeURIComponent(returnTo)}`;
  const simpleEditHref = `/todos/${todo.id}/edit?returnTo=${encodeURIComponent(returnTo)}`;
  const today = todayDateString(new Date());
  const isToday = todo.focusDate === today;
  const showTodayBadge = isToday && !isTodayOnly;
  const todayToggleLabel = isToday
    ? "今日の予定からはずす"
    : "今日の予定に入れる";
  const menuId = `todo-menu-${todo.id}`;
  return (
    <li
      key={todo.id}
      class={`todo-item todo-two-line${todo.isDone ? " todo-done" : ""}`}
      data-todo-id={todo.id}
      data-todo-section={todo.isDone ? "completed" : "active"}
    >
      <div class="todo-two-line-main">
        <span
          class="todo-drag-handle"
          data-todo-drag-handle="true"
          aria-hidden="true"
        >
          ⠿
        </span>
        <TodoToggleCheckbox todo={todo} returnTo={returnTo} />
        <span class="todo-two-line-title">{todo.title}</span>
        <button
          type="button"
          class="todo-menu-button"
          popovertarget={menuId}
          aria-label={`${todo.title}の操作`}
        >
          ⋯
        </button>
        <div id={menuId} popover="auto" class="todo-menu">
          <ul>
            <li>
              <a href={simpleEditHref} class="menu-item">
                簡易編集
              </a>
            </li>
            <li>
              <a href={fullEditHref} class="menu-item">
                編集
              </a>
            </li>
            <li>
              <form
                method="post"
                action={`/todos/${todo.id}/move-to-top?returnTo=${encodeURIComponent(returnTo)}`}
              >
                <button
                  type="submit"
                  class="menu-item"
                  aria-label={`${todo.title}を一番上に並び替える`}
                >
                  一番上に並び替える
                </button>
              </form>
            </li>
            <li>
              <form
                method="post"
                action={`/todos/${todo.id}/toggle-today?returnTo=${encodeURIComponent(returnTo)}`}
              >
                <button
                  type="submit"
                  class="menu-item"
                  aria-label={`${todo.title}を${todayToggleLabel}`}
                >
                  {todayToggleLabel}
                </button>
              </form>
            </li>
          </ul>
        </div>
      </div>
      {todo.dueDate ||
      recurrenceLabel ||
      showTodayBadge ||
      (count && count.total > 0) ? (
        <div class="todo-two-line-sub">
          {showTodayBadge ? (
            <span class="todo-today-badge">今日の予定</span>
          ) : null}
          {todo.dueDate ? (
            <DueDateLabel dueDate={todo.dueDate} today={today} />
          ) : null}
          {recurrenceLabel ? (
            <span class="todo-two-line-recurrence">{recurrenceLabel}</span>
          ) : null}
          {count && count.total > 0 ? (
            <span class="todo-subtask-counts">
              {count.done}/{count.total}
            </span>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function TodoNav({ lists }: { lists: List[] }) {
  return (
    <details>
      <summary>表示切替</summary>
      <ul>
        <li>
          <a href="/">今日の予定のみ</a>
        </li>
        <li>
          <a href="/all">すべて</a>
        </li>
        {lists.map((list) => (
          <li key={list.id}>
            <a href={`/lists/${list.id}`}>{list.name}</a>
          </li>
        ))}
        <li>
          <a href="/archived">アーカイブ済み</a>
        </li>
        <li>
          <a href="/lists/new">リストを作成</a>
        </li>
      </ul>
    </details>
  );
}

export function TodoSections({
  todos,
  counts,
  returnTo,
}: {
  todos: Todo[];
  counts: Map<number, SubtaskCount>;
  returnTo: ReturnTo;
}) {
  const activeTodos = todos.filter((todo) => !todo.isDone);
  const completedTodos = todos.filter((todo) => todo.isDone);
  const isTodayOnly = returnTo === "/";
  const scopeKind =
    returnTo === "/all" ? "all" : returnTo === "/" ? "focusDate" : "list";
  const scopeListId = parseListIdFromReturnTo(returnTo);
  return (
    <div id="todo-lists">
      <p role="alert" data-todo-reorder-error hidden={true}></p>
      {todos.length === 0 ? (
        <p>まだTodoがありません</p>
      ) : (
        <>
          <section aria-label="未完了">
            <h4>未完了</h4>
            {activeTodos.length === 0 ? (
              <p>未完了のTodoがありません</p>
            ) : (
              <ul
                class="todo-list"
                data-todo-reorder-scope={scopeKind}
                data-todo-list-id={scopeListId ?? undefined}
                data-todo-section="active"
              >
                {activeTodos.map((todo) => (
                  <TodoTwoLineItem
                    todo={todo}
                    count={counts.get(todo.id)}
                    returnTo={returnTo}
                    isTodayOnly={isTodayOnly}
                  />
                ))}
              </ul>
            )}
          </section>
          <section aria-label="完了済み">
            <h4>完了済み</h4>
            {completedTodos.length === 0 ? (
              <p>完了済みのTodoがありません</p>
            ) : (
              <ul
                class="todo-list"
                data-todo-reorder-scope={scopeKind}
                data-todo-list-id={scopeListId ?? undefined}
                data-todo-section="completed"
              >
                {completedTodos.map((todo) => (
                  <TodoTwoLineItem
                    todo={todo}
                    count={counts.get(todo.id)}
                    returnTo={returnTo}
                    isTodayOnly={isTodayOnly}
                  />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export function TodoPage({
  todos,
  counts,
  returnTo,
  lists,
  error,
  titleValue,
  currentList,
  listError,
  listNameValue,
}: {
  todos: Todo[];
  counts: Map<number, SubtaskCount>;
  returnTo: ReturnTo;
  lists: List[];
  error?: string;
  titleValue?: string;
  currentList?: List;
  listError?: string;
  listNameValue?: string;
}) {
  const isArchived = currentList?.isArchived ?? false;
  const pageTitle =
    !currentList && returnTo === "/"
      ? "今日の予定のみ"
      : !currentList && returnTo === "/all"
        ? "すべて"
        : null;
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <section>
          <TodoNav lists={lists} />
        </section>
        {pageTitle ? <h3>{pageTitle}</h3> : null}
        {currentList ? (
          <section aria-label="リスト名">
            <div class="list-title">
              <h3>{currentList.name}</h3>
              {!currentList.isDefault ? (
                <>
                  <button
                    type="button"
                    class="list-menu-button"
                    popovertarget="list-menu"
                    aria-label={`${currentList.name}の操作`}
                  >
                    ⋯
                  </button>
                  <div id="list-menu" popover="auto" class="list-menu">
                    <ul>
                      <li>
                        <button
                          type="button"
                          class="menu-item"
                          commandfor="list-rename-dialog"
                          command="show-modal"
                        >
                          名前を変更
                        </button>
                      </li>
                      <li>
                        {isArchived ? (
                          <button
                            type="button"
                            class="menu-item"
                            commandfor="list-unarchive-dialog"
                            command="show-modal"
                          >
                            アーカイブ解除
                          </button>
                        ) : (
                          <button
                            type="button"
                            class="menu-item"
                            commandfor="list-archive-dialog"
                            command="show-modal"
                          >
                            アーカイブ
                          </button>
                        )}
                      </li>
                      <li>
                        <button
                          type="button"
                          class="menu-item"
                          commandfor="list-delete-dialog"
                          command="show-modal"
                        >
                          削除
                        </button>
                      </li>
                    </ul>
                  </div>
                </>
              ) : null}
            </div>
            {listError ? <p role="alert">{listError}</p> : null}
            {!currentList.isDefault ? (
              <>
                <dialog
                  id="list-rename-dialog"
                  closedby="any"
                  open={listError ? true : undefined}
                >
                  <article>
                    <h3>リスト名の変更</h3>
                    {listError ? <p role="alert">{listError}</p> : null}
                    <form
                      method="post"
                      action={`/lists/${currentList.id}/rename`}
                    >
                      <label>
                        リスト名
                        <input
                          type="text"
                          name="name"
                          aria-label="リスト名"
                          value={listNameValue ?? currentList.name}
                        />
                      </label>
                      <div class="grid">
                        <button
                          type="button"
                          commandfor="list-rename-dialog"
                          command="close"
                          class="secondary outline"
                        >
                          キャンセル
                        </button>
                        <button type="submit">保存</button>
                      </div>
                    </form>
                  </article>
                </dialog>
                {isArchived ? null : (
                  <dialog id="list-archive-dialog" closedby="any">
                    <article>
                      <h3>リストのアーカイブ</h3>
                      <p>
                        表示切替の一覧から隠します。中のTodoとサブタスクは保持されます
                      </p>
                      <form
                        method="post"
                        action={`/lists/${currentList.id}/archive`}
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
                          <button type="submit">アーカイブ</button>
                        </div>
                      </form>
                    </article>
                  </dialog>
                )}
                {isArchived ? (
                  <dialog id="list-unarchive-dialog" closedby="any">
                    <article>
                      <h3>リストのアーカイブ解除</h3>
                      <p>通常表示に戻します。元の並び順に戻ります</p>
                      <form
                        method="post"
                        action={`/lists/${currentList.id}/unarchive`}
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
                          <button type="submit">アーカイブ解除</button>
                        </div>
                      </form>
                    </article>
                  </dialog>
                ) : null}
                <dialog id="list-delete-dialog" closedby="any">
                  <article>
                    <h3>リストの削除</h3>
                    <p>リスト内のTodoもすべて削除されます</p>
                    <form
                      method="post"
                      action={`/lists/${currentList.id}/delete`}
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
                        <button type="submit">削除</button>
                      </div>
                    </form>
                  </article>
                </dialog>
              </>
            ) : null}
          </section>
        ) : null}
        <section>
          {error ? <p role="alert">{error}</p> : null}
          <form method="post" action="/todos">
            <input type="hidden" name="returnTo" value={returnTo} />
            <fieldset class="todo-form-group">
              <input
                type="text"
                name="title"
                placeholder="Todoを入力"
                aria-label="Todoのタイトル"
                value={titleValue ?? ""}
              />
              <button type="submit" class="todo-add">
                追加
              </button>
            </fieldset>
          </form>
        </section>
        <section>
          <TodoSections todos={todos} counts={counts} returnTo={returnTo} />
        </section>
      </main>
    </>
  );
}
