import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { expect } from "vitest";
import * as schema from "../../auth-schema";
import app from "../index";
import { ensureDefaultList } from "../lib/lists";
import { updateTodo } from "../lib/todos";

export async function getDashboard(cookie: string): Promise<string> {
  const res = await app.request("/", { headers: { cookie } });
  expect(res.status).toBe(200);
  return res.text();
}

export function expectClientScriptOnce(text: string) {
  expect(text.split("client.ts")).toHaveLength(2);
}

export function formBody(params: Record<string, string>) {
  return new URLSearchParams(params).toString();
}

export function isTodayInputs(html: string): string[] {
  return html.match(/<input[^>]*name="isToday"[^>]*>/g) ?? [];
}

export function todoMenuFor(html: string, id: number): string {
  const start = html.indexOf(`id="todo-menu-${id}"`);
  expect(start).toBeGreaterThanOrEqual(0);
  return html.slice(start, html.indexOf("</ul>", start));
}

function todoIdsFromEditLinks(text: string): number[] {
  return [...text.matchAll(/\/todos\/(\d+)\/edit\?/g)].map((m) => Number(m[1]));
}

export async function createTodoId(
  cookie: string,
  title: string,
): Promise<number> {
  const created = await app.request("/todos", {
    method: "POST",
    headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody({ title, returnTo: "/all" }),
  });
  expect(created.status).toBe(302);
  const page = await app.request("/all", { headers: { cookie } });
  const text = await page.text();
  const ids = todoIdsFromEditLinks(text);
  expect(ids.length).toBeGreaterThan(0);
  return Math.max(...ids);
}

export async function createListId(
  cookie: string,
  name: string,
): Promise<number> {
  const res = await app.request("/lists", {
    method: "POST",
    headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody({ name }),
  });
  expect(res.status).toBe(302);
  const location = res.headers.get("location");
  if (!location) {
    throw new Error("location header is null");
  }
  return Number(location.split("/").pop());
}

export async function todoIdsOnPage(
  cookie: string,
  path: string,
): Promise<number[]> {
  const page = await app.request(path, { headers: { cookie } });
  expect(page.status).toBe(200);
  return todoIdsFromEditLinks(await page.text());
}

export async function todoIdsInList(
  cookie: string,
  listId: number,
): Promise<number[]> {
  return todoIdsOnPage(cookie, `/lists/${listId}`);
}

export async function createTodoInList(
  cookie: string,
  listId: number,
  title: string,
): Promise<number> {
  const created = await app.request("/todos", {
    method: "POST",
    headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody({ title, returnTo: `/lists/${listId}` }),
  });
  expect(created.status).toBe(302);
  const ids = await todoIdsInList(cookie, listId);
  expect(ids.length).toBeGreaterThan(0);
  return Math.max(...ids);
}

export async function toggleToday(
  cookie: string,
  id: number,
  returnTo?: string,
): Promise<Response> {
  const query =
    returnTo === undefined ? "" : `?returnTo=${encodeURIComponent(returnTo)}`;
  const res = await app.request(`/todos/${id}/toggle-today${query}`, {
    method: "POST",
    headers: { cookie },
  });
  expect(res.status).toBe(302);
  return res;
}

export async function moveTodoToTop(
  cookie: string,
  id: number,
  returnTo: string,
): Promise<Response> {
  const res = await app.request(
    `/todos/${id}/move-to-top?returnTo=${encodeURIComponent(returnTo)}`,
    {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ returnTo }),
    },
  );
  expect(res.status).toBe(302);
  return res;
}

export async function todoIdByTitle(
  cookie: string,
  title: string,
): Promise<number> {
  const page = await app.request("/all", { headers: { cookie } });
  const text = await page.text();
  const ids = todoIdsFromEditLinks(text);
  const orm = drizzle(env.DB, { schema });
  for (const id of ids) {
    const [row] = await orm
      .select()
      .from(schema.todo)
      .where(eq(schema.todo.id, id))
      .limit(1);
    if (row?.title === title) {
      return id;
    }
  }
  throw new Error(`todo not found: ${title}`);
}

async function createTodoWithDueDateEdit(
  cookie: string,
  title: string,
  params: Record<string, string>,
): Promise<number> {
  const id = await createTodoId(cookie, title);
  const res = await app.request(`/todos/${id}/edit/due-date`, {
    method: "POST",
    headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody(params),
  });
  expect(res.status).toBe(200);
  return id;
}

export async function createTodoWithDueDate(
  cookie: string,
  title: string,
  dueDate: string,
): Promise<number> {
  return createTodoWithDueDateEdit(cookie, title, { dueDate });
}

export async function createTodoWithWeeklyRecurrence(
  cookie: string,
  title: string,
  dueDate: string,
  weekday: string,
): Promise<number> {
  return createTodoWithDueDateEdit(cookie, title, {
    dueDate,
    recurrenceInterval: "1",
    recurrenceUnit: "week",
    recurrenceWeekdays: weekday,
  });
}

export async function editPageText(
  cookie: string,
  id: number,
): Promise<string> {
  const res = await app.request(`/todos/${id}/edit`, {
    headers: { cookie },
  });
  expect(res.status).toBe(200);
  return res.text();
}

export async function createTodoWithSubtasks(
  cookie: string,
  parentTitle: string,
  subtaskTitles: string[],
): Promise<{ todoId: number; subtaskIds: string[] }> {
  const todoId = await createTodoId(cookie, parentTitle);
  let subtaskIds: string[] = [];
  for (const subtaskTitle of [...subtaskTitles].reverse()) {
    const res = await app.request(`/todos/${todoId}/subtasks`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: subtaskTitle }),
    });
    expect(res.status).toBe(200);
    subtaskIds = [
      ...(await res.text()).matchAll(/\/subtasks\/(\d+)\/toggle/g),
    ].map((m) => m[1]);
  }
  expect(subtaskIds).toHaveLength(subtaskTitles.length);
  return { todoId, subtaskIds };
}

export async function insertTodos(
  listId: number,
  rows: Array<{
    title: string;
    position: string;
    isDone: boolean;
    updatedAt: Date;
    focusDate?: string | null;
  }>,
) {
  const orm = drizzle(env.DB, { schema });
  for (const row of rows) {
    await orm.insert(schema.todo).values({
      listId,
      title: row.title,
      position: row.position,
      isDone: row.isDone,
      focusDate: row.focusDate ?? null,
      updatedAt: row.updatedAt,
      createdAt: row.updatedAt,
    });
  }
}

export async function setFocusDate(
  userId: number,
  todoId: number,
  focusDate: string | null,
) {
  const orm = drizzle(env.DB, { schema });
  const list = await ensureDefaultList(env.DB, userId);
  const [existing] = await orm
    .select()
    .from(schema.todo)
    .where(eq(schema.todo.id, todoId))
    .limit(1);
  await updateTodo(env.DB, todoId, list.userId, {
    title: existing.title,
    memo: existing.memo,
    dueDate: existing.dueDate,
    focusDate,
    recurrenceInterval: existing.recurrenceInterval,
    recurrenceUnit: existing.recurrenceUnit,
    recurrenceWeekdays: existing.recurrenceWeekdays,
  });
}
