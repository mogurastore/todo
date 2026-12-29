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
  toggleTodoDone,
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

  it("moves the specified todo to the top of its list", async () => {
    const targetList = await createListId(
      cookie,
      `top order ${crypto.randomUUID()}`,
    );
    const firstTitle = `top first ${crypto.randomUUID()}`;
    const secondTitle = `top second ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: firstTitle, returnTo: `/lists/${targetList}` }),
    });
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: secondTitle, returnTo: `/lists/${targetList}` }),
    });
    let ids = await todoIdsInList(cookie, targetList);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    const olderId = ids[ids.length - 1];
    await moveTodoToTop(cookie, olderId, `/lists/${targetList}`);
    ids = await todoIdsInList(cookie, targetList);
    expect(ids[0]).toBe(olderId);
    const page = await app.request(`/lists/${targetList}`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text.indexOf(firstTitle)).toBeLessThan(text.indexOf(secondTitle));
  });

  it("does not change the order when the todo is already at the top", async () => {
    const targetList = await createListId(
      cookie,
      `top noop ${crypto.randomUUID()}`,
    );
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: `top noop first ${crypto.randomUUID()}`,
        returnTo: `/lists/${targetList}`,
      }),
    });
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: `top noop second ${crypto.randomUUID()}`,
        returnTo: `/lists/${targetList}`,
      }),
    });
    const before = await todoIdsInList(cookie, targetList);
    await moveTodoToTop(cookie, before[0], `/lists/${targetList}`);
    const after = await todoIdsInList(cookie, targetList);
    expect(after).toEqual(before);
  });

  it("moves the todo to the top even when the list is archived", async () => {
    const targetList = await createListId(
      cookie,
      `top archived ${crypto.randomUUID()}`,
    );
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: `top archived first ${crypto.randomUUID()}`,
        returnTo: `/lists/${targetList}`,
      }),
    });
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: `top archived second ${crypto.randomUUID()}`,
        returnTo: `/lists/${targetList}`,
      }),
    });
    const ids = await todoIdsInList(cookie, targetList);
    const olderId = ids[ids.length - 1];
    await app.request(`/lists/${targetList}/archive`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: "",
    });
    await moveTodoToTop(cookie, olderId, `/lists/${targetList}`);
    const after = await todoIdsInList(cookie, targetList);
    expect(after[0]).toBe(olderId);
  });

  it("on /all, moves a todo that is first in its own list but not first on the page to the top", async () => {
    const { cookie: allCookie } = await createUserSession("Top All User");
    const aList = await createListId(
      allCookie,
      `top all a ${crypto.randomUUID()}`,
    );
    const bList = await createListId(
      allCookie,
      `top all b ${crypto.randomUUID()}`,
    );
    const aOldId = await createTodoInList(
      allCookie,
      aList,
      `all a old ${crypto.randomUUID()}`,
    );
    const aNewId = await createTodoInList(
      allCookie,
      aList,
      `all a new ${crypto.randomUUID()}`,
    );
    const bOldId = await createTodoInList(
      allCookie,
      bList,
      `all b old ${crypto.randomUUID()}`,
    );
    const bNewId = await createTodoInList(
      allCookie,
      bList,
      `all b new ${crypto.randomUUID()}`,
    );
    expect(await todoIdsInList(allCookie, bList)).toEqual([bNewId, bOldId]);
    expect(await todoIdsOnPage(allCookie, "/all")).toEqual([
      aNewId,
      bNewId,
      aOldId,
      bOldId,
    ]);

    const res = await moveTodoToTop(allCookie, bNewId, "/all");
    expect(res.headers.get("location")).toBe("/all");
    expect(await todoIdsOnPage(allCookie, "/all")).toEqual([
      bNewId,
      aNewId,
      aOldId,
      bOldId,
    ]);
    expect(await todoIdsInList(allCookie, bList)).toEqual([bNewId, bOldId]);
  });

  it("on /all, does not change the order when the todo is already first on the page", async () => {
    const { cookie: allCookie } = await createUserSession("Top All Noop User");
    const aList = await createListId(
      allCookie,
      `top all noop a ${crypto.randomUUID()}`,
    );
    const bList = await createListId(
      allCookie,
      `top all noop b ${crypto.randomUUID()}`,
    );
    const aOldId = await createTodoInList(
      allCookie,
      aList,
      `all noop a old ${crypto.randomUUID()}`,
    );
    const aNewId = await createTodoInList(
      allCookie,
      aList,
      `all noop a new ${crypto.randomUUID()}`,
    );
    const bOldId = await createTodoInList(
      allCookie,
      bList,
      `all noop b old ${crypto.randomUUID()}`,
    );
    const bNewId = await createTodoInList(
      allCookie,
      bList,
      `all noop b new ${crypto.randomUUID()}`,
    );
    const before = await todoIdsOnPage(allCookie, "/all");
    expect(before).toEqual([aNewId, bNewId, aOldId, bOldId]);

    await moveTodoToTop(allCookie, aNewId, "/all");
    expect(await todoIdsOnPage(allCookie, "/all")).toEqual(before);
  });

  it("on /, moves a today todo that is not first among today's todos to the top", async () => {
    const { cookie: todayCookie } = await createUserSession("Top Today User");
    const aList = await createListId(
      todayCookie,
      `top today a ${crypto.randomUUID()}`,
    );
    const bList = await createListId(
      todayCookie,
      `top today b ${crypto.randomUUID()}`,
    );
    const aOldId = await createTodoInList(
      todayCookie,
      aList,
      `today a old ${crypto.randomUUID()}`,
    );
    const aNewId = await createTodoInList(
      todayCookie,
      aList,
      `today a new ${crypto.randomUUID()}`,
    );
    const bOldId = await createTodoInList(
      todayCookie,
      bList,
      `today b old ${crypto.randomUUID()}`,
    );
    const bTargetId = await createTodoInList(
      todayCookie,
      bList,
      `today b target ${crypto.randomUUID()}`,
    );
    await createTodoInList(
      todayCookie,
      aList,
      `today a plain ${crypto.randomUUID()}`,
    );
    for (const id of [aOldId, aNewId, bOldId, bTargetId]) {
      await toggleToday(todayCookie, id, "/all");
    }
    expect(await todoIdsOnPage(todayCookie, "/")).toEqual([
      aNewId,
      bTargetId,
      aOldId,
      bOldId,
    ]);

    const res = await moveTodoToTop(todayCookie, bTargetId, "/");
    expect(res.headers.get("location")).toBe("/");
    expect(await todoIdsOnPage(todayCookie, "/")).toEqual([
      bTargetId,
      aNewId,
      aOldId,
      bOldId,
    ]);
  });

  it("on /, does not change the order when the todo is already first among today's todos despite an undisplayed todo ahead of it in its list", async () => {
    const { cookie: todayCookie } = await createUserSession(
      "Top Today Noop User",
    );
    const aList = await createListId(
      todayCookie,
      `top today noop a ${crypto.randomUUID()}`,
    );
    const bList = await createListId(
      todayCookie,
      `top today noop b ${crypto.randomUUID()}`,
    );
    const aOldId = await createTodoInList(
      todayCookie,
      aList,
      `today noop a old ${crypto.randomUUID()}`,
    );
    const aTargetId = await createTodoInList(
      todayCookie,
      aList,
      `today noop a target ${crypto.randomUUID()}`,
    );
    const bOldId = await createTodoInList(
      todayCookie,
      bList,
      `today noop b old ${crypto.randomUUID()}`,
    );
    const bNewId = await createTodoInList(
      todayCookie,
      bList,
      `today noop b new ${crypto.randomUUID()}`,
    );
    const aPlainId = await createTodoInList(
      todayCookie,
      aList,
      `today noop a plain ${crypto.randomUUID()}`,
    );
    for (const id of [aOldId, aTargetId, bOldId, bNewId]) {
      await toggleToday(todayCookie, id, "/all");
    }
    const todayBefore = await todoIdsOnPage(todayCookie, "/");
    expect(todayBefore).toEqual([aTargetId, bNewId, aOldId, bOldId]);
    const allBefore = await todoIdsOnPage(todayCookie, "/all");
    expect(allBefore).toEqual([aPlainId, aTargetId, bNewId, aOldId, bOldId]);

    await moveTodoToTop(todayCookie, aTargetId, "/");
    expect(await todoIdsOnPage(todayCookie, "/")).toEqual(todayBefore);
    expect(await todoIdsOnPage(todayCookie, "/all")).toEqual(allBefore);
  });

  it("on /all, moves a completed todo to the top of the completed section", async () => {
    const { cookie: doneCookie } = await createUserSession("Top All Done User");
    const aList = await createListId(
      doneCookie,
      `top all done a ${crypto.randomUUID()}`,
    );
    const bList = await createListId(
      doneCookie,
      `top all done b ${crypto.randomUUID()}`,
    );
    const aOldId = await createTodoInList(
      doneCookie,
      aList,
      `all done a old ${crypto.randomUUID()}`,
    );
    const aNewId = await createTodoInList(
      doneCookie,
      aList,
      `all done a new ${crypto.randomUUID()}`,
    );
    const bOldId = await createTodoInList(
      doneCookie,
      bList,
      `all done b old ${crypto.randomUUID()}`,
    );
    const bNewId = await createTodoInList(
      doneCookie,
      bList,
      `all done b new ${crypto.randomUUID()}`,
    );
    for (const id of [aOldId, aNewId, bOldId, bNewId]) {
      const toggled = await app.request(`/todos/${id}/toggle`, {
        method: "POST",
        headers: {
          cookie: doneCookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ returnTo: "/all" }),
      });
      expect(toggled.status).toBe(200);
    }
    expect(await todoIdsOnPage(doneCookie, "/all")).toEqual([
      aNewId,
      bNewId,
      aOldId,
      bOldId,
    ]);

    await moveTodoToTop(doneCookie, bNewId, "/all");
    expect(await todoIdsOnPage(doneCookie, "/all")).toEqual([
      bNewId,
      aNewId,
      aOldId,
      bOldId,
    ]);
  });

  it("on /, moves a completed todo to the top of today's completed section", async () => {
    const { cookie: doneCookie } = await createUserSession(
      "Top Today Done User",
    );
    const aList = await createListId(
      doneCookie,
      `top today done a ${crypto.randomUUID()}`,
    );
    const bList = await createListId(
      doneCookie,
      `top today done b ${crypto.randomUUID()}`,
    );
    const aOldId = await createTodoInList(
      doneCookie,
      aList,
      `today done a old ${crypto.randomUUID()}`,
    );
    const aNewId = await createTodoInList(
      doneCookie,
      aList,
      `today done a new ${crypto.randomUUID()}`,
    );
    const bOldId = await createTodoInList(
      doneCookie,
      bList,
      `today done b old ${crypto.randomUUID()}`,
    );
    const bNewId = await createTodoInList(
      doneCookie,
      bList,
      `today done b target ${crypto.randomUUID()}`,
    );
    for (const id of [aOldId, aNewId, bOldId, bNewId]) {
      await toggleToday(doneCookie, id, "/all");
      const toggled = await app.request(`/todos/${id}/toggle`, {
        method: "POST",
        headers: {
          cookie: doneCookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ returnTo: "/" }),
      });
      expect(toggled.status).toBe(200);
    }
    expect(await todoIdsOnPage(doneCookie, "/")).toEqual([
      aNewId,
      bNewId,
      aOldId,
      bOldId,
    ]);

    await moveTodoToTop(doneCookie, bNewId, "/");
    expect(await todoIdsOnPage(doneCookie, "/")).toEqual([
      bNewId,
      aNewId,
      aOldId,
      bOldId,
    ]);
  });

  it("on /all with mixed sections, moves a completed todo to the top of the completed section only", async () => {
    const { cookie: mixedCookie } = await createUserSession(
      "Top Mixed Sections User",
    );
    const listId = await createListId(
      mixedCookie,
      `top mixed ${crypto.randomUUID()}`,
    );
    const done2Id = await createTodoInList(
      mixedCookie,
      listId,
      `mixed done2 ${crypto.randomUUID()}`,
    );
    const active2Id = await createTodoInList(
      mixedCookie,
      listId,
      `mixed active2 ${crypto.randomUUID()}`,
    );
    const done1Id = await createTodoInList(
      mixedCookie,
      listId,
      `mixed done1 ${crypto.randomUUID()}`,
    );
    const active1Id = await createTodoInList(
      mixedCookie,
      listId,
      `mixed active1 ${crypto.randomUUID()}`,
    );
    for (const id of [done1Id, done2Id]) {
      await toggleTodoDone(mixedCookie, id, "/all");
    }
    expect(await todoIdsOnPage(mixedCookie, "/all")).toEqual([
      active1Id,
      active2Id,
      done1Id,
      done2Id,
    ]);

    await moveTodoToTop(mixedCookie, done2Id, "/all");
    expect(await todoIdsOnPage(mixedCookie, "/all")).toEqual([
      active1Id,
      active2Id,
      done2Id,
      done1Id,
    ]);

    await moveTodoToTop(mixedCookie, done2Id, "/all");
    expect(await todoIdsOnPage(mixedCookie, "/all")).toEqual([
      active1Id,
      active2Id,
      done2Id,
      done1Id,
    ]);
  });

  it("in a list with mixed sections, moves a completed todo to the top of the completed section", async () => {
    const { cookie: listMixedCookie } = await createUserSession(
      "Top List Mixed User",
    );
    const listId = await createListId(
      listMixedCookie,
      `top list mixed ${crypto.randomUUID()}`,
    );
    const done2Id = await createTodoInList(
      listMixedCookie,
      listId,
      `list mixed done2 ${crypto.randomUUID()}`,
    );
    const active2Id = await createTodoInList(
      listMixedCookie,
      listId,
      `list mixed active2 ${crypto.randomUUID()}`,
    );
    const done1Id = await createTodoInList(
      listMixedCookie,
      listId,
      `list mixed done1 ${crypto.randomUUID()}`,
    );
    const active1Id = await createTodoInList(
      listMixedCookie,
      listId,
      `list mixed active1 ${crypto.randomUUID()}`,
    );
    for (const id of [done1Id, done2Id]) {
      await toggleTodoDone(listMixedCookie, id, `/lists/${listId}`);
    }
    expect(await todoIdsInList(listMixedCookie, listId)).toEqual([
      active1Id,
      active2Id,
      done1Id,
      done2Id,
    ]);

    await moveTodoToTop(listMixedCookie, done2Id, `/lists/${listId}`);
    expect(await todoIdsInList(listMixedCookie, listId)).toEqual([
      active1Id,
      active2Id,
      done2Id,
      done1Id,
    ]);

    await moveTodoToTop(listMixedCookie, done2Id, `/lists/${listId}`);
    expect(await todoIdsInList(listMixedCookie, listId)).toEqual([
      active1Id,
      active2Id,
      done2Id,
      done1Id,
    ]);
  });

  it("on / with mixed sections, moves a completed today todo to the top of today's completed section", async () => {
    const { cookie: todayMixedCookie } = await createUserSession(
      "Top Today Mixed User",
    );
    const listId = await createListId(
      todayMixedCookie,
      `top today mixed ${crypto.randomUUID()}`,
    );
    const done2Id = await createTodoInList(
      todayMixedCookie,
      listId,
      `today mixed done2 ${crypto.randomUUID()}`,
    );
    const active2Id = await createTodoInList(
      todayMixedCookie,
      listId,
      `today mixed active2 ${crypto.randomUUID()}`,
    );
    const done1Id = await createTodoInList(
      todayMixedCookie,
      listId,
      `today mixed done1 ${crypto.randomUUID()}`,
    );
    const active1Id = await createTodoInList(
      todayMixedCookie,
      listId,
      `today mixed active1 ${crypto.randomUUID()}`,
    );
    for (const id of [done1Id, active1Id, done2Id, active2Id]) {
      await toggleToday(todayMixedCookie, id, `/lists/${listId}`);
    }
    for (const id of [done1Id, done2Id]) {
      await toggleTodoDone(todayMixedCookie, id, "/");
    }
    expect(await todoIdsOnPage(todayMixedCookie, "/")).toEqual([
      active1Id,
      active2Id,
      done1Id,
      done2Id,
    ]);

    await moveTodoToTop(todayMixedCookie, done2Id, "/");
    expect(await todoIdsOnPage(todayMixedCookie, "/")).toEqual([
      active1Id,
      active2Id,
      done2Id,
      done1Id,
    ]);

    await moveTodoToTop(todayMixedCookie, done2Id, "/");
    expect(await todoIdsOnPage(todayMixedCookie, "/")).toEqual([
      active1Id,
      active2Id,
      done2Id,
      done1Id,
    ]);
  });

  it("on /all, returns 404 for another user's todo and does not change the owner's order", async () => {
    const alice = (await createUserSession("Top All Alice")).cookie;
    const bob = (await createUserSession("Top All Bob")).cookie;
    const aliceList = await createListId(
      alice,
      `alice top all ${crypto.randomUUID()}`,
    );
    await createTodoInList(
      alice,
      aliceList,
      `alice top all old ${crypto.randomUUID()}`,
    );
    const targetId = await createTodoInList(
      alice,
      aliceList,
      `alice top all target ${crypto.randomUUID()}`,
    );
    const before = await todoIdsOnPage(alice, "/all");
    expect(before[0]).toBe(targetId);

    const res = await app.request(
      `/todos/${targetId}/move-to-top?returnTo=${encodeURIComponent("/all")}`,
      {
        method: "POST",
        headers: {
          cookie: bob,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ returnTo: "/all" }),
      },
    );
    expect(res.status).toBe(404);
    expect(await todoIdsOnPage(alice, "/all")).toEqual(before);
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

  it("returns 404 and does not reorder another user's todo", async () => {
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
