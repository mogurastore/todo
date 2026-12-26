import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  createListId,
  formBody,
  todoIdsInList,
  todoMenuFor,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /todos/:id/move-to-top", () => {
  let cookie: string;
  let listId: number;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Top User")).cookie;
    listId = await createListId(cookie, `top ${crypto.randomUUID()}`);
  });

  it("一覧の操作メニューに一番上に並び替えるメニューを表示し編集画面には表示しない", async () => {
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

  it("指定Todoを同一Listの先頭に並び替える", async () => {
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
    const res = await app.request(
      `/todos/${olderId}/move-to-top?returnTo=${encodeURIComponent(`/lists/${targetList}`)}`,
      {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ returnTo: `/lists/${targetList}` }),
      },
    );
    expect(res.status).toBe(302);
    ids = await todoIdsInList(cookie, targetList);
    expect(ids[0]).toBe(olderId);
    const page = await app.request(`/lists/${targetList}`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text.indexOf(firstTitle)).toBeLessThan(text.indexOf(secondTitle));
  });

  it("既に先頭なら順序を変えない", async () => {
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
    const res = await app.request(
      `/todos/${before[0]}/move-to-top?returnTo=${encodeURIComponent(`/lists/${targetList}`)}`,
      {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ returnTo: `/lists/${targetList}` }),
      },
    );
    expect(res.status).toBe(302);
    const after = await todoIdsInList(cookie, targetList);
    expect(after).toEqual(before);
  });

  it("アーカイブ中でも先頭に並び替える", async () => {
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
    const res = await app.request(
      `/todos/${olderId}/move-to-top?returnTo=${encodeURIComponent(`/lists/${targetList}`)}`,
      {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ returnTo: `/lists/${targetList}` }),
      },
    );
    expect(res.status).toBe(302);
    const after = await todoIdsInList(cookie, targetList);
    expect(after[0]).toBe(olderId);
  });

  it("他人のTodoは404で並び替えない", async () => {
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
