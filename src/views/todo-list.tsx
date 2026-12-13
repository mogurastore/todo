import { Script } from 'vite-ssr-components/hono'
import { SiteHeader } from './layout'
import {
  formatRecurrenceLabel,
  fromWeekdayBitmask,
  type Todo,
} from '../lib/todos'
import type { ReturnTo } from '../lib/request'

export function getRecurrenceLabel(todo: Todo): string | null {
  if (todo.recurrenceInterval === null || todo.recurrenceUnit === null) {
    return null
  }
  return formatRecurrenceLabel(
    todo.recurrenceInterval,
    todo.recurrenceUnit as 'day' | 'week' | 'month' | 'year',
    fromWeekdayBitmask(todo.recurrenceWeekdays ?? null),
  )
}

export function TodoToggleForm({ todo, returnTo }: { todo: Todo; returnTo: ReturnTo }) {
  return (
    <form method="post" action={`/todos/${todo.id}/toggle`}>
      <input type="hidden" name="returnTo" value={returnTo} />
      <button
        type="submit"
        class="todo-toggle"
        aria-label={todo.isDone ? `${todo.title}を未完了に戻す` : `${todo.title}を完了にする`}
        aria-pressed={todo.isDone ? 'true' : 'false'}
      >
        <span aria-hidden="true">{todo.isDone ? '✓' : ''}</span>
      </button>
    </form>
  )
}

export function TodoTwoLineItem({ todo, returnTo }: { todo: Todo; returnTo: ReturnTo }) {
  const recurrenceLabel = getRecurrenceLabel(todo)
  return (
    <li key={todo.id} class={`todo-item todo-two-line${todo.isDone ? ' todo-done' : ''}`}>
      <div class="todo-two-line-main">
        <TodoToggleForm todo={todo} returnTo={returnTo} />
        <span class="todo-two-line-title">{todo.title}</span>
        <a class="todo-two-line-edit" href={`/todos/${todo.id}/edit?returnTo=${encodeURIComponent(returnTo)}`}>
          編集
        </a>
      </div>
      {todo.dueDate || recurrenceLabel ? (
        <div class="todo-two-line-sub">
          {todo.dueDate ? <span class="todo-two-line-date">{todo.dueDate}</span> : null}
          {recurrenceLabel ? <span class="todo-two-line-recurrence">{recurrenceLabel}</span> : null}
        </div>
      ) : null}
    </li>
  )
}

export function TodoNav() {
  return (
    <details>
      <summary>メニュー</summary>
      <ul>
        <li>
          <a href="/">今日の予定のみ</a>
        </li>
        <li>
          <a href="/all">すべて</a>
        </li>
      </ul>
    </details>
  )
}

export function TodoPage({
  todos,
  returnTo,
  error,
  titleValue,
}: {
  todos: Todo[]
  returnTo: ReturnTo
  error?: string
  titleValue?: string
}) {
  const activeTodos = todos.filter((todo) => !todo.isDone)
  const completedTodos = todos.filter((todo) => todo.isDone)
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <section>
          <TodoNav />
        </section>
        <section>
          {error ? <p role="alert">{error}</p> : null}
          <form method="post" action="/todos">
            <input type="hidden" name="returnTo" value={returnTo} />
            <fieldset class="todo-form-group">
              <input type="text" name="title" placeholder="Todoを入力" aria-label="Todoのタイトル" value={titleValue ?? ''} />
              <button type="submit" class="todo-add">追加</button>
            </fieldset>
          </form>
        </section>
        <section>
          {todos.length === 0 ? (
            <p>まだTodoがありません</p>
          ) : (
            <>
              <section aria-label="未完了">
                <h4>未完了</h4>
                {activeTodos.length === 0 ? (
                  <p>未完了のTodoがありません</p>
                ) : (
                  <ul class="todo-list">
                    {activeTodos.map((todo) => (
                      <TodoTwoLineItem todo={todo} returnTo={returnTo} />
                    ))}
                  </ul>
                )}
              </section>
              <section aria-label="完了済み">
                <h4>完了済み</h4>
                {completedTodos.length === 0 ? (
                  <p>完了済みのTodoがありません</p>
                ) : (
                  <ul class="todo-list">
                    {completedTodos.map((todo) => (
                      <TodoTwoLineItem todo={todo} returnTo={returnTo} />
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </section>
        <Script src="/src/client.ts" />
      </main>
    </>
  )
}
