import { Script } from "vite-ssr-components/hono";
import type { List } from "../lib/lists";
import { SiteHeader } from "./layout";
import { TodoNav } from "./todo-list";

export function ArchivedListsPage({
  lists,
  archivedLists,
}: {
  lists: List[];
  archivedLists: List[];
}) {
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <section>
          <TodoNav lists={lists} />
        </section>
        <h2>アーカイブ済み</h2>
        {archivedLists.length === 0 ? (
          <p>アーカイブ済みのリストはありません</p>
        ) : (
          <ul>
            {archivedLists.map((list) => (
              <li key={list.id}>
                <a href={`/lists/${list.id}`}>{list.name}</a>
              </li>
            ))}
          </ul>
        )}
        <Script src="/src/client.ts" />
      </main>
    </>
  );
}
