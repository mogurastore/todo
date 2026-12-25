import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { todayDateString, yesterdayDateString } from "../lib/todos";
import {
  createListId,
  createTodoId,
  createTodoInList,
  formBody,
  setFocusDate,
  toggleToday,
} from "../test/request";
import { createUserSession } from "../test/session";

function menuFor(html: string, id: number): string {
  const start = html.indexOf(`id="todo-menu-${id}"`);
  expect(start).toBeGreaterThanOrEqual(0);
  return html.slice(start, html.indexOf("</ul>", start));
}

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

  it("adds a todo to today and redirects back to returnTo", async () => {
    const title = `toggle today add ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);

    const res = await toggleToday(cookie, id, "/all");
    expect(res.headers.get("location")).toBe("/all");

    const todayText = await (
      await app.request("/", { headers: { cookie } })
    ).text();
    expect(todayText).toContain(title);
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
    const beforeMenu = menuFor(beforeText, id);
    expect(beforeMenu).toContain(`action="/todos/${id}/toggle-today`);
    expect(beforeMenu).toContain("returnTo=%2Fall");
    expect(beforeMenu).toContain("今日の予定に入れる");
    expect(beforeMenu).not.toContain("今日の予定からはずす");

    await toggleToday(menuCookie, id, "/all");

    const afterText = await (
      await app.request("/all", { headers: { cookie: menuCookie } })
    ).text();
    const afterMenu = menuFor(afterText, id);
    expect(afterMenu).toContain("今日の予定からはずす");
    expect(afterMenu).not.toContain("今日の予定に入れる");
  });

  it("removes a todo from today so it leaves the today-only list", async () => {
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
    const todayMenu = menuFor(todayText, id);
    expect(todayMenu).toContain(`action="/todos/${id}/toggle-today`);
    expect(todayMenu).toContain("returnTo=%2F");
    expect(todayMenu).toContain("今日の予定からはずす");

    const removed = await toggleToday(removeCookie, id, "/");
    expect(removed.headers.get("location")).toBe("/");
    expect(
      await (
        await app.request("/", { headers: { cookie: removeCookie } })
      ).text(),
    ).not.toContain(title);
    expect(
      await (
        await app.request("/all", { headers: { cookie: removeCookie } })
      ).text(),
    ).toContain(title);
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
    expect(menuFor(allText, id)).toContain("今日の予定に入れる");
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

  it("toggles a completed todo as well", async () => {
    const { cookie: doneCookie } = await createUserSession(
      "Toggle Today Done User",
    );
    const title = `toggle today done ${crypto.randomUUID()}`;
    const id = await createTodoId(doneCookie, title);

    const done = await app.request(`/todos/${id}/toggle`, {
      method: "POST",
      headers: {
        cookie: doneCookie,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ returnTo: "/all" }),
    });
    expect(done.status).toBe(200);

    const doneAllText = await (
      await app.request("/all", { headers: { cookie: doneCookie } })
    ).text();
    expect(menuFor(doneAllText, id)).toContain(
      `action="/todos/${id}/toggle-today`,
    );

    await toggleToday(doneCookie, id, "/all");
    const todayText = await (
      await app.request("/", { headers: { cookie: doneCookie } })
    ).text();
    expect(todayText).toContain(title);
    expect(todayText).toContain("未完了に戻す");

    await toggleToday(doneCookie, id, "/all");
    expect(
      await (
        await app.request("/", { headers: { cookie: doneCookie } })
      ).text(),
    ).not.toContain(title);
  });

  it("returns 404 for another users todo without changing it", async () => {
    const alice = (await createUserSession("Toggle Today Alice")).cookie;
    const bob = (await createUserSession("Toggle Today Bob")).cookie;
    const title = `alice toggle today secret ${crypto.randomUUID()}`;
    const id = await createTodoId(alice, title);

    const res = await app.request(`/todos/${id}/toggle-today`, {
      method: "POST",
      headers: { cookie: bob },
    });
    expect(res.status).toBe(404);
    expect(
      await (await app.request("/", { headers: { cookie: alice } })).text(),
    ).not.toContain(title);
  });

  it("returns 404 for a missing or invalid id", async () => {
    const missing = await app.request("/todos/999999/toggle-today", {
      method: "POST",
      headers: { cookie },
    });
    expect(missing.status).toBe(404);

    const invalid = await app.request("/todos/not-a-number/toggle-today", {
      method: "POST",
      headers: { cookie },
    });
    expect(invalid.status).toBe(404);
  });

  it("allows todos in archived lists but keeps them hidden from today", async () => {
    const { cookie: archivedCookie } = await createUserSession(
      "Toggle Today Archived User",
    );
    const listId = await createListId(
      archivedCookie,
      `toggle today archived ${crypto.randomUUID()}`,
    );
    const title = `toggle today archived todo ${crypto.randomUUID()}`;
    const id = await createTodoInList(archivedCookie, listId, title);

    const archived = await app.request(`/lists/${listId}/archive`, {
      method: "POST",
      headers: { cookie: archivedCookie },
    });
    expect(archived.status).toBe(302);

    const res = await app.request(
      `/todos/${id}/toggle-today?returnTo=${encodeURIComponent(`/lists/${listId}`)}`,
      { method: "POST", headers: { cookie: archivedCookie } },
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/lists/${listId}`);
    expect(
      await (
        await app.request("/", { headers: { cookie: archivedCookie } })
      ).text(),
    ).not.toContain(title);

    const unarchived = await app.request(`/lists/${listId}/unarchive`, {
      method: "POST",
      headers: { cookie: archivedCookie },
    });
    expect(unarchived.status).toBe(302);
    expect(
      await (
        await app.request("/", { headers: { cookie: archivedCookie } })
      ).text(),
    ).toContain(title);
  });

  it("falls back to / for a missing or invalid returnTo and honors list returnTo", async () => {
    const { cookie: returnCookie } = await createUserSession(
      "Toggle Today Return User",
    );
    const title = `toggle today return ${crypto.randomUUID()}`;
    const id = await createTodoId(returnCookie, title);

    const missing = await toggleToday(returnCookie, id);
    expect(missing.headers.get("location")).toBe("/");

    const invalid = await toggleToday(returnCookie, id, "https://evil.example");
    expect(invalid.headers.get("location")).toBe("/");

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
    const listMenu = menuFor(listPageText, listTodoId);
    expect(listMenu).toContain(`action="/todos/${listTodoId}/toggle-today`);
    expect(listMenu).toContain(
      `returnTo=${encodeURIComponent(`/lists/${listId}`)}`,
    );
    expect(listMenu).toContain("今日の予定からはずす");
  });
});
