import { Hono, type Context } from 'hono'
import { env } from 'cloudflare:workers'
import { Script } from 'vite-ssr-components/hono'
import { renderer } from './renderer'
import { auth, SOCIAL_PROVIDERS } from './lib/auth'
import { ensureDefaultList } from './lib/lists'

const PROVIDER_LABELS: Record<(typeof SOCIAL_PROVIDERS)[number], string> = {
  github: 'GitHub',
}

const app = new Hono()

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

app.get('/login', async (c) => {
  const session = await getSession(c)
  if (session?.user) {
    return c.redirect('/')
  }
  return c.render(
    <main>
      <h1>Todo</h1>
      <p>GitHubでログインしてください。</p>
      {SOCIAL_PROVIDERS.map((provider) => (
        <p>
          <button type="button" data-sign-in={provider}>
            {PROVIDER_LABELS[provider]}でログイン
          </button>
        </p>
      ))}
      <Script src="/src/client.ts" />
    </main>,
  )
})

app.get('/', async (c) => {
  const session = await getSession(c)
  const user = session?.user

  if (!user) {
    return c.redirect('/login')
  }

  try {
    await ensureDefaultList(env.DB, Number(user.id))
  } catch (e) {
    console.error('ensureDefaultList failed', e)
  }

  return c.render(
    <main>
      <h1>Todo</h1>
      <p>こんにちは、{user.name ?? user.email ?? 'ユーザー'}さん</p>
      {user.image ? <img src={user.image} alt="" width="48" height="48" /> : null}
      <button type="button" data-sign-out>
        ログアウト
      </button>
      <Script src="/src/client.ts" />
    </main>,
  )
})

app.on(['POST', 'GET'], '/api/auth/*', (c) => {
  return auth.handler(c.req.raw)
})

export default app
