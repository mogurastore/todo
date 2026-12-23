import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { createTodoId, formBody } from "../test/request";
import { createUserSession } from "../test/session";

describe("GET /todos/:id/full-edit (MPA)", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Edit User")).cookie;
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/full-edit");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("shows an edit form with the current title", async () => {
    const title = `edit me ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("<form");
    expect(text).toContain(`action="/todos/${id}/full-edit`);
    expect(text).toContain('name="title"');
    expect(text).toContain(title);
  });

  it("returns 404 for another users todo", async () => {
    const alice = (await createUserSession("Edit Alice")).cookie;
    const bob = (await createUserSession("Edit Bob")).cookie;
    const title = `alice edit secret ${crypto.randomUUID()}`;
    const id = await createTodoId(alice, title);
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie: bob },
    });
    expect(res.status).toBe(404);
  });

  it("returns 404 for a missing todo", async () => {
    const res = await app.request("/todos/999999/full-edit", {
      headers: { cookie },
    });
    expect(res.status).toBe(404);
  });

  it("shows a delete form that posts to /todos/:id/delete", async () => {
    const id = await createTodoId(cookie, `delete me ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain(`action="/todos/${id}/delete`);
    expect(text).toContain("削除");
  });

  it("confirms deletion in a dialog before posting", async () => {
    const id = await createTodoId(
      cookie,
      `confirm delete ${crypto.randomUUID()}`,
    );
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("<dialog");
    expect(text).toContain('id="delete-dialog"');
    expect(text).toContain('commandfor="delete-dialog"');
    expect(text).toContain('command="show-modal"');
    expect(text).toContain(`action="/todos/${id}/delete`);
    expect(text).toContain('formmethod="dialog"');
    expect(text).toContain("キャンセル");
    expect(text).toContain("削除する");
  });
});

describe("POST /todos/:id/full-edit (MPA)", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Update User")).cookie;
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/full-edit", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "new title" }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("updates the title and stays on the edit page", async () => {
    const id = await createTodoId(cookie, `before ${crypto.randomUUID()}`);
    const after = `after ${crypto.randomUUID()}`;
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: after }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location") ?? "").toContain(
      `/todos/${id}/full-edit`,
    );

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(await page.text()).toContain(after);
  });

  it("rejects an empty title without updating", async () => {
    const title = `keep me ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "   " }),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("タイトルを入力してください");

    const page = await app.request("/all", { headers: { cookie } });
    expect(await page.text()).toContain(title);
  });

  it("returns 404 for another users todo", async () => {
    const alice = (await createUserSession("Update Alice")).cookie;
    const bob = (await createUserSession("Update Bob")).cookie;
    const id = await createTodoId(
      alice,
      `alice update secret ${crypto.randomUUID()}`,
    );
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: {
        cookie: bob,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ title: "hacked" }),
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /todos/:id/delete (MPA)", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Delete User")).cookie;
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/delete", { method: "POST" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("deletes the todo and redirects to /", async () => {
    const owner = (await createUserSession("Delete Owner")).cookie;
    const title = `remove me ${crypto.randomUUID()}`;
    const id = await createTodoId(owner, title);
    const res = await app.request(`/todos/${id}/delete`, {
      method: "POST",
      headers: { cookie: owner },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");

    const page = await app.request("/all", { headers: { cookie: owner } });
    expect(await page.text()).not.toContain(title);
  });

  it("returns 404 for another users todo without deleting", async () => {
    const alice = (await createUserSession("Delete Alice")).cookie;
    const bob = (await createUserSession("Delete Bob")).cookie;
    const title = `alice delete secret ${crypto.randomUUID()}`;
    const id = await createTodoId(alice, title);
    const res = await app.request(`/todos/${id}/delete`, {
      method: "POST",
      headers: { cookie: bob },
    });
    expect(res.status).toBe(404);

    const page = await app.request("/all", { headers: { cookie: alice } });
    expect(await page.text()).toContain(title);
  });

  it("returns 404 for a missing todo", async () => {
    const res = await app.request("/todos/999999/delete", {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(404);
  });

  it("returns 404 for an invalid id", async () => {
    const res = await app.request("/todos/not-a-number/delete", {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /todos/:id/full-edit dueDate (MPA)", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Due Date User")).cookie;
  });

  it("updates the due date and shows it on GET /all", async () => {
    const id = await createTodoId(cookie, `due ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "due title", dueDate: "2026-12-10" }),
    });
    expect(res.status).toBe(302);

    const page = await app.request("/all", { headers: { cookie } });
    expect(await page.text()).toContain("2026-12-10");
  });

  it("clears the due date when empty", async () => {
    const id = await createTodoId(cookie, `clear ${crypto.randomUUID()}`);
    await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "clear title", dueDate: "2026-12-11" }),
    });
    const cleared = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "clear title", dueDate: "" }),
    });
    expect(cleared.status).toBe(302);

    const page = await app.request("/all", { headers: { cookie } });
    expect(await page.text()).not.toContain("2026-12-11");
  });

  it("rejects an invalid due date without updating", async () => {
    const title = `keep due ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, dueDate: "2026-02-30" }),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("YYYY-MM-DD");
  });

  it("shows the current due date in the edit form", async () => {
    const id = await createTodoId(cookie, `show due ${crypto.randomUUID()}`);
    await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "show due", dueDate: "2026-12-10" }),
    });
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const text = await res.text();
    expect(text).toContain('name="dueDate"');
    expect(text).toContain('value="2026-12-10"');
  });
});

describe("POST /todos/:id/full-edit memo (MPA)", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Memo User")).cookie;
  });

  it("shows a memo field in the edit form", async () => {
    const id = await createTodoId(cookie, `memo field ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('name="memo"');
    expect(text).toContain("メモ");
  });

  it("saves a multiline memo and shows it afterwards", async () => {
    const id = await createTodoId(cookie, `memo ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "memo title", memo: "one\ntwo" }),
    });
    expect(res.status).toBe(302);

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain('name="memo"');
    expect(text).toContain("one\ntwo");
  });

  it("clears the memo when empty", async () => {
    const id = await createTodoId(cookie, `clear memo ${crypto.randomUUID()}`);
    await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "memo title", memo: "keep" }),
    });
    const cleared = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "memo title", memo: "" }),
    });
    expect(cleared.status).toBe(302);

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).not.toContain("keep");
  });

  it("rejects a too-long memo without updating", async () => {
    const title = `keep memo ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, memo: "saved" }),
    });
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, memo: "a".repeat(5001) }),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("メモは5000文字以内");

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(await page.text()).toContain("saved");
  });
});

describe("POST /todos/:id/full-edit isToday (MPA)", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Today User")).cookie;
  });

  it("shows an unchecked today-plan box for a todo without a focus date", async () => {
    const id = await createTodoId(cookie, `today plain ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("今日の予定");
    const input = text.match(/<input[^>]*name="isToday"[^>]*>/)?.[0] ?? "";
    expect(input).not.toBe("");
    expect(input).not.toContain("checked");
  });

  it("saves today when checked and shows it checked afterwards", async () => {
    const id = await createTodoId(cookie, `today save ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "today title", isToday: "on" }),
    });
    expect(res.status).toBe(302);

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const input =
      (await page.text()).match(/<input[^>]*name="isToday"[^>]*>/)?.[0] ?? "";
    expect(input).toContain("checked");
  });

  it("clears the focus date when unchecked", async () => {
    const id = await createTodoId(cookie, `today clear ${crypto.randomUUID()}`);
    await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "today title", isToday: "on" }),
    });
    const cleared = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "today title" }),
    });
    expect(cleared.status).toBe(302);

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const input =
      (await page.text()).match(/<input[^>]*name="isToday"[^>]*>/)?.[0] ?? "";
    expect(input).not.toBe("");
    expect(input).not.toContain("checked");
  });
});

describe("GET /all shows links to edit pages", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Edit Link User")).cookie;
  });

  it("shows an edit link for each todo", async () => {
    const title = `link me ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request("/all", { headers: { cookie } });
    const text = await res.text();
    expect(text).toContain(`/todos/${id}/full-edit`);
  });

  it("places the edit link in the menu at the right end of each todo", async () => {
    const title = `right end ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request("/all", { headers: { cookie } });
    const text = await res.text();
    expect(text).toContain(`popovertarget="todo-menu-${id}"`);
    expect(text).toContain(
      `<a href="/todos/${id}/full-edit?returnTo=%2Fall" class="menu-item">編集</a>`,
    );
  });
});

describe("POST /todos/:id/full-edit recurrence (MPA)", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Recurrence User")).cookie;
  });

  it("shows recurrence fields in the edit form", async () => {
    const id = await createTodoId(
      cookie,
      `recurrence field ${crypto.randomUUID()}`,
    );
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('name="recurrenceInterval"');
    expect(text).toContain('name="recurrenceUnit"');
    expect(text).toContain('name="recurrenceWeekdays"');
    expect(text).toContain('<div class="grid">');
    expect(text).toContain("繰り返し");
    expect(text).toContain("繰り返し曜日");
  });

  it("saves a weekly recurrence and shows it afterwards", async () => {
    const id = await createTodoId(cookie, `recurrence ${crypto.randomUUID()}`);
    const params = new URLSearchParams();
    params.append("title", "recurrence title");
    params.append("dueDate", "2026-12-14");
    params.append("recurrenceInterval", "1");
    params.append("recurrenceUnit", "week");
    params.append("recurrenceWeekdays", "1");
    params.append("recurrenceWeekdays", "3");
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    expect(res.status).toBe(302);

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain('name="recurrenceInterval"');
    expect(text).toContain('value="1"');
    expect(text).toContain('value="week"');
    expect(text).toContain('value="1"');
    expect(text).toContain('value="3"');
  });

  it("rejects weekly recurrence without weekdays", async () => {
    const id = await createTodoId(cookie, `no weekdays ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: "no weekdays",
        dueDate: "2026-12-14",
        recurrenceInterval: "1",
        recurrenceUnit: "week",
      }),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("繰り返し曜日を選択してください");
  });

  it("rejects a due date that does not match the weekdays", async () => {
    const id = await createTodoId(cookie, `mismatch ${crypto.randomUUID()}`);
    const params = new URLSearchParams();
    params.append("title", "mismatch");
    params.append("dueDate", "2026-12-15");
    params.append("recurrenceInterval", "1");
    params.append("recurrenceUnit", "week");
    params.append("recurrenceWeekdays", "1");
    params.append("recurrenceWeekdays", "3");
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("締め切り日は選択した曜日");
  });

  it("clears the recurrence when empty", async () => {
    const id = await createTodoId(
      cookie,
      `clear recurrence ${crypto.randomUUID()}`,
    );
    await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: "recurrence title",
        dueDate: "2026-12-10",
        recurrenceInterval: "2",
        recurrenceUnit: "month",
      }),
    });
    const cleared = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: "recurrence title",
        recurrenceInterval: "",
        recurrenceUnit: "",
      }),
    });
    expect(cleared.status).toBe(302);

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain('aria-label="繰り返しの間隔"');
    expect(text).not.toContain(
      'aria-label="繰り返しの間隔" min="1" max="99" value="2"',
    );
  });

  it("rejects a one-sided recurrence without updating", async () => {
    const title = `keep recurrence ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const setupParams = new URLSearchParams();
    setupParams.append("title", title);
    setupParams.append("dueDate", "2026-12-14");
    setupParams.append("recurrenceInterval", "1");
    setupParams.append("recurrenceUnit", "week");
    setupParams.append("recurrenceWeekdays", "1");
    await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: setupParams.toString(),
    });
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, recurrenceInterval: "1", recurrenceUnit: "" }),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("繰り返しの単位を選択してください");

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(await page.text()).toContain('value="1"');
  });

  it("rejects an out-of-range interval", async () => {
    const title = `bad interval ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title,
        dueDate: "2026-12-10",
        recurrenceInterval: "0",
        recurrenceUnit: "week",
      }),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("繰り返しの間隔は1から99");
  });

  it("rejects a recurrence without a due date", async () => {
    const title = `no due recurrence ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title,
        recurrenceInterval: "1",
        recurrenceUnit: "week",
      }),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain(
      "繰り返しを設定するには締め切り日を入力してください",
    );
  });
});
