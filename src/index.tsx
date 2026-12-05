import { Hono, type Context, type Next } from 'hono'
import { env } from 'cloudflare:workers'
import { Script } from 'vite-ssr-components/hono'
import { renderer } from './renderer'
import { auth, SOCIAL_PROVIDERS } from './lib/auth'
import { ensureDefaultList } from './lib/lists'
import { createTodo, listTodos, validateTodoForm, type Todo } from './lib/todos'

const PROVIDER_LABELS: Record<(typeof SOCIAL_PROVIDERS)[number], string> = {
  github: 'GitHub',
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
    const session = await auth.api.getSession({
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

function TodoPage({ todos, error, titleValue }: { todos: Todo[]; error?: string; titleValue?: string }) {
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <section>
          {error ? <p role="alert">{error}</p> : null}
          <form method="post" action="/todos">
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
            <ul>
              {todos.map((todo) => (
                <li key={todo.id}>{todo.title}</li>
              ))}
            </ul>
          )}
        </section>
        <Script src="/src/client.ts" />
      </main>
    </>
  )
}

app.get('/', requireAuth, async (c) => {
  const user = c.get('user')

  const list = await ensureDefaultList(env.DB, Number(user.id))
  const todos = await listTodos(env.DB, list.id)

  return c.render(<TodoPage todos={todos} />)
})

app.post('/todos', requireAuth, async (c) => {
  const user = c.get('user')

  const body = await c.req.parseBody()
  const validated = validateTodoForm(body)

  const list = await ensureDefaultList(env.DB, Number(user.id))

  if ('error' in validated) {
    const todos = await listTodos(env.DB, list.id)
    c.status(400)
    return c.render(
      <TodoPage todos={todos} error={validated.error} titleValue={validated.titleValue} />,
    )
  }

  await createTodo(env.DB, list.id, validated.data.title)

  return c.redirect('/')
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

app.on(['POST', 'GET'], '/api/auth/*', (c) => {
  return auth.handler(c.req.raw)
})

export default app
