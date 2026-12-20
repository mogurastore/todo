import { Script } from "vite-ssr-components/hono";
import type { List } from "../lib/lists";
import { SiteHeader } from "./layout";
import { TodoNav } from "./todo-list";

export function ListNewPage({
  lists,
  error,
  nameValue,
}: {
  lists: List[];
  error?: string;
  nameValue?: string;
}) {
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <section>
          <TodoNav lists={lists} />
        </section>
        <h3>リストの作成</h3>
        {error ? <p role="alert">{error}</p> : null}
        <form method="post" action="/lists">
          <label>
            リスト名
            <input
              type="text"
              name="name"
              aria-label="リスト名"
              value={nameValue ?? ""}
            />
          </label>
          <button type="submit">作成</button>
        </form>
        <Script src="/src/client.ts" />
      </main>
    </>
  );
}
