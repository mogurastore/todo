import { Script } from 'vite-ssr-components/hono'
import { SiteHeader } from './layout'
import { TodoNav } from './todo-list'
import type { List } from '../lib/lists'

export function ListNewPage({ lists, archivedLists, error, nameValue }: { lists: List[]; archivedLists?: List[]; error?: string; nameValue?: string }) {
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <section>
          <TodoNav lists={lists} archivedLists={archivedLists} />
        </section>
        <h2>リストの作成</h2>
        {error ? <p role="alert">{error}</p> : null}
        <form method="post" action="/lists">
          <label>
            リスト名
            <input type="text" name="name" aria-label="リスト名" value={nameValue ?? ''} />
          </label>
          <button type="submit">作成</button>
        </form>
        <Script src="/src/client.ts" />
      </main>
    </>
  )
}
