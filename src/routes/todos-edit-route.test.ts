import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  createListId,
  createTodoId,
  createTodoWithSubtasks,
  formBody,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("GET /todos/:id/edit", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Simple Edit User")).cookie;
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/edit");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("shows title, list, today plan and memo fields that autosave on blur or change", async () => {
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
    expect(text).toContain('name="isToday"');
    expect(text).toContain('aria-label="今日の予定"');
    expect(text).toContain("今日の予定");
    expect(text).toContain('hx-include="#is-today-hidden"');
    const todayInputs = text.match(/<input[^>]*name="isToday"[^>]*>/g) ?? [];
    expect(todayInputs).toHaveLength(2);
    expect(todayInputs[0]).toContain('value="false"');
    expect(todayInputs[1]).toContain('type="checkbox"');
    expect(todayInputs[1]).not.toContain("checked");
    expect(text).toContain('name="memo"');
    expect(text).toContain('aria-label="メモ"');
    expect(
      text.match(new RegExp(`hx-post="/todos/${id}/edit"`, "g")),
    ).toHaveLength(4);
    expect(text.match(/hx-trigger="blur changed"/g)).toHaveLength(2);
    expect(text.match(/hx-trigger="change"/g)).toHaveLength(2);
    expect(text.match(/hx-swap="none"/g)).toHaveLength(4);
    expect(text).not.toContain("保存");
    expect(text).not.toContain('name="dueDate"');
    expect(text).toContain("<legend>サブタスク</legend>");
    expect(text).toContain('<a href="/all">戻る</a>');
  });

  it("shows subtasks in order with their done state", async () => {
    const firstTitle = `first subtask ${crypto.randomUUID()}`;
    const secondTitle = `second subtask ${crypto.randomUUID()}`;
    const { todoId: id, subtaskIds: ids } = await createTodoWithSubtasks(
      cookie,
      `with subtasks ${crypto.randomUUID()}`,
      [firstTitle, secondTitle],
    );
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
});

describe("POST /todos/:id/edit", () => {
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

  it("sets and clears the today plan when isToday is sent", async () => {
    const title = `today toggle ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, dueDate: "2026-12-10" }),
    });

    const checkedParams = new URLSearchParams();
    checkedParams.append("isToday", "false");
    checkedParams.append("isToday", "true");
    const checked = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: checkedParams.toString(),
    });
    expect(checked.status).toBe(200);
    expect(await checked.text()).toBe("");

    const todayPage = await app.request("/", { headers: { cookie } });
    expect(await todayPage.text()).toContain(title);

    const checkedEdit = await app.request(`/todos/${id}/edit`, {
      headers: { cookie },
    });
    const checkedEditText = await checkedEdit.text();
    const checkedInputs =
      checkedEditText.match(/<input[^>]*name="isToday"[^>]*>/g) ?? [];
    expect(checkedInputs).toHaveLength(2);
    expect(checkedInputs[1]).toContain("checked");

    const cleared = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ isToday: "false" }),
    });
    expect(cleared.status).toBe(200);

    const afterClearTodayPage = await app.request("/", {
      headers: { cookie },
    });
    expect(await afterClearTodayPage.text()).not.toContain(title);

    const allPage = await app.request("/all", { headers: { cookie } });
    expect(await allPage.text()).toContain(title);

    const fullEdit = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(await fullEdit.text()).toContain('value="2026-12-10"');
  });

  it("keeps the today plan when only the title is sent", async () => {
    const title = `keep today ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const marked = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ isToday: "true" }),
    });
    expect(marked.status).toBe(200);

    const renamed = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "renamed with today" }),
    });
    expect(renamed.status).toBe(200);

    const todayPage = await app.request("/", { headers: { cookie } });
    expect(await todayPage.text()).toContain("renamed with today");
  });

  it("rejects an unknown list", async () => {
    const title = `stay ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, listId: "999999" }),
    });
    expect(res.status).toBe(400);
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
