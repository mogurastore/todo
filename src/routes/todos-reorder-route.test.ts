import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  createListId,
  createTodoInList,
  formBody,
  requestTodoReorder,
  todoIdsInList,
  todoIdsOnPage,
  toggleToday,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /todos/:id/reorder", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Reorder User")).cookie;
  });

  it("reorders a todo before the anchor in list scope and returns an empty success response", async () => {
    const listId = await createListId(
      cookie,
      `reorder list ${crypto.randomUUID()}`,
    );
    const thirdId = await createTodoInList(
      cookie,
      listId,
      `reorder third ${crypto.randomUUID()}`,
    );
    const secondId = await createTodoInList(
      cookie,
      listId,
      `reorder second ${crypto.randomUUID()}`,
    );
    const firstId = await createTodoInList(
      cookie,
      listId,
      `reorder first ${crypto.randomUUID()}`,
    );
    expect(await todoIdsInList(cookie, listId)).toEqual([
      firstId,
      secondId,
      thirdId,
    ]);

    const res = await requestTodoReorder(cookie, thirdId, {
      anchorId: String(firstId),
      direction: "before",
      scopeKind: "list",
      listId: String(listId),
      section: "active",
    });

    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    const ids = await todoIdsInList(cookie, listId);
    expect(ids).toEqual([thirdId, firstId, secondId]);
  });

  it("keeps the order when the same reorder request is sent again", async () => {
    const listId = await createListId(
      cookie,
      `reorder resend ${crypto.randomUUID()}`,
    );
    const secondId = await createTodoInList(
      cookie,
      listId,
      `resend second ${crypto.randomUUID()}`,
    );
    const firstId = await createTodoInList(
      cookie,
      listId,
      `resend first ${crypto.randomUUID()}`,
    );
    const params = {
      anchorId: String(firstId),
      direction: "before",
      scopeKind: "list",
      listId: String(listId),
      section: "active",
    };

    const first = await requestTodoReorder(cookie, secondId, params);
    expect(first.status).toBe(200);
    const afterFirst = await todoIdsInList(cookie, listId);
    expect(afterFirst).toEqual([secondId, firstId]);

    const second = await requestTodoReorder(cookie, secondId, params);
    expect(second.status).toBe(200);
    expect(await todoIdsInList(cookie, listId)).toEqual(afterFirst);
  });

  it("rejects an anchor in a different section and keeps the order", async () => {
    const listId = await createListId(
      cookie,
      `reorder section anchor ${crypto.randomUUID()}`,
    );
    const doneId = await createTodoInList(
      cookie,
      listId,
      `section done ${crypto.randomUUID()}`,
    );
    const activeId = await createTodoInList(
      cookie,
      listId,
      `section active ${crypto.randomUUID()}`,
    );
    const toggled = await app.request(`/todos/${doneId}/toggle`, {
      method: "POST",
      headers: {
        cookie,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ returnTo: `/lists/${listId}` }),
    });
    expect(toggled.status).toBe(200);
    const before = await todoIdsInList(cookie, listId);
    expect(before).toEqual([activeId, doneId]);

    const res = await requestTodoReorder(cookie, activeId, {
      anchorId: String(doneId),
      direction: "before",
      scopeKind: "list",
      listId: String(listId),
      section: "active",
    });

    expect(res.status).toBe(400);
    expect(await todoIdsInList(cookie, listId)).toEqual(before);
  });

  it("rejects a section that does not match the todo state", async () => {
    const listId = await createListId(
      cookie,
      `reorder mismatch ${crypto.randomUUID()}`,
    );
    const secondId = await createTodoInList(
      cookie,
      listId,
      `mismatch second ${crypto.randomUUID()}`,
    );
    const firstId = await createTodoInList(
      cookie,
      listId,
      `mismatch first ${crypto.randomUUID()}`,
    );
    const before = await todoIdsInList(cookie, listId);

    const res = await requestTodoReorder(cookie, firstId, {
      anchorId: String(secondId),
      direction: "after",
      scopeKind: "list",
      listId: String(listId),
      section: "completed",
    });

    expect(res.status).toBe(400);
    expect(await todoIdsInList(cookie, listId)).toEqual(before);
  });

  it("rejects a wrong or missing list id in list scope", async () => {
    const listId = await createListId(
      cookie,
      `reorder list id ${crypto.randomUUID()}`,
    );
    const otherListId = await createListId(
      cookie,
      `reorder other list ${crypto.randomUUID()}`,
    );
    const secondId = await createTodoInList(
      cookie,
      listId,
      `list id second ${crypto.randomUUID()}`,
    );
    const firstId = await createTodoInList(
      cookie,
      listId,
      `list id first ${crypto.randomUUID()}`,
    );
    const before = await todoIdsInList(cookie, listId);

    const wrong = await requestTodoReorder(cookie, firstId, {
      anchorId: String(secondId),
      direction: "after",
      scopeKind: "list",
      listId: String(otherListId),
      section: "active",
    });
    expect(wrong.status).toBe(400);

    const missing = await requestTodoReorder(cookie, firstId, {
      anchorId: String(secondId),
      direction: "after",
      scopeKind: "list",
      section: "active",
    });
    expect(missing.status).toBe(400);
    expect(await todoIdsInList(cookie, listId)).toEqual(before);
  });

  it("rejects malformed parameters and keeps the order", async () => {
    const listId = await createListId(
      cookie,
      `reorder malformed ${crypto.randomUUID()}`,
    );
    const secondId = await createTodoInList(
      cookie,
      listId,
      `malformed second ${crypto.randomUUID()}`,
    );
    const firstId = await createTodoInList(
      cookie,
      listId,
      `malformed first ${crypto.randomUUID()}`,
    );
    const before = await todoIdsInList(cookie, listId);
    const valid = {
      anchorId: String(secondId),
      direction: "after",
      scopeKind: "list",
      listId: String(listId),
      section: "active",
    };

    for (const params of [
      { ...valid, anchorId: "abc" },
      { ...valid, anchorId: "" },
      { ...valid, direction: "sideways" },
      { ...valid, section: "unknown" },
      { ...valid, scopeKind: "unknown" },
    ]) {
      const res = await requestTodoReorder(cookie, firstId, params);
      expect(res.status).toBe(400);
    }
    expect(await todoIdsInList(cookie, listId)).toEqual(before);
  });

  it("returns 404 for another users todo and keeps the owners order", async () => {
    const alice = (await createUserSession("Reorder Alice")).cookie;
    const bob = (await createUserSession("Reorder Bob")).cookie;
    const listId = await createListId(
      alice,
      `alice reorder ${crypto.randomUUID()}`,
    );
    const secondId = await createTodoInList(
      alice,
      listId,
      `alice second ${crypto.randomUUID()}`,
    );
    const firstId = await createTodoInList(
      alice,
      listId,
      `alice first ${crypto.randomUUID()}`,
    );
    const before = await todoIdsInList(alice, listId);

    const res = await requestTodoReorder(bob, firstId, {
      anchorId: String(secondId),
      direction: "after",
      scopeKind: "list",
      listId: String(listId),
      section: "active",
    });

    expect(res.status).toBe(404);
    expect(await todoIdsInList(alice, listId)).toEqual(before);
  });

  it("reorders in all scope across lists", async () => {
    const { cookie: allCookie } = await createUserSession("Reorder All User");
    const aList = await createListId(
      allCookie,
      `reorder all a ${crypto.randomUUID()}`,
    );
    const bList = await createListId(
      allCookie,
      `reorder all b ${crypto.randomUUID()}`,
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
    expect(await todoIdsOnPage(allCookie, "/all")).toEqual([
      aNewId,
      bNewId,
      aOldId,
      bOldId,
    ]);

    const res = await requestTodoReorder(allCookie, bNewId, {
      anchorId: String(aNewId),
      direction: "before",
      scopeKind: "all",
      section: "active",
    });

    expect(res.status).toBe(200);
    expect(await todoIdsOnPage(allCookie, "/all")).toEqual([
      bNewId,
      aNewId,
      aOldId,
      bOldId,
    ]);
    expect(await todoIdsInList(allCookie, bList)).toEqual([bNewId, bOldId]);
  });

  it("reorders in today scope using the server date and rejects a non-today anchor", async () => {
    const { cookie: todayCookie } =
      await createUserSession("Reorder Today User");
    const listId = await createListId(
      todayCookie,
      `reorder today ${crypto.randomUUID()}`,
    );
    const oldId = await createTodoInList(
      todayCookie,
      listId,
      `today old ${crypto.randomUUID()}`,
    );
    const plainId = await createTodoInList(
      todayCookie,
      listId,
      `today plain ${crypto.randomUUID()}`,
    );
    const newId = await createTodoInList(
      todayCookie,
      listId,
      `today new ${crypto.randomUUID()}`,
    );
    await toggleToday(todayCookie, oldId, `/lists/${listId}`);
    await toggleToday(todayCookie, newId, `/lists/${listId}`);
    expect(await todoIdsOnPage(todayCookie, "/")).toEqual([newId, oldId]);

    const rejected = await requestTodoReorder(todayCookie, oldId, {
      anchorId: String(plainId),
      direction: "before",
      scopeKind: "focusDate",
      section: "active",
    });
    expect(rejected.status).toBe(400);
    expect(await todoIdsOnPage(todayCookie, "/")).toEqual([newId, oldId]);

    const res = await requestTodoReorder(todayCookie, oldId, {
      anchorId: String(newId),
      direction: "before",
      scopeKind: "focusDate",
      focusDate: "2000-01-01",
      section: "active",
    });

    expect(res.status).toBe(200);
    expect(await todoIdsOnPage(todayCookie, "/")).toEqual([oldId, newId]);
  });

  it("reorders within the completed section", async () => {
    const listId = await createListId(
      cookie,
      `reorder completed ${crypto.randomUUID()}`,
    );
    const done2Id = await createTodoInList(
      cookie,
      listId,
      `completed done2 ${crypto.randomUUID()}`,
    );
    const active2Id = await createTodoInList(
      cookie,
      listId,
      `completed active2 ${crypto.randomUUID()}`,
    );
    const done1Id = await createTodoInList(
      cookie,
      listId,
      `completed done1 ${crypto.randomUUID()}`,
    );
    const active1Id = await createTodoInList(
      cookie,
      listId,
      `completed active1 ${crypto.randomUUID()}`,
    );
    for (const id of [done1Id, done2Id]) {
      const toggled = await app.request(`/todos/${id}/toggle`, {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ returnTo: `/lists/${listId}` }),
      });
      expect(toggled.status).toBe(200);
    }
    expect(await todoIdsInList(cookie, listId)).toEqual([
      active1Id,
      active2Id,
      done1Id,
      done2Id,
    ]);

    const res = await requestTodoReorder(cookie, done2Id, {
      anchorId: String(done1Id),
      direction: "before",
      scopeKind: "list",
      listId: String(listId),
      section: "completed",
    });

    expect(res.status).toBe(200);
    expect(await todoIdsInList(cookie, listId)).toEqual([
      active1Id,
      active2Id,
      done2Id,
      done1Id,
    ]);
  });
});

describe("GET todo list drag handles", () => {
  it("shows a drag handle with todo and section information on list, all, and today pages", async () => {
    const { cookie: handleCookie } = await createUserSession(
      "Reorder Handle User",
    );
    const listId = await createListId(
      handleCookie,
      `handle list ${crypto.randomUUID()}`,
    );
    const todoId = await createTodoInList(
      handleCookie,
      listId,
      `handle todo ${crypto.randomUUID()}`,
    );

    const listRes = await app.request(`/lists/${listId}`, {
      headers: { cookie: handleCookie },
    });
    expect(listRes.status).toBe(200);
    const listText = await listRes.text();
    expect(listText).toContain("data-todo-drag-handle");
    expect(listText).toContain(`data-todo-id="${todoId}"`);
    expect(listText).toContain('data-todo-section="active"');
    expect(listText).toContain('data-todo-reorder-scope="list"');
    expect(listText).toContain(`data-todo-list-id="${listId}"`);
    expect(listText).toContain("data-todo-reorder-error");

    const allRes = await app.request("/all", {
      headers: { cookie: handleCookie },
    });
    expect(allRes.status).toBe(200);
    const allText = await allRes.text();
    expect(allText).toContain('data-todo-reorder-scope="all"');
    expect(allText).toContain("data-todo-drag-handle");

    await toggleToday(handleCookie, todoId, "/all");
    const todayRes = await app.request("/", {
      headers: { cookie: handleCookie },
    });
    expect(todayRes.status).toBe(200);
    const todayText = await todayRes.text();
    expect(todayText).toContain('data-todo-reorder-scope="focusDate"');
    expect(todayText).toContain("data-todo-drag-handle");
  });
});
