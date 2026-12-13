import { Hono, type Context, type Next } from 'hono'
import { env } from 'cloudflare:workers'
import { Script } from 'vite-ssr-components/hono'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { renderer } from './renderer'
import { getAuth, SOCIAL_PROVIDERS, resolveSecret, type AuthBindings } from './lib/auth'
import { handleMcpRequest } from './lib/mcp'
import { ensureDefaultList } from './lib/lists'
import { createTodo, deleteTodo, getTodoForUser, listTodos, saveTodoEdit, setTodoDone, todayDateString, updateTodo, validateTodoForm, RECURRENCE_UNITS, RECURRENCE_UNIT_LABELS, RECURRENCE_WEEKDAYS, RECURRENCE_WEEKDAY_LABELS, formatRecurrenceLabel, toWeekdayBitmask, fromWeekdayBitmask, type Todo } from './lib/todos'
import {
  listSubtasks,
  validateSubtaskTitle,
  type Subtask,
} from './lib/subtasks'
import { groupPlanCandidates, listPlanCandidates, type PlanGroups } from './lib/plan'

const PROVIDER_LABELS: Record<(typeof SOCIAL_PROVIDERS)[number], string> = {
  discord: 'Discord',
}

type SessionUser = {
  id: string | number
  name?: string | null
  email?: string | null
  image?: string | null
}

const app = new Hono<{ Variables: { user: SessionUser } }>()

app.use(renderer)

async function getSession(c: Context) {
  try {
    const session = await getAuth(c.env as Partial<AuthBindings>).api.getSession({
      headers: c.req.raw.headers,
    })
    return session as {
      user: { id: string | number; name?: string | null; email?: string | null; image?: string | null }
    } | null
  } catch (e) {
    console.error('getSession failed', e)
    return null
  }
}

async function requireAuth(c: Context<{ Variables: { user: SessionUser } }>, next: Next) {
  const session = await getSession(c)
  const user = session?.user
  if (!user) {
    return c.redirect('/login')
  }
  c.set('user', user)
  await next()
}

function SiteHeader({ showLogout = false }: { showLogout?: boolean }) {
  return (
    <header class="container">
      <nav>
        <ul>
          <li>
            <a href="/">
              <strong>Todo</strong>
            </a>
          </li>
        </ul>
        {showLogout ? (
          <ul>
            <li>
              <a href="/plan">予定を組む</a>
            </li>
            <li>
              <button type="button" class="secondary outline" data-sign-out>
                ログアウト
              </button>
            </li>
          </ul>
        ) : null}
      </nav>
    </header>
  )
}

app.get('/login', async (c) => {
  const session = await getSession(c)
  if (session?.user) {
    return c.redirect('/')
  }
  return c.render(
    <>
      <SiteHeader />
      <main class="container">
        {SOCIAL_PROVIDERS.map((provider) => (
          <p>
            <button type="button" data-sign-in={provider}>
              {PROVIDER_LABELS[provider]}でログイン
            </button>
          </p>
        ))}
        <Script src="/src/client.ts" />
      </main>
    </>,
  )
})

function ConsentPage({
  clientName,
  clientIdHost,
  redirectHost,
  scopes,
  resource,
}: {
  clientName: string
  clientIdHost: string
  redirectHost: string
  scopes: string[]
  resource: string | null
}) {
  const scopeValue = scopes.join(' ')
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <h2>連携の承認</h2>
        <p>
          {clientName}（{clientIdHost}）があなたのTodoへのアクセスを求めています。
        </p>
        <p>許可すると、Todoの読み書きと今日の予定の操作ができます。あなたのListのTodoのみが対象です。</p>
        <ul>
          <li>クライアント: {clientName}</li>
          <li>クライアントの身元: {clientIdHost}</li>
          <li>スコープ: {scopes.join(', ')}</li>
          {resource ? <li>利用先: {resource}</li> : null}
          <li>戻り先: {redirectHost}</li>
        </ul>
        <p>連携後はいつでも取り消せます。取り消すとこのクライアントからのアクセスはできなくなります。</p>
        <p role="alert" data-consent-error></p>
        <input type="hidden" data-consent-scope value={scopeValue} />
        <div class="grid">
          <button type="button" data-consent="allow">
            承認する
          </button>
          <button type="button" class="secondary outline" data-consent="deny">
            拒否する
          </button>
        </div>
        <Script src="/src/client.ts" />
      </main>
    </>
  )
}

function extractSignedQuery(url: string): string | null {
  const params = new URL(url).searchParams
  const signedKeys = new Set(['sig', 'ba_param', 'exp', ...params.getAll('ba_param')])
  const filtered = new URLSearchParams()
  for (const [key, value] of params) {
    if (signedKeys.has(key)) filtered.append(key, value)
  }
  if (!filtered.get('sig')) return null
  return filtered.toString()
}

app.get('/consent', async (c) => {
  const session = await getSession(c)
  if (!session?.user) {
    const current = new URL(c.req.url)
    return c.redirect(`/login?${current.searchParams.toString()}`)
  }
  const signedQuery = extractSignedQuery(c.req.url)
  if (!signedQuery) {
    c.status(400)
    return c.render(
      <>
        <SiteHeader showLogout />
        <main class="container">
          <p>承認情報が見つかりません。連携元からやり直してください。</p>
        </main>
      </>,
    )
  }
  const auth = getAuth(c.env as Partial<AuthBindings>)
  try {
    const ctx = await auth.$context
    const secret = (ctx as unknown as { secret?: string }).secret ?? resolveSecret((c.env as Partial<AuthBindings>).BETTER_AUTH_SECRET)
    const valid = await verifyOAuthQueryParams(signedQuery, secret)
    if (!valid) throw new Error('invalid_signature')
  } catch {
    c.status(400)
    return c.render(
      <>
        <SiteHeader showLogout />
        <main class="container">
          <p>承認情報が無効です。連携元からやり直してください。</p>
        </main>
      </>,
    )
  }
  const params = new URLSearchParams(signedQuery)
  const clientId = params.get('client_id') ?? ''
  const scopeRaw = params.get('scope') ?? ''
  const scopes = scopeRaw.split(' ').filter(Boolean)
  const resource = params.get('resource')
  const redirectUri = params.get('redirect_uri') ?? ''
  let clientName = clientId
  let clientIdHost = ''
  try {
    clientIdHost = new URL(clientId).host
  } catch {
    clientIdHost = clientId
  }
  let redirectHost = redirectUri
  try {
    const parsed = new URL(redirectUri)
    redirectHost = parsed.host || redirectUri
  } catch {
    redirectHost = redirectUri
  }
  try {
    const pub = (await (auth.api as unknown as {
      getOAuthClientPublic: (args: unknown) => Promise<{ name?: string | null; client_name?: string | null }>
    }).getOAuthClientPublic({
      query: { client_id: clientId },
      headers: c.req.raw.headers,
    })) as { name?: string | null; client_name?: string | null }
    const resolved = pub?.name ?? pub?.client_name
    if (resolved) clientName = resolved
  } catch {
    clientName = clientId
  }
  return c.render(
    <ConsentPage
      clientName={clientName}
      clientIdHost={clientIdHost}
      redirectHost={redirectHost}
      scopes={scopes}
      resource={resource}
    />,
  )
})

function getRecurrenceLabel(todo: Todo): string | null {
  if (todo.recurrenceInterval === null || todo.recurrenceUnit === null) {
    return null
  }
  return formatRecurrenceLabel(
    todo.recurrenceInterval,
    todo.recurrenceUnit as 'day' | 'week' | 'month' | 'year',
    fromWeekdayBitmask(todo.recurrenceWeekdays ?? null),
  )
}

function TodoToggleForm({ todo, returnTo }: { todo: Todo; returnTo: '/' | '/all' }) {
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

function TodoTwoLineItem({ todo, returnTo }: { todo: Todo; returnTo: '/' | '/all' }) {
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

function TodoNav() {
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

function TodoPage({
  todos,
  returnTo,
  error,
  titleValue,
}: {
  todos: Todo[]
  returnTo: '/' | '/all'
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

function TodoEditPage({
  todo,
  subtasks,
  returnTo,
  error,
  titleValue,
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
  todo: Todo
  subtasks: Subtask[]
  returnTo: '/' | '/all'
  error?: string
  titleValue?: string
  memoValue?: string
  dueDateValue?: string
  isTodayChecked: boolean
  recurrenceIntervalValue?: string
  recurrenceUnitValue?: string
  recurrenceWeekdaysValue?: string[]
  subtaskError?: string
  subtaskRows?: SubtaskBulkRow[]
  newSubtaskTitles?: string[]
}) {
  const currentInterval = recurrenceIntervalValue ?? (todo.recurrenceInterval?.toString() ?? '')
  const currentUnit = recurrenceUnitValue ?? (todo.recurrenceUnit ?? '')
  const storedWeekdays = fromWeekdayBitmask(todo.recurrenceWeekdays ?? null) ?? []
  const currentWeekdays = recurrenceWeekdaysValue ?? storedWeekdays.map(String)
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <h2>Todoの編集</h2>
        {error ? <p role="alert">{error}</p> : null}
        <form method="post" action={`/todos/${todo.id}/edit?returnTo=${encodeURIComponent(returnTo)}`}>
          <label>
            タイトル
            <input type="text" name="title" aria-label="Todoのタイトル" value={titleValue ?? todo.title} />
          </label>
          <label>
            <input type="checkbox" name="isToday" aria-label="今日の予定" checked={isTodayChecked} />
            今日の予定
          </label>
          <label>
            締め切り日
            <input type="date" name="dueDate" aria-label="締め切り日" value={dueDateValue ?? todo.dueDate ?? ''} />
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
                <select name="recurrenceUnit" aria-label="繰り返しの単位" data-recurrence-unit>
                  <option value="" selected={currentUnit === ''}>
                    なし
                  </option>
                  {RECURRENCE_UNITS.map((unit) => (
                    <option key={unit} value={unit} selected={currentUnit === unit}>
                      {RECURRENCE_UNIT_LABELS[unit]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <fieldset data-recurrence-weekdays hidden={currentUnit !== 'week'}>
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
            <textarea name="memo" aria-label="メモ">{memoValue ?? todo.memo ?? ''}</textarea>
          </label>
          <fieldset>
            <legend>サブタスク</legend>
            {subtaskError ? <p role="alert">{subtaskError}</p> : null}
            <ul class="todo-list" data-subtask-list>
              {subtasks.map((subtask) => {
                const row = subtaskRows?.find((r) => r.id === subtask.id)
                const rowTitle = row?.title ?? subtask.title
                const rowDone = row?.isDone ?? subtask.isDone
                const rowDestroy = row?.destroy ?? false
                return (
                <li key={subtask.id} class="todo-item">
                  <input type="hidden" name="subtaskId" value={String(subtask.id)} />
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
                )
              })}
              {(newSubtaskTitles ?? ['']).map((newTitle, index) => (
                <li key={`new-${index}`} class="todo-item" data-new-subtask-row>
                  <fieldset class="todo-form-group">
                    <input
                      type="text"
                      name="newSubtaskTitle"
                      placeholder="サブタスクを追加"
                      aria-label="サブタスクのタイトル"
                      value={newTitle}
                    />
                    <button type="button" class="secondary outline" data-remove-subtask-row>
                      削除
                    </button>
                  </fieldset>
                </li>
              ))}
            </ul>
            <button type="button" class="secondary outline" data-add-subtask-row>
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
                  <button type="button" class="secondary outline" data-remove-subtask-row>
                    削除
                  </button>
                </fieldset>
              </li>
            </template>
          </fieldset>
          <button type="submit">保存</button>
        </form>
        <button type="button" commandfor="delete-dialog" command="show-modal" class="secondary">削除</button>
        <dialog id="delete-dialog" closedby="any">
          <article>
            <p>「{todo.title}」を削除しますか？</p>
            <form method="post" action={`/todos/${todo.id}/delete?returnTo=${encodeURIComponent(returnTo)}`}>
              <div class="grid">
                <button value="cancel" formmethod="dialog" class="secondary outline">キャンセル</button>
                <button class="secondary">削除する</button>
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
  )
}

function PlanCandidateItem({ todo }: { todo: Todo }) {
  return (
    <li key={todo.id} class="todo-item todo-two-line todo-plan">
      <div class="todo-two-line-main">
        <span class="todo-two-line-title">{todo.title}</span>
        <form method="post" action={`/plan/${todo.id}`} class="todo-two-line-edit">
          <button type="submit" class="secondary outline todo-plan-add" aria-label={`${todo.title}を今日の予定に追加`}>
            追加
          </button>
        </form>
      </div>
      {todo.dueDate ? (
        <div class="todo-two-line-sub todo-plan-sub">
          <span class="todo-two-line-date">{todo.dueDate}</span>
        </div>
      ) : null}
    </li>
  )
}

function PlanSection({ label, todos, emptyText }: { label: string; todos: Todo[]; emptyText: string }) {
  return (
    <section aria-label={label}>
      <h4>{label}</h4>
      {todos.length === 0 ? (
        <p>{emptyText}</p>
      ) : (
        <ul class="todo-list">
          {todos.map((todo) => (
            <PlanCandidateItem todo={todo} />
          ))}
        </ul>
      )}
    </section>
  )
}

function PlanPage({ groups }: { groups: PlanGroups }) {
  const isEmpty = groups.carryover.length === 0 && groups.byDueDate.length === 0 && groups.recent.length === 0
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <h2>今日の予定を組む</h2>
        <section>
          <TodoNav />
        </section>
        {isEmpty ? (
          <p>候補がありません</p>
        ) : (
          <>
            <PlanSection label="昨日のフォーカス" todos={groups.carryover} emptyText="持ち越しはありません" />
            <PlanSection label="締め切り日順" todos={groups.byDueDate} emptyText="締め切り日ありの候補はありません" />
            <PlanSection label="最近追加された" todos={groups.recent} emptyText="候補はありません" />
          </>
        )}
        <Script src="/src/client.ts" />
      </main>
    </>
  )
}

function TodoNotFoundPage() {
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <p>Todoが見つかりません</p>
        <p>
          <a href="/">戻る</a>
        </p>
      </main>
    </>
  )
}

function parseNumericId(param: string): number | null {
  if (!/^\d+$/.test(param)) {
    return null
  }
  const id = Number(param)
  return Number.isSafeInteger(id) ? id : null
}

function parseCheckbox(value: unknown): boolean {
  if (value === true) {
    return true
  }
  if (typeof value !== 'string') {
    return false
  }
  return value === 'on' || value === 'true' || value === '1'
}

function toStringList(value: unknown): string[] {
  if (value === undefined || value === null) {
    return []
  }
  const list = Array.isArray(value) ? value : [value]
  const out: string[] = []
  for (const item of list) {
    if (typeof item === 'string') {
      out.push(item)
    } else if (typeof item === 'number' && Number.isInteger(item)) {
      out.push(String(item))
    }
  }
  return out
}

type SubtaskBulkUpdate = { id: number; title: string; isDone: boolean; destroy: boolean }
type SubtaskBulkData = { updates: SubtaskBulkUpdate[]; creates: { title: string }[] }
type SubtaskBulkRow = { id: number; title: string; isDone: boolean; destroy: boolean }

function validateSubtaskBulk(
  body: Record<string, unknown>,
  existing: Subtask[],
): { data: SubtaskBulkData } | { error: string; rows: SubtaskBulkRow[]; newSubtaskTitles: string[] } {
  const byId = new Map(existing.map((s) => [s.id, s]))
  const rawIds = toStringList((body as Record<string, unknown>).subtaskId)
  const seen = new Set<number>()
  const updates: SubtaskBulkUpdate[] = []
  const rows: SubtaskBulkRow[] = []
  const fail = (error: string): { error: string; rows: SubtaskBulkRow[]; newSubtaskTitles: string[] } => ({
    error,
    rows,
    newSubtaskTitles: toStringList(body.newSubtaskTitle),
  })
  for (const rawId of rawIds) {
    const id = parseNumericId(rawId)
    const current = id === null ? undefined : byId.get(id)
    if (id === null || !current || seen.has(id)) {
      return fail('サブタスクが見つかりません')
    }
    seen.add(id)
    const titleRaw = body[`subtaskTitle_${id}`]
    const title = typeof titleRaw === 'string' ? titleRaw : ''
    const checked = validateSubtaskTitle({ title })
    if ('error' in checked) {
      rows.push({
        id,
        title,
        isDone: parseCheckbox(body[`subtaskDone_${id}`]),
        destroy: parseCheckbox(body[`subtaskDelete_${id}`]),
      })
      return fail(checked.error)
    }
    const row = {
      id,
      title: checked.data.title,
      isDone: parseCheckbox(body[`subtaskDone_${id}`]),
      destroy: parseCheckbox(body[`subtaskDelete_${id}`]),
    }
    updates.push(row)
    rows.push(row)
  }
  const creates: { title: string }[] = []
  const newTitles = toStringList(body.newSubtaskTitle)
  for (const raw of newTitles) {
    if (raw.trim() === '') {
      continue
    }
    const checked = validateSubtaskTitle({ title: raw })
    if ('error' in checked) {
      return {
        error: checked.error,
        rows,
        newSubtaskTitles: newTitles,
      }
    }
    creates.push({ title: checked.data.title })
  }
  return { data: { updates, creates } }
}

async function renderTodoEdit(
  c: Context,
  todo: Todo,
  userId: number,
  returnTo: '/' | '/all',
  options?: {
    error?: string
    titleValue?: string
    memoValue?: string
    dueDateValue?: string
    isTodayChecked?: boolean
    recurrenceIntervalValue?: string
    recurrenceUnitValue?: string
    recurrenceWeekdaysValue?: string[]
    subtaskError?: string
    subtaskRows?: SubtaskBulkRow[]
    newSubtaskTitles?: string[]
  },
) {
  const subtasks = await listSubtasks(env.DB, todo.id, userId)
  return c.render(
    <TodoEditPage
      todo={todo}
      subtasks={subtasks}
      returnTo={returnTo}
      error={options?.error}
      titleValue={options?.titleValue}
      memoValue={options?.memoValue}
      dueDateValue={options?.dueDateValue}
      isTodayChecked={options?.isTodayChecked ?? todo.focusDate === todayDateString(new Date())}
      recurrenceIntervalValue={options?.recurrenceIntervalValue}
      recurrenceUnitValue={options?.recurrenceUnitValue}
      recurrenceWeekdaysValue={options?.recurrenceWeekdaysValue}
      subtaskError={options?.subtaskError}
      subtaskRows={options?.subtaskRows}
      newSubtaskTitles={options?.newSubtaskTitles}
    />,
  )
}

async function loadTodoForEdit(
  db: D1Database,
  rawId: string | undefined,
  userId: number,
): Promise<Todo | null> {
  const id = parseNumericId(rawId ?? '')
  if (id === null) {
    return null
  }
  return getTodoForUser(db, id, userId)
}

function resolveReturnTo(value: unknown): '/' | '/all' {
  return value === '/all' || value === '/' ? value : '/'
}

function resolveReturnToFromRequest(c: Context): '/' | '/all' {
  const fromQuery = c.req.query('returnTo')
  if (fromQuery === '/all' || fromQuery === '/') {
    return fromQuery
  }
  return '/'
}

app.get('/todos/:id/edit', requireAuth, async (c) => {
  const user = c.get('user')

  const todo = await loadTodoForEdit(env.DB, c.req.param('id'), Number(user.id))
  if (!todo) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  return renderTodoEdit(c, todo, Number(user.id), resolveReturnToFromRequest(c))
})

app.post('/todos/:id/edit', requireAuth, async (c) => {
  const user = c.get('user')

  const todo = await loadTodoForEdit(env.DB, c.req.param('id'), Number(user.id))
  if (!todo) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  const returnTo = resolveReturnToFromRequest(c)
  const body = await c.req.parseBody({ all: true })
  const validated = validateTodoForm(body)
  const existingSubtasks = await listSubtasks(env.DB, todo.id, Number(user.id))
  const subtaskResult = validateSubtaskBulk(body, existingSubtasks)

  if ('error' in validated || 'error' in subtaskResult) {
    c.status(400)
    return renderTodoEdit(c, todo, Number(user.id), returnTo, {
      error: 'error' in validated ? validated.error : undefined,
      titleValue: 'error' in validated ? validated.titleValue : validated.data.title,
      memoValue: 'error' in validated ? validated.memoValue : (validated.data.memo ?? ''),
      dueDateValue: 'error' in validated ? validated.dueDateValue : (validated.data.dueDate ?? ''),
      isTodayChecked: 'error' in validated ? validated.isTodayValue : validated.data.isToday,
      recurrenceIntervalValue:
        'error' in validated
          ? validated.recurrenceIntervalValue
          : (validated.data.recurrenceInterval?.toString() ?? ''),
      recurrenceUnitValue:
        'error' in validated ? validated.recurrenceUnitValue : (validated.data.recurrenceUnit ?? ''),
      recurrenceWeekdaysValue:
        'error' in validated
          ? validated.recurrenceWeekdaysValue
          : (validated.data.recurrenceWeekdays?.map(String) ?? []),
      subtaskError: 'error' in subtaskResult ? subtaskResult.error : undefined,
      subtaskRows: 'error' in subtaskResult ? subtaskResult.rows : undefined,
      newSubtaskTitles:
        'error' in subtaskResult ? subtaskResult.newSubtaskTitles : toStringList(body.newSubtaskTitle),
    })
  }

  const saved = await saveTodoEdit(env.DB, todo.id, Number(user.id), {
    title: validated.data.title,
    memo: validated.data.memo,
    dueDate: validated.data.dueDate,
    focusDate: validated.data.isToday ? todayDateString(new Date()) : null,
    recurrenceInterval: validated.data.recurrenceInterval,
    recurrenceUnit: validated.data.recurrenceUnit,
    recurrenceWeekdays:
      validated.data.recurrenceWeekdays === null
        ? null
        : toWeekdayBitmask(validated.data.recurrenceWeekdays),
    subtaskUpdates: subtaskResult.data.updates,
    subtaskCreates: subtaskResult.data.creates,
  })
  if (!saved) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  return c.redirect(`/todos/${todo.id}/edit?returnTo=${encodeURIComponent(returnTo)}`)
})

app.post('/todos/:id/delete', requireAuth, async (c) => {
  const user = c.get('user')

  const todo = await loadTodoForEdit(env.DB, c.req.param('id'), Number(user.id))
  if (!todo) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  const returnTo = resolveReturnToFromRequest(c)
  await deleteTodo(env.DB, todo.id, Number(user.id))

  return c.redirect(returnTo)
})

app.post('/todos/:id/toggle', requireAuth, async (c) => {
  const user = c.get('user')

  const todo = await loadTodoForEdit(env.DB, c.req.param('id'), Number(user.id))
  if (!todo) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  const body = await c.req.parseBody({ all: true })
  const returnTo = resolveReturnTo(body['returnTo'])

  await setTodoDone(env.DB, todo.id, Number(user.id), !todo.isDone)

  return c.redirect(returnTo)
})

async function loadTodosForList(userId: number, focusOnly: boolean) {
  const list = await ensureDefaultList(env.DB, userId)
  return listTodos(env.DB, list.id, focusOnly ? { focusDate: todayDateString(new Date()) } : undefined)
}

app.get('/', requireAuth, async (c) => {
  const user = c.get('user')

  const todos = await loadTodosForList(Number(user.id), true)

  return c.render(<TodoPage todos={todos} returnTo="/" />)
})

app.get('/all', requireAuth, async (c) => {
  const user = c.get('user')

  const todos = await loadTodosForList(Number(user.id), false)

  return c.render(<TodoPage todos={todos} returnTo="/all" />)
})

app.get('/plan', requireAuth, async (c) => {
  const user = c.get('user')

  const list = await ensureDefaultList(env.DB, Number(user.id))
  const today = todayDateString(new Date())
  const candidates = await listPlanCandidates(env.DB, list.id, today)

  return c.render(<PlanPage groups={groupPlanCandidates(candidates, today)} />)
})

app.post('/plan/:id', requireAuth, async (c) => {
  const user = c.get('user')

  const todo = await loadTodoForEdit(env.DB, c.req.param('id'), Number(user.id))
  if (!todo || todo.isDone) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  await updateTodo(env.DB, todo.id, Number(user.id), {
    title: todo.title,
    memo: todo.memo,
    dueDate: todo.dueDate,
    focusDate: todayDateString(new Date()),
    recurrenceInterval: todo.recurrenceInterval,
    recurrenceUnit: todo.recurrenceUnit,
    recurrenceWeekdays: todo.recurrenceWeekdays,
  })

  return c.redirect('/plan')
})

app.post('/todos', requireAuth, async (c) => {
  const user = c.get('user')

  const body = await c.req.parseBody({ all: true })
  const returnTo = resolveReturnTo(body['returnTo'])
  const validated = validateTodoForm(body)

  const list = await ensureDefaultList(env.DB, Number(user.id))

  if ('error' in validated) {
    const todos = await listTodos(
      env.DB,
      list.id,
      returnTo === '/' ? { focusDate: todayDateString(new Date()) } : undefined,
    )
    c.status(400)
    return c.render(
      <TodoPage todos={todos} returnTo={returnTo} error={validated.error} titleValue={validated.titleValue} />,
    )
  }

  const focusDate = returnTo === '/' ? todayDateString(new Date()) : null
  await createTodo(env.DB, list.id, validated.data.title, focusDate)

  return c.redirect(returnTo)
})

app.onError((err, c) => {
  console.error('unhandled error', err)
  c.status(500)
  return c.render(
    <>
      <SiteHeader />
      <main class="container">
        <p>問題が発生しました。時間をおいて再度お試しください。</p>
      </main>
    </>,
  )
})

app.on(['POST', 'GET', 'HEAD', 'OPTIONS'], '/api/auth/*', (c) => {
  return getAuth(c.env as Partial<AuthBindings>).handler(c.req.raw)
})

app.on(['GET', 'HEAD', 'OPTIONS'], '/.well-known/*', (c) => {
  return getAuth(c.env as Partial<AuthBindings>).handler(c.req.raw)
})

app.all('/mcp', async (c) => {
  if (c.req.method !== 'POST') {
    return c.text('Method Not Allowed', 405, { Allow: 'POST' })
  }
  return handleMcpRequest(c.req.raw, c.env as Partial<AuthBindings>)
})

export default app
