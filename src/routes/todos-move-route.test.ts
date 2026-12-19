import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { createListId, createTodoId, formBody } from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /todos/:id/edit move", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Move User")).cookie;
  });

  it("編集画面に所属リスト選択を表示する", async () => {
    const id = await createTodoId(cookie, `move select ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/edit`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('name="listId"');
    expect(text).toContain("所属");
  });

  it("指定リストに移動し移動先の先頭に並ぶ", async () => {
    const firstId = await createListId(cookie, `first ${crypto.randomUUID()}`);
    const secondId = await createListId(
      cookie,
      `second ${crypto.randomUUID()}`,
    );
    const firstTitle = `first todo ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: firstTitle, returnTo: `/lists/${firstId}` }),
    });
    const secondTitle = `second todo ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: secondTitle, returnTo: `/lists/${secondId}` }),
    });
    const firstPage = await app.request(`/lists/${firstId}`, {
      headers: { cookie },
    });
    const firstText = await firstPage.text();
    const match = [...firstText.matchAll(/\/todos\/(\d+)\/edit/g)].map((m) =>
      Number(m[1]),
    );
    expect(match.length).toBeGreaterThan(0);
    const targetId = match[0];
    const res = await app.request(
      `/todos/${targetId}/edit?returnTo=${encodeURIComponent(`/lists/${firstId}`)}`,
      {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: firstTitle, listId: String(secondId) }),
      },
    );
    expect(res.status).toBe(302);
    const movedSecond = await app.request(`/lists/${secondId}`, {
      headers: { cookie },
    });
    const movedSecondText = await movedSecond.text();
    expect(movedSecondText).toContain(firstTitle);
    const movedFirst = await app.request(`/lists/${firstId}`, {
      headers: { cookie },
    });
    expect(await movedFirst.text()).not.toContain(firstTitle);
    const idxMoved = movedSecondText.indexOf(firstTitle);
    const idxExisting = movedSecondText.indexOf(secondTitle);
    expect(idxMoved).toBeGreaterThanOrEqual(0);
    expect(idxExisting).toBeGreaterThanOrEqual(0);
    expect(idxMoved).toBeLessThan(idxExisting);
  });

  it("同一リスト選択は通常保存として同じリストに残る", async () => {
    const listId = await createListId(cookie, `same ${crypto.randomUUID()}`);
    const title = `same todo ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, returnTo: `/lists/${listId}` }),
    });
    const page = await app.request(`/lists/${listId}`, { headers: { cookie } });
    const ids = [...(await page.text()).matchAll(/\/todos\/(\d+)\/edit/g)].map(
      (m) => Number(m[1]),
    );
    const targetId = ids[0];
    const after = `same updated ${crypto.randomUUID()}`;
    const res = await app.request(
      `/todos/${targetId}/edit?returnTo=${encodeURIComponent(`/lists/${listId}`)}`,
      {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: after, listId: String(listId) }),
      },
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location") ?? "").toContain(
      `returnTo=${encodeURIComponent(`/lists/${listId}`)}`,
    );
    const listPage = await app.request(`/lists/${listId}`, {
      headers: { cookie },
    });
    expect(await listPage.text()).toContain(after);
  });

  it("存在しないリストは400で移動しない", async () => {
    const listId = await createListId(cookie, `invalid ${crypto.randomUUID()}`);
    const title = `invalid todo ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, returnTo: `/lists/${listId}` }),
    });
    const page = await app.request(`/lists/${listId}`, { headers: { cookie } });
    const ids = [...(await page.text()).matchAll(/\/todos\/(\d+)\/edit/g)].map(
      (m) => Number(m[1]),
    );
    const targetId = ids[0];
    const res = await app.request(
      `/todos/${targetId}/edit?returnTo=${encodeURIComponent(`/lists/${listId}`)}`,
      {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title, listId: "999999999" }),
      },
    );
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("移動先のリストが見つかりません");
    const listPage = await app.request(`/lists/${listId}`, {
      headers: { cookie },
    });
    expect(await listPage.text()).toContain(title);
  });

  it("他人のリストは400で移動しない", async () => {
    const alice = (await createUserSession("Move Alice")).cookie;
    const bob = (await createUserSession("Move Bob")).cookie;
    const aliceList = await createListId(alice, `alice ${crypto.randomUUID()}`);
    const bobList = await createListId(bob, `bob ${crypto.randomUUID()}`);
    const title = `alice todo ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: {
        cookie: alice,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ title, returnTo: `/lists/${aliceList}` }),
    });
    const page = await app.request(`/lists/${aliceList}`, {
      headers: { cookie: alice },
    });
    const ids = [...(await page.text()).matchAll(/\/todos\/(\d+)\/edit/g)].map(
      (m) => Number(m[1]),
    );
    const targetId = ids[0];
    const res = await app.request(`/todos/${targetId}/edit`, {
      method: "POST",
      headers: {
        cookie: alice,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ title, listId: String(bobList) }),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("移動先のリストが見つかりません");
  });

  it("不正な移動先でも入力したメモを保持する", async () => {
    const listId = await createListId(cookie, `keep ${crypto.randomUUID()}`);
    const title = `keep todo ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, returnTo: `/lists/${listId}` }),
    });
    const page = await app.request(`/lists/${listId}`, { headers: { cookie } });
    const ids = [...(await page.text()).matchAll(/\/todos\/(\d+)\/edit/g)].map(
      (m) => Number(m[1]),
    );
    const targetId = ids[0];
    const memo = `keep memo ${crypto.randomUUID()}`;
    const res = await app.request(`/todos/${targetId}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, memo, listId: "999999999" }),
    });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain("移動先のリストが見つかりません");
    expect(text).toContain(memo);
  });

  it("完了済みでも移動できサブタスクが付いてくる", async () => {
    const firstId = await createListId(
      cookie,
      `done first ${crypto.randomUUID()}`,
    );
    const secondId = await createListId(
      cookie,
      `done second ${crypto.randomUUID()}`,
    );
    const title = `done todo ${crypto.randomUUID()}`;
    const subtask = `done subtask ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, returnTo: `/lists/${firstId}` }),
    });
    const firstPage = await app.request(`/lists/${firstId}`, {
      headers: { cookie },
    });
    const ids = [
      ...(await firstPage.text()).matchAll(/\/todos\/(\d+)\/edit/g),
    ].map((m) => Number(m[1]));
    const targetId = ids[0];
    const params = new URLSearchParams();
    params.append("title", title);
    params.append("newSubtaskTitle", subtask);
    params.append("listId", String(firstId));
    await app.request(`/todos/${targetId}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    await app.request(`/todos/${targetId}/toggle`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ returnTo: `/lists/${firstId}` }),
    });
    const moveParams = new URLSearchParams();
    moveParams.append("title", title);
    moveParams.append("listId", String(secondId));
    const res = await app.request(`/todos/${targetId}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: moveParams.toString(),
    });
    expect(res.status).toBe(302);
    const secondPage = await app.request(`/lists/${secondId}`, {
      headers: { cookie },
    });
    expect(await secondPage.text()).toContain(title);
    const editPage = await app.request(`/todos/${targetId}/edit`, {
      headers: { cookie },
    });
    expect(await editPage.text()).toContain(subtask);
  });
});
