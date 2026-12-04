import { Hono, type Context } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import { renderer } from './renderer'
import { createAuth, SOCIAL_PROVIDERS, type AuthEnv } from './lib/auth'

type Bindings = AuthEnv

type AppContext = Context<{ Bindings: Bindings }>

const PROVIDER_LABELS: Record<(typeof SOCIAL_PROVIDERS)[number], string> = {
  github: 'GitHub',
  discord: 'Discord',
}

const app = new Hono<{ Bindings: Bindings }>()

app.use(renderer)

async function getSession(c: AppContext) {
  try {
    const auth = createAuth(c.env ?? {})
    const session = await auth.api.getSession({
      headers: c.req.raw.headers,
    })
    return session as { user: { name?: string | null; email?: string | null; image?: string | null } } | null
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
      <p>GitHubまたはDiscordでログインしてください。</p>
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
  const auth = createAuth(c.env ?? {})
  return auth.handler(c.req.raw)
})

export default app
