import { describe, expect, it } from "vitest";
import app from "../index";
import {
  createListId,
  createTodoId,
  createTodoInList,
  toggleToday,
} from "../test/request";
import { createUserSession } from "../test/session";

function countBadge(text: string): number {
  return [...text.matchAll(/todo-today-badge/g)].length;
}

describe("GET /all", () => {
  it("shows the today badge in the subline only for todos focused today", async () => {
    const { cookie } = await createUserSession("Today Badge All User");
    const todayTitle = `today badge ${crypto.randomUUID()}`;
    const plainTitle = `plain badge ${crypto.randomUUID()}`;
    const todayId = await createTodoId(cookie, todayTitle);
    await toggleToday(cookie, todayId, "/all");
    await createTodoId(cookie, plainTitle);

    const text = await (
      await app.request("/all", { headers: { cookie } })
    ).text();

    expect(countBadge(text)).toBe(1);
    expect(text).toMatch(
      /class="todo-two-line-sub">\s*<span class="todo-today-badge">今日の予定<\/span>/,
    );
  });
});

describe("GET /lists/:id", () => {
  it("shows the today badge in the subline only for todos focused today", async () => {
    const { cookie } = await createUserSession("Today Badge List User");
    const listId = await createListId(
      cookie,
      `badge list ${crypto.randomUUID()}`,
    );
    const todayTitle = `today in list ${crypto.randomUUID()}`;
    const plainTitle = `plain in list ${crypto.randomUUID()}`;
    const todayId = await createTodoInList(cookie, listId, todayTitle);
    await toggleToday(cookie, todayId, `/lists/${listId}`);
    await createTodoInList(cookie, listId, plainTitle);

    const text = await (
      await app.request(`/lists/${listId}`, { headers: { cookie } })
    ).text();

    expect(countBadge(text)).toBe(1);
    expect(text).toMatch(
      /class="todo-two-line-sub">\s*<span class="todo-today-badge">今日の予定<\/span>/,
    );
  });
});

describe("GET /", () => {
  it("does not show the today badge", async () => {
    const { cookie } = await createUserSession("Today Badge Top User");
    const todayId = await createTodoId(
      cookie,
      `today on top ${crypto.randomUUID()}`,
    );
    await toggleToday(cookie, todayId, "/");

    const text = await (await app.request("/", { headers: { cookie } })).text();

    expect(countBadge(text)).toBe(0);
  });
});
