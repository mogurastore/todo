import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import app from "../index";
import { archiveListForUser, ensureDefaultList } from "../lib/lists";
import { todayDateString } from "../lib/todos";
import { createListId, createTodoId, formBody } from "../test/request";
import { createUserSession } from "../test/session";

function sectionFor(
  text: string,
  heading: string,
  otherHeading: string,
): string {
  const start = text.indexOf(heading);
  expect(start).not.toBe(-1);
  const other = text.indexOf(otherHeading);
  if (other === -1 || other < start) {
    return text.slice(start);
  }
  return text.slice(start, other);
}

describe("GET / completed split", () => {
  it("shows active and completed todos in separate sections", async () => {
    const { cookie } = await createUserSession("Completed Split User");
    const activeTitle = `active ${crypto.randomUUID()}`;
    const completedTitle = `completed ${crypto.randomUUID()}`;
    await createTodoId(cookie, activeTitle);
    const completedId = await createTodoId(cookie, completedTitle);

    const toggled = await app.request(`/todos/${completedId}/toggle`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ returnTo: "/all" }),
    });
    expect(toggled.status).toBe(200);

    const res = await app.request("/all", { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();

    expect(text).toContain("未完了");
    expect(text).toContain("完了済み");

    const activeSection = sectionFor(text, "未完了", "完了済み");
    const completedSection = sectionFor(text, "完了済み", "未完了");
    expect(activeSection).toContain(activeTitle);
    expect(activeSection).not.toContain(completedTitle);
    expect(completedSection).toContain(completedTitle);
    expect(completedSection).not.toContain(activeTitle);
  });

  it("shows both sections on /", async () => {
    const { cookie } = await createUserSession("Completed Split Focus User");
    const activeTitle = `focus active ${crypto.randomUUID()}`;
    const completedTitle = `focus completed ${crypto.randomUUID()}`;
    const activeId = await createTodoId(cookie, activeTitle);
    const completedId = await createTodoId(cookie, completedTitle);

    for (const id of [activeId, completedId]) {
      const marked = await app.request(`/todos/${id}/edit`, {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ isToday: "on" }),
      });
      expect(marked.status).toBe(200);
    }
    const toggled = await app.request(`/todos/${completedId}/toggle`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ returnTo: "/" }),
    });
    expect(toggled.status).toBe(200);

    const res = await app.request("/", { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();

    const activeSection = sectionFor(text, "未完了", "完了済み");
    const completedSection = sectionFor(text, "完了済み", "未完了");
    expect(activeSection).toContain(activeTitle);
    expect(activeSection).not.toContain(completedTitle);
    expect(completedSection).toContain(completedTitle);
    expect(completedSection).not.toContain(activeTitle);
  });
});

async function seedDisplayTodos(
  listId: number,
  prefix: string,
  options?: { focusDate?: string | null },
) {
  const orm = drizzle(env.DB, { schema });
  const base = new Date("2026-01-01T00:00:00.000Z");
  const rows = [
    {
      title: `${prefix}-active-0`,
      position: "a0000",
      isDone: false,
      updatedAt: base,
    },
    {
      title: `${prefix}-active-1`,
      position: "a0001",
      isDone: false,
      updatedAt: base,
    },
    ...Array.from({ length: 55 }, (_, i) => ({
      title: `${prefix}-done-${String(i).padStart(3, "0")}`,
      position: `b${String(i).padStart(4, "0")}`,
      isDone: true,
      updatedAt: new Date(base.getTime() + i * 60_000),
    })),
  ];
  for (const row of rows) {
    await orm.insert(schema.todo).values({
      listId,
      title: row.title,
      position: row.position,
      isDone: row.isDone,
      focusDate: options?.focusDate ?? null,
      updatedAt: row.updatedAt,
      createdAt: row.updatedAt,
    });
  }
}

describe("GET /all completed display limit", () => {
  it("shows at most 50 completed todos newest first with the total count in the heading", async () => {
    const { cookie, userId } = await createUserSession(
      "Completed Limit All User",
    );
    const list = await ensureDefaultList(env.DB, userId);
    await seedDisplayTodos(list.id, "all-limit");

    const res = await app.request("/all", { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();

    expect(text).toContain("完了済み (55)");
    expect(text).toContain("all-limit-active-0");
    expect(text).toContain("all-limit-active-1");
    const completedSection = sectionFor(text, "完了済み", "未完了");
    expect(completedSection).toContain("all-limit-done-054");
    expect(completedSection).toContain("all-limit-done-005");
    expect(completedSection).not.toContain("all-limit-done-004");
    expect(completedSection.match(/\/todos\/\d+\/edit\?/g)).toHaveLength(50);
    expect(completedSection.indexOf("all-limit-done-054")).toBeLessThan(
      completedSection.indexOf("all-limit-done-005"),
    );
  });
});

describe("GET / completed display limit", () => {
  it("shows at most 50 focused completed todos with the focused total count", async () => {
    const { cookie, userId } = await createUserSession(
      "Completed Limit Today User",
    );
    const list = await ensureDefaultList(env.DB, userId);
    const today = todayDateString(new Date());
    await seedDisplayTodos(list.id, "today-limit", { focusDate: today });
    const orm = drizzle(env.DB, { schema });
    const stamp = new Date("2027-01-01T00:00:00.000Z");
    await orm.insert(schema.todo).values({
      listId: list.id,
      title: "today-limit-unfocused-done",
      position: "c0000",
      isDone: true,
      updatedAt: stamp,
      createdAt: stamp,
    });

    const res = await app.request("/", { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();

    expect(text).toContain("完了済み (55)");
    expect(text).toContain("today-limit-active-0");
    expect(text).not.toContain("today-limit-unfocused-done");
    const completedSection = sectionFor(text, "完了済み", "未完了");
    expect(completedSection).toContain("today-limit-done-054");
    expect(completedSection).not.toContain("today-limit-done-004");
  });
});

describe("GET /lists/:id completed display limit", () => {
  it("shows at most 50 completed todos in the list with the total count", async () => {
    const { cookie } = await createUserSession("Completed Limit List User");
    const listId = await createListId(cookie, "limit-list");
    await seedDisplayTodos(listId, "list-limit");

    const res = await app.request(`/lists/${listId}`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();

    expect(text).toContain("完了済み (55)");
    expect(text).toContain("list-limit-active-0");
    const completedSection = sectionFor(text, "完了済み", "未完了");
    expect(completedSection).toContain("list-limit-done-054");
    expect(completedSection).not.toContain("list-limit-done-004");
  });

  it("shows at most 50 completed todos in an archived list with the total count", async () => {
    const { cookie, userId } = await createUserSession(
      "Completed Limit Archived User",
    );
    const listId = await createListId(cookie, "limit-archived-list");
    await seedDisplayTodos(listId, "archived-limit");
    await archiveListForUser(env.DB, listId, userId);

    const res = await app.request(`/lists/${listId}`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();

    expect(text).toContain("完了済み (55)");
    const completedSection = sectionFor(text, "完了済み", "未完了");
    expect(completedSection).toContain("archived-limit-done-054");
    expect(completedSection).not.toContain("archived-limit-done-004");
  });
});
