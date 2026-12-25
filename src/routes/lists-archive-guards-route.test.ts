import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import app from "../index";
import { archiveListForUser, ensureDefaultList } from "../lib/lists";
import { formBody } from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /lists/:id/rename archived", () => {
  it("renames a list while archived", async () => {
    const { cookie, userId } = await createUserSession("Guard Rename Http");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "guard-rename-http",
        isDefault: false,
        position: "a1",
      })
      .returning();
    await archiveListForUser(env.DB, second.id, user.id);

    const res = await app.request(`/lists/${second.id}/rename`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "changed" }),
    });
    expect(res.status).toBe(302);
    const detail = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    expect(await detail.text()).toContain("changed");
  });
});

describe("POST /todos archived target", () => {
  it("creates a todo in an archived list and keeps its header on invalid input", async () => {
    const { cookie, userId } = await createUserSession("Guard Create Http");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "guard-create",
        isDefault: false,
        position: "a1",
      })
      .returning();
    await archiveListForUser(env.DB, second.id, user.id);

    const title = `created in archived ${crypto.randomUUID()}`;
    const res = await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, returnTo: `/lists/${second.id}` }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/lists/${second.id}`);

    const rows = await orm
      .select()
      .from(schema.todo)
      .where(eq(schema.todo.listId, second.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe(title);

    const invalid = await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "   ", returnTo: `/lists/${second.id}` }),
    });
    expect(invalid.status).toBe(400);
    const invalidText = await invalid.text();
    expect(invalidText).toContain("タイトルを入力してください");
    expect(invalidText).toContain("guard-create");
    expect(invalidText).toContain(`${title}の操作`);
  });
});

describe("POST /todos/:id/full-edit archived", () => {
  it("edits a todo in an archived list without moving it", async () => {
    const { cookie, userId } = await createUserSession("Guard Edit Archived");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "guard-edit",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const { createTodo } = await import("../lib/todos");
    const todo = await createTodo(env.DB, second.id, "edit me");
    await archiveListForUser(env.DB, second.id, user.id);

    const res = await app.request(`/todos/${todo.id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "changed", newSubtaskTitle: "sub in archived" }),
    });
    expect(res.status).toBe(302);

    const [kept] = await orm
      .select()
      .from(schema.todo)
      .where(eq(schema.todo.id, todo.id))
      .limit(1);
    expect(kept.title).toBe("changed");
    expect(kept.listId).toBe(second.id);
    const subtasks = await orm
      .select()
      .from(schema.subtask)
      .where(eq(schema.subtask.todoId, todo.id));
    expect(subtasks.map((s) => s.title)).toEqual(["sub in archived"]);
  });

  it("moves a todo into an archived list", async () => {
    const { cookie, userId } = await createUserSession("Guard Move Archived");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [active] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "guard-move-active",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const [archived] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "guard-move-archived",
        isDefault: false,
        position: "a2",
      })
      .returning();
    const { createTodo } = await import("../lib/todos");
    const todo = await createTodo(env.DB, active.id, "move me");
    await archiveListForUser(env.DB, archived.id, user.id);

    const editPage = await app.request(`/todos/${todo.id}/full-edit`, {
      headers: { cookie },
    });
    expect(editPage.status).toBe(200);
    expect(await editPage.text()).toContain("guard-move-archived");

    const res = await app.request(`/todos/${todo.id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "move me", listId: String(archived.id) }),
    });
    expect(res.status).toBe(302);

    const [kept] = await orm
      .select()
      .from(schema.todo)
      .where(eq(schema.todo.id, todo.id))
      .limit(1);
    expect(kept.listId).toBe(archived.id);
  });
});

describe("POST /lists/:id/delete allows archived with cascade", () => {
  it("deletes an archived list with todos and subtasks", async () => {
    const { cookie, userId } = await createUserSession("Guard Delete Archived");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "guard-delete-archived",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const [todo] = await orm
      .insert(schema.todo)
      .values({ listId: second.id, title: "todo in archived", position: "a0" })
      .returning();
    await orm
      .insert(schema.subtask)
      .values({ todoId: todo.id, title: "sub", position: "a0" });
    await archiveListForUser(env.DB, second.id, user.id);

    const res = await app.request(`/lists/${second.id}/delete`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/all");
    expect(
      await orm.select().from(schema.list).where(eq(schema.list.id, second.id)),
    ).toHaveLength(0);
    expect(
      await orm.select().from(schema.todo).where(eq(schema.todo.id, todo.id)),
    ).toHaveLength(0);
    expect(
      await orm
        .select()
        .from(schema.subtask)
        .where(eq(schema.subtask.todoId, todo.id)),
    ).toHaveLength(0);
  });

  it("refuses other users list and unknown with 404", async () => {
    const alice = await createUserSession("Guard Delete Alice");
    const bob = await createUserSession("Guard Delete Bob");
    const orm = drizzle(env.DB, { schema });
    await ensureDefaultList(env.DB, alice.userId);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: alice.userId,
        name: "alice delete guard",
        isDefault: false,
        position: "a1",
      })
      .returning();

    const other = await app.request(`/lists/${second.id}/delete`, {
      method: "POST",
      headers: { cookie: bob.cookie },
    });
    expect(other.status).toBe(404);

    const unknown = await app.request("/lists/999999999/delete", {
      method: "POST",
      headers: { cookie: alice.cookie },
    });
    expect(unknown.status).toBe(404);
  });
});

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

describe("POST /todos/:id/toggle archived", () => {
  it("allows toggle for a todo in an archived list", async () => {
    const { cookie, userId } = await createUserSession("Guard Toggle Archived");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "guard-toggle",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const { createTodo } = await import("../lib/todos");
    const todo = await createTodo(env.DB, second.id, "toggle me");
    await archiveListForUser(env.DB, second.id, user.id);

    const res = await app.request(`/todos/${todo.id}/toggle`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ returnTo: `/lists/${second.id}` }),
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("toggle meの操作");

    const [kept] = await orm
      .select()
      .from(schema.todo)
      .where(eq(schema.todo.id, todo.id))
      .limit(1);
    expect(kept.isDone).toBe(true);
  });
});

describe("POST /todos/:id/delete archived", () => {
  it("allows single todo delete in an archived list", async () => {
    const { cookie, userId } = await createUserSession(
      "Guard Todo Delete Archived",
    );
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "guard-todo-delete",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const { createTodo } = await import("../lib/todos");
    const todo = await createTodo(env.DB, second.id, "delete me");
    await archiveListForUser(env.DB, second.id, user.id);

    const res = await app.request(`/todos/${todo.id}/delete`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(302);

    expect(
      await orm.select().from(schema.todo).where(eq(schema.todo.id, todo.id)),
    ).toHaveLength(0);
  });
});
