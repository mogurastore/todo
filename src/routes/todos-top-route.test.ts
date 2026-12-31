import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  createListId,
  createTodoInList,
  formBody,
  moveTodoToTop,
  todoIdsInList,
  todoIdsOnPage,
  todoMenuFor,
  toggleToday,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /todos/:id/move-to-top", () => {
  let cookie: string;
  let listId: number;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Top User")).cookie;
    listId = await createListId(cookie, `top ${crypto.randomUUID()}`);
  });

  it("shows the move-to-top menu item in the list action menu but not on the edit page", async () => {
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: `top button ${crypto.randomUUID()}`,
        returnTo: `/lists/${listId}`,
      }),
    });
    const ids = await todoIdsInList(cookie, listId);
    const id = ids[0];

    const listRes = await app.request(`/lists/${listId}`, {
      headers: { cookie },
    });
    expect(listRes.status).toBe(200);
    const listText = await listRes.text();
    const menu = todoMenuFor(listText, id);
    expect(menu).toContain(
      `action="/todos/${id}/move-to-top?returnTo=${encodeURIComponent(`/lists/${listId}`)}"`,
    );
    expect(menu).toContain("一番上に並び替える");

    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(`/todos/${id}/move-to-top`);
    expect(text).not.toContain("一番上");
  });

  it("redirects back after moving a todo to the top", async () => {
    const targetList = await createListId(
      cookie,
      `top order ${crypto.randomUUID()}`,
    );
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: `top first ${crypto.randomUUID()}`,
        returnTo: `/lists/${targetList}`,
      }),
    });
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: `top second ${crypto.randomUUID()}`,
        returnTo: `/lists/${targetList}`,
      }),
    });
    const ids = await todoIdsInList(cookie, targetList);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    const olderId = ids[ids.length - 1];
    const res = await moveTodoToTop(cookie, olderId, `/lists/${targetList}`);
    expect(res.headers.get("location")).toBe(`/lists/${targetList}`);
  });

  it("on /, moves a todo that is first among today's todos ahead of an undisplayed todo ahead of it in its list", async () => {
    const { cookie: todayCookie } = await createUserSession(
      "Top Today Leapfrog User",
    );
    const aList = await createListId(
      todayCookie,
      `top today leap a ${crypto.randomUUID()}`,
    );
    const bList = await createListId(
      todayCookie,
      `top today leap b ${crypto.randomUUID()}`,
    );
    const aOldId = await createTodoInList(
      todayCookie,
      aList,
      `today leap a old ${crypto.randomUUID()}`,
    );
    const bOldId = await createTodoInList(
      todayCookie,
      bList,
      `today leap b old ${crypto.randomUUID()}`,
    );
    const bNewId = await createTodoInList(
      todayCookie,
      bList,
      `today leap b new ${crypto.randomUUID()}`,
    );
    const aTargetId = await createTodoInList(
      todayCookie,
      aList,
      `today leap a target ${crypto.randomUUID()}`,
    );
    const aPlainId = await createTodoInList(
      todayCookie,
      aList,
      `today leap a plain ${crypto.randomUUID()}`,
    );
    for (const id of [aOldId, aTargetId, bOldId, bNewId]) {
      await toggleToday(todayCookie, id, "/all");
    }
    const todayBefore = await todoIdsOnPage(todayCookie, "/");
    expect(todayBefore).toEqual([aTargetId, bNewId, bOldId, aOldId]);
    const allBefore = await todoIdsOnPage(todayCookie, "/all");
    expect(allBefore).toEqual([aPlainId, aTargetId, bNewId, bOldId, aOldId]);

    await moveTodoToTop(todayCookie, aTargetId, "/");
    expect(await todoIdsOnPage(todayCookie, "/")).toEqual(todayBefore);
    expect(await todoIdsOnPage(todayCookie, "/all")).toEqual([
      aTargetId,
      aPlainId,
      bNewId,
      bOldId,
      aOldId,
    ]);
  });

  it("shows the move-to-top menu item in the action menu on cross-list pages", async () => {
    const { cookie: menuCookie } = await createUserSession("Top Menu User");
    const menuList = await createListId(
      menuCookie,
      `top menu ${crypto.randomUUID()}`,
    );
    const id = await createTodoInList(
      menuCookie,
      menuList,
      `top menu todo ${crypto.randomUUID()}`,
    );
    await toggleToday(menuCookie, id, "/all");

    const allRes = await app.request("/all", {
      headers: { cookie: menuCookie },
    });
    expect(allRes.status).toBe(200);
    const allMenu = todoMenuFor(await allRes.text(), id);
    expect(allMenu).toContain(
      `action="/todos/${id}/move-to-top?returnTo=${encodeURIComponent("/all")}"`,
    );
    expect(allMenu).toContain("一番上に並び替える");

    const todayRes = await app.request("/", {
      headers: { cookie: menuCookie },
    });
    expect(todayRes.status).toBe(200);
    const todayMenu = todoMenuFor(await todayRes.text(), id);
    expect(todayMenu).toContain(
      `action="/todos/${id}/move-to-top?returnTo=${encodeURIComponent("/")}"`,
    );
    expect(todayMenu).toContain("一番上に並び替える");
  });

  it("returns 404 for another user's todo", async () => {
    const alice = (await createUserSession("Top Alice")).cookie;
    const bob = (await createUserSession("Top Bob")).cookie;
    const aliceList = await createListId(
      alice,
      `alice top ${crypto.randomUUID()}`,
    );
    await app.request("/todos", {
      method: "POST",
      headers: {
        cookie: alice,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({
        title: `alice top todo ${crypto.randomUUID()}`,
        returnTo: `/lists/${aliceList}`,
      }),
    });
    const ids = await todoIdsInList(alice, aliceList);
    const res = await app.request(`/todos/${ids[0]}/move-to-top`, {
      method: "POST",
      headers: {
        cookie: bob,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "",
    });
    expect(res.status).toBe(404);
  });
});
