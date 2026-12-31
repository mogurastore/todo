import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  createListId,
  createTodoId,
  createTodoInList,
  formBody,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("GET /todos/:id/edit (MPA)", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Simple Edit User")).cookie;
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/edit");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("shows title, list and memo fields that autosave on blur or change", async () => {
    const title = `simple edit ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const listId = await createListId(cookie, `list ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/edit?returnTo=%2Fall`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("<h3>簡易編集</h3>");
    expect(text).not.toContain(`action="/todos/${id}/edit"`);
    expect(text).toContain('name="title"');
    expect(text).toContain(title);
    expect(text).toContain('name="listId"');
    expect(text).toContain("所属リスト");
    expect(text).toContain(`value="${listId}"`);
    expect(text).toContain('name="memo"');
    expect(text).toContain('aria-label="メモ"');
    expect(
      text.match(new RegExp(`hx-post="/todos/${id}/edit"`, "g")),
    ).toHaveLength(3);
    expect(text.match(/hx-trigger="blur changed"/g)).toHaveLength(2);
    expect(text.match(/hx-trigger="change"/g)).toHaveLength(1);
    expect(text.match(/hx-swap="none"/g)).toHaveLength(3);
    expect(text).not.toContain("保存");
    expect(text).not.toContain('name="dueDate"');
    expect(text).not.toContain("<legend>サブタスク</legend>");
    expect(text).toContain('<a href="/all">戻る</a>');
  });

  it("shows subtasks in order with their done state", async () => {
    const id = await createTodoId(
      cookie,
      `with subtasks ${crypto.randomUUID()}`,
    );
    const firstTitle = `first subtask ${crypto.randomUUID()}`;
    const secondTitle = `second subtask ${crypto.randomUUID()}`;
    const setup = new URLSearchParams();
    setup.append("title", "parent");
    setup.append("newSubtaskTitle", firstTitle);
    setup.append("newSubtaskTitle", secondTitle);
    const saved = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: setup.toString(),
    });
    expect(saved.status).toBe(302);

    const fullEditPage = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const ids = [
      ...(await fullEditPage.text()).matchAll(
        /name="subtaskId" value="(\d+)"/g,
      ),
    ].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    const markParams = new URLSearchParams();
    markParams.append("title", "parent");
    markParams.append("subtaskId", ids[0] ?? "");
    markParams.append("subtaskId", ids[1] ?? "");
    markParams.append(`subtaskTitle_${ids[0]}`, firstTitle);
    markParams.append(`subtaskDone_${ids[0]}`, "on");
    markParams.append(`subtaskTitle_${ids[1]}`, secondTitle);
    const marked = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: markParams.toString(),
    });
    expect(marked.status).toBe(302);

    const res = await app.request(`/todos/${id}/edit?returnTo=%2Fall`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("<legend>サブタスク</legend>");
    expect(text).toContain(firstTitle);
    expect(text).toContain(secondTitle);
    expect(text.indexOf(firstTitle)).toBeLessThan(text.indexOf(secondTitle));
    expect(text.indexOf('name="memo"')).toBeLessThan(
      text.indexOf("<legend>サブタスク</legend>"),
    );
    expect(text.indexOf("<legend>サブタスク</legend>")).toBeLessThan(
      text.indexOf('commandfor="delete-dialog"'),
    );
    const firstAt = text.indexOf(firstTitle);
    const secondAt = text.indexOf(secondTitle);
    expect(text.slice(text.lastIndexOf("<li", firstAt), firstAt)).toContain(
      "checked",
    );
    expect(
      text.slice(text.lastIndexOf("<li", secondAt), secondAt),
    ).not.toContain("checked");
    expect(text).not.toContain("subtaskTitle_");
    expect(text).not.toContain('name="subtaskId"');
    expect(text).not.toContain('name="newSubtaskTitle"');
  });

  it("confirms deletion in a dialog before posting to /todos/:id/delete", async () => {
    const title = `simple delete ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/edit?returnTo=%2Fall`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('id="delete-dialog"');
    expect(text).toContain('commandfor="delete-dialog"');
    expect(text).toContain('command="show-modal"');
    expect(text).toContain(`action="/todos/${id}/delete?returnTo=%2Fall"`);
    expect(text).toContain('formmethod="dialog"');
    expect(text).toContain(`「${title}」を削除しますか？`);
    expect(text).toContain("キャンセル");
    expect(text).toContain("削除する");
    expect(text.indexOf('name="memo"')).toBeLessThan(
      text.indexOf('commandfor="delete-dialog"'),
    );
    expect(text.indexOf('commandfor="delete-dialog"')).toBeLessThan(
      text.indexOf('<a href="/all">戻る</a>'),
    );
  });

  it("returns 404 for another users todo", async () => {
    const alice = (await createUserSession("Simple Edit Alice")).cookie;
    const bob = (await createUserSession("Simple Edit Bob")).cookie;
    const id = await createTodoId(alice, `secret ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/edit`, {
      headers: { cookie: bob },
    });
    expect(res.status).toBe(404);
  });

  it("returns 404 for a missing todo", async () => {
    const res = await app.request("/todos/999999/edit", {
      headers: { cookie },
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /todos/:id/edit (MPA)", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Simple Update User")).cookie;
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/edit", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "new title" }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("updates title, memo and list without redirecting and keeps other fields", async () => {
    const id = await createTodoId(cookie, `before ${crypto.randomUUID()}`);
    await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: "before title",
        memo: "old memo",
        dueDate: "2026-12-10",
      }),
    });
    const listId = await createListId(cookie, `dest ${crypto.randomUUID()}`);
    const existingTitle = `existing ${crypto.randomUUID()}`;
    await createTodoInList(cookie, listId, existingTitle);
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: "after title",
        memo: "new memo",
        listId: String(listId),
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(await res.text()).toBe("");

    const dest = await app.request(`/lists/${listId}`, {
      headers: { cookie },
    });
    const destText = await dest.text();
    expect(destText).toContain("after title");
    expect(destText.indexOf("after title")).toBeLessThan(
      destText.indexOf(existingTitle),
    );

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain("after title");
    expect(text).toContain("new memo");
    expect(text).toContain('value="2026-12-10"');
  });

  it("keeps memo and list when only the title is sent", async () => {
    const id = await createTodoId(cookie, `keep ${crypto.randomUUID()}`);
    await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "t", memo: "keep memo" }),
    });
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "t2" }),
    });
    expect(res.status).toBe(200);

    const page = await app.request(`/todos/${id}/edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain("t2");
    expect(text).toContain("keep memo");
  });

  it("updates only the memo when only the memo is sent", async () => {
    const title = `keep title ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ memo: "memo only" }),
    });
    expect(res.status).toBe(200);

    const page = await app.request(`/todos/${id}/edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain(title);
    expect(text).toContain("memo only");
  });

  it("moves only the list when only the listId is sent", async () => {
    const title = `move only ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const listId = await createListId(cookie, `dest ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ listId: String(listId) }),
    });
    expect(res.status).toBe(200);

    const dest = await app.request(`/lists/${listId}`, {
      headers: { cookie },
    });
    expect(await dest.text()).toContain(title);
  });

  it("does nothing when nothing is sent", async () => {
    const title = `keep title ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({}),
    });
    expect(res.status).toBe(200);

    const page = await app.request("/all", { headers: { cookie } });
    expect(await page.text()).toContain(title);
  });

  it("rejects an unknown list without moving", async () => {
    const title = `stay ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, listId: "999999" }),
    });
    expect(res.status).toBe(400);

    const page = await app.request("/all", { headers: { cookie } });
    expect(await page.text()).toContain(title);
  });

  it("rejects an empty title and a too-long memo without updating", async () => {
    const title = `keep title ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const empty = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "   ", memo: "x" }),
    });
    expect(empty.status).toBe(400);

    const tooLong = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, memo: "a".repeat(5001) }),
    });
    expect(tooLong.status).toBe(400);

    const page = await app.request("/all", { headers: { cookie } });
    expect(await page.text()).toContain(title);
  });
});

describe("GET /all shows the simple edit link first in the todo menu", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Simple Edit Link User")).cookie;
  });

  it("places the simple edit link before the full edit link", async () => {
    const id = await createTodoId(cookie, `link me ${crypto.randomUUID()}`);
    const res = await app.request("/all", { headers: { cookie } });
    const text = await res.text();
    const simpleIndex = text.indexOf(`/todos/${id}/edit?returnTo=%2Fall`);
    const fullIndex = text.indexOf(`/todos/${id}/full-edit?returnTo=%2Fall`);
    expect(simpleIndex).toBeGreaterThan(-1);
    expect(fullIndex).toBeGreaterThan(-1);
    expect(simpleIndex).toBeLessThan(fullIndex);
    expect(text).toContain("簡易編集");
  });
});
