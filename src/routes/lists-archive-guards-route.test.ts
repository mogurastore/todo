import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import app from "../index";
import { archiveListForUser, ensureDefaultList } from "../lib/lists";
import { createUserSession } from "../test/session";

describe("GET /lists/:id archived", () => {
  it("shows rename, create form, toggle and todo menu but keeps unarchive and delete", async () => {
    const { cookie, userId } = await createUserSession("Guard UI Readonly");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "guard-ui-readonly",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const { createTodo } = await import("../lib/todos");
    const todo = await createTodo(env.DB, second.id, "toggle me");
    await archiveListForUser(env.DB, second.id, user.id);

    const res = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    const checkbox = text.match(
      new RegExp(`<input[^>]*hx-post="/todos/${todo.id}/toggle"[^>]*>`),
    );
    expect(checkbox?.[0]).toContain('type="checkbox"');
    expect(checkbox?.[0]).not.toContain("disabled");
    expect(text).toContain("toggle meの操作");
    expect(text).toContain("list-rename-dialog");
    expect(text).toContain("名前を変更");
    expect(text).toContain('action="/todos"');
    expect(text).not.toContain("todo-two-line-edit");
    expect(text).toContain("アーカイブ解除");
    expect(text).toContain("list-unarchive-dialog");
    expect(text).toContain(`/lists/${second.id}/unarchive`);
    expect(text).toContain("list-delete-dialog");
    expect(text).toContain(`/lists/${second.id}/delete`);
  });
});

describe("GET /todos/:id/full-edit archived", () => {
  it("shows GET edit for a todo in an archived list with its list selected", async () => {
    const { cookie, userId } = await createUserSession(
      "Guard Get Edit Archived",
    );
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "guard-get-edit",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const { createTodo } = await import("../lib/todos");
    const todo = await createTodo(env.DB, second.id, "get edit me");
    await archiveListForUser(env.DB, second.id, user.id);

    const res = await app.request(`/todos/${todo.id}/full-edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("get edit me");
    expect(text).toContain("guard-get-edit");
  });
});
