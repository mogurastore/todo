import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  createListId,
  createTodoInList,
  requestTodoReorder,
  todoIdsInList,
  todoIdsOnPage,
  toggleToday,
  toggleTodoDone,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /todos/:id/reorder", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Reorder User")).cookie;
  });

  it("moves a todo to the overall head with an empty anchor and returns an empty success response", async () => {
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

    const params = { anchorId: "" };
    const res = await requestTodoReorder(cookie, thirdId, params);

    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    const ids = await todoIdsInList(cookie, listId);
    expect(ids).toEqual([thirdId, firstId, secondId]);

    const resent = await requestTodoReorder(cookie, thirdId, params);
    expect(resent.status).toBe(200);
    expect(await todoIdsInList(cookie, listId)).toEqual(ids);
  });

  it("rejects a nonexistent or malformed anchor and keeps the order", async () => {
    const listId = await createListId(
      cookie,
      `reorder invalid anchor ${crypto.randomUUID()}`,
    );
    await createTodoInList(
      cookie,
      listId,
      `invalid anchor second ${crypto.randomUUID()}`,
    );
    const firstId = await createTodoInList(
      cookie,
      listId,
      `invalid anchor first ${crypto.randomUUID()}`,
    );
    const before = await todoIdsInList(cookie, listId);

    const nonexistent = await requestTodoReorder(cookie, firstId, {
      anchorId: "999999999",
    });
    expect(nonexistent.status).toBe(400);

    const malformed = await requestTodoReorder(cookie, firstId, {
      anchorId: "abc",
    });
    expect(malformed.status).toBe(400);
    expect(await todoIdsInList(cookie, listId)).toEqual(before);
  });

  it("returns 404 for another users todo and keeps the owners order", async () => {
    const alice = (await createUserSession("Reorder Alice")).cookie;
    const bob = (await createUserSession("Reorder Bob")).cookie;
    const listId = await createListId(
      alice,
      `alice reorder ${crypto.randomUUID()}`,
    );
    await createTodoInList(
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
      anchorId: "",
    });

    expect(res.status).toBe(404);
    expect(await todoIdsInList(alice, listId)).toEqual(before);
  });

  it("moves a todo to the overall head across lists", async () => {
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
      anchorId: "",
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

  it("moves a today todo to the overall head", async () => {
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
    const newId = await createTodoInList(
      todayCookie,
      listId,
      `today new ${crypto.randomUUID()}`,
    );
    await toggleToday(todayCookie, oldId, `/lists/${listId}`);
    await toggleToday(todayCookie, newId, `/lists/${listId}`);
    expect(await todoIdsOnPage(todayCookie, "/")).toEqual([newId, oldId]);

    const res = await requestTodoReorder(todayCookie, oldId, {
      anchorId: "",
    });

    expect(res.status).toBe(200);
    expect(await todoIdsOnPage(todayCookie, "/")).toEqual([oldId, newId]);
  });

  it("moves a completed todo to the overall head", async () => {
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
      await toggleTodoDone(cookie, id, `/lists/${listId}`);
    }
    expect(await todoIdsInList(cookie, listId)).toEqual([
      active1Id,
      active2Id,
      done1Id,
      done2Id,
    ]);

    const res = await requestTodoReorder(cookie, done2Id, {
      anchorId: "",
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

describe("GET /lists/:id, GET /all, GET /", () => {
  function rowFor(text: string, id: number): string {
    const start = text.indexOf(`data-todo-id="${id}"`);
    expect(start).toBeGreaterThanOrEqual(0);
    const next = text.indexOf("data-todo-id=", start + 1);
    return text.slice(start, next === -1 ? text.indexOf("</ul>", start) : next);
  }

  function expectHandles(text: string, ids: number[]) {
    expect(text.match(/data-todo-drag-handle/g)).toHaveLength(ids.length);
    for (const id of ids) {
      const segment = rowFor(text, id);
      expect(segment).toContain("data-todo-drag-handle");
    }
  }

  it("shows a drag handle identified by todo id on each row", async () => {
    const { cookie: handleCookie } = await createUserSession(
      "Reorder Handle User",
    );
    const listId = await createListId(
      handleCookie,
      `handle list ${crypto.randomUUID()}`,
    );
    const doneId = await createTodoInList(
      handleCookie,
      listId,
      `handle done ${crypto.randomUUID()}`,
    );
    const activeId = await createTodoInList(
      handleCookie,
      listId,
      `handle active ${crypto.randomUUID()}`,
    );
    await toggleTodoDone(handleCookie, doneId, `/lists/${listId}`);
    const listRes = await app.request(`/lists/${listId}`, {
      headers: { cookie: handleCookie },
    });
    expect(listRes.status).toBe(200);
    const listText = await listRes.text();
    expectHandles(listText, [activeId, doneId]);
    expect(listText).toContain("data-todo-reorder-error");

    const allRes = await app.request("/all", {
      headers: { cookie: handleCookie },
    });
    expect(allRes.status).toBe(200);
    const allText = await allRes.text();
    expectHandles(allText, [activeId, doneId]);

    await toggleToday(handleCookie, activeId, "/all");
    const todayRes = await app.request("/", {
      headers: { cookie: handleCookie },
    });
    expect(todayRes.status).toBe(200);
    const todayText = await todayRes.text();
    expectHandles(todayText, [activeId]);
    expect(todayText).not.toContain(`data-todo-id="${doneId}"`);
  });
});
