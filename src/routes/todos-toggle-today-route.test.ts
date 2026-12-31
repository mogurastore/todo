import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { todayDateString, yesterdayDateString } from "../lib/todos";
import {
  createListId,
  createTodoId,
  createTodoInList,
  setFocusDate,
  todoMenuFor,
  toggleToday,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /todos/:id/toggle-today", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Toggle Today User")).cookie;
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/toggle-today", { method: "POST" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("redirects back to returnTo when adding a todo to today", async () => {
    const id = await createTodoId(
      cookie,
      `toggle today add ${crypto.randomUUID()}`,
    );

    const res = await toggleToday(cookie, id, "/all");
    expect(res.headers.get("location")).toBe("/all");
  });

  it("shows the add label before adding and the remove label after adding", async () => {
    const { cookie: menuCookie } = await createUserSession(
      "Toggle Today Menu User",
    );
    const title = `toggle today menu ${crypto.randomUUID()}`;
    const id = await createTodoId(menuCookie, title);

    const beforeText = await (
      await app.request("/all", { headers: { cookie: menuCookie } })
    ).text();
    const beforeMenu = todoMenuFor(beforeText, id);
    expect(beforeMenu).toContain(`action="/todos/${id}/toggle-today`);
    expect(beforeMenu).toContain("returnTo=%2Fall");
    expect(beforeMenu).toContain("今日の予定に入れる");
    expect(beforeMenu).not.toContain("今日の予定からはずす");

    await toggleToday(menuCookie, id, "/all");

    const afterText = await (
      await app.request("/all", { headers: { cookie: menuCookie } })
    ).text();
    const afterMenu = todoMenuFor(afterText, id);
    expect(afterMenu).toContain("今日の予定からはずす");
    expect(afterMenu).not.toContain("今日の予定に入れる");
  });

  it("shows the remove label on / and redirects back when removing from today", async () => {
    const { cookie: removeCookie } = await createUserSession(
      "Toggle Today Remove User",
    );
    const title = `toggle today remove ${crypto.randomUUID()}`;
    const id = await createTodoId(removeCookie, title);

    const added = await toggleToday(removeCookie, id, "/");
    expect(added.headers.get("location")).toBe("/");
    const todayText = await (
      await app.request("/", { headers: { cookie: removeCookie } })
    ).text();
    expect(todayText).toContain(title);
    const todayMenu = todoMenuFor(todayText, id);
    expect(todayMenu).toContain(`action="/todos/${id}/toggle-today`);
    expect(todayMenu).toContain("returnTo=%2F");
    expect(todayMenu).toContain("今日の予定からはずす");

    const removed = await toggleToday(removeCookie, id, "/");
    expect(removed.headers.get("location")).toBe("/");
  });

  it("treats a yesterday-focus todo as not in today", async () => {
    const { cookie: carryCookie, userId } = await createUserSession(
      "Toggle Today Carryover User",
    );
    const title = `toggle today carry ${crypto.randomUUID()}`;
    const id = await createTodoId(carryCookie, title);
    await setFocusDate(
      userId,
      id,
      yesterdayDateString(todayDateString(new Date())),
    );

    const allText = await (
      await app.request("/all", { headers: { cookie: carryCookie } })
    ).text();
    expect(todoMenuFor(allText, id)).toContain("今日の予定に入れる");
    expect(
      await (
        await app.request("/", { headers: { cookie: carryCookie } })
      ).text(),
    ).not.toContain(title);

    await toggleToday(carryCookie, id, "/all");
    expect(
      await (
        await app.request("/", { headers: { cookie: carryCookie } })
      ).text(),
    ).toContain(title);
  });

  it("returns 404 for another users todo", async () => {
    const alice = (await createUserSession("Toggle Today Alice")).cookie;
    const bob = (await createUserSession("Toggle Today Bob")).cookie;
    const id = await createTodoId(
      alice,
      `alice toggle today secret ${crypto.randomUUID()}`,
    );

    const res = await app.request(`/todos/${id}/toggle-today`, {
      method: "POST",
      headers: { cookie: bob },
    });
    expect(res.status).toBe(404);
  });

  it("falls back to / for a missing returnTo and honors list returnTo", async () => {
    const { cookie: returnCookie } = await createUserSession(
      "Toggle Today Return User",
    );
    const title = `toggle today return ${crypto.randomUUID()}`;
    const id = await createTodoId(returnCookie, title);

    const missing = await toggleToday(returnCookie, id);
    expect(missing.headers.get("location")).toBe("/");

    const listId = await createListId(
      returnCookie,
      `toggle today return list ${crypto.randomUUID()}`,
    );
    const listTitle = `toggle today list todo ${crypto.randomUUID()}`;
    const listTodoId = await createTodoInList(returnCookie, listId, listTitle);

    const toList = await toggleToday(
      returnCookie,
      listTodoId,
      `/lists/${listId}`,
    );
    expect(toList.headers.get("location")).toBe(`/lists/${listId}`);

    const listPageText = await (
      await app.request(`/lists/${listId}`, {
        headers: { cookie: returnCookie },
      })
    ).text();
    const listMenu = todoMenuFor(listPageText, listTodoId);
    expect(listMenu).toContain(`action="/todos/${listTodoId}/toggle-today`);
    expect(listMenu).toContain(
      `returnTo=${encodeURIComponent(`/lists/${listId}`)}`,
    );
    expect(listMenu).toContain("今日の予定からはずす");
  });
});
