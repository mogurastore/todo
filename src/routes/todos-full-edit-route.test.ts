import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { createTodoId, formBody } from "../test/request";
import { createUserSession } from "../test/session";

describe("GET /todos/:id/full-edit", () => {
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

describe("POST /todos/:id/full-edit", () => {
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

describe("POST /todos/:id/delete", () => {
  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/delete", { method: "POST" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("redirects to / when deleting a todo", async () => {
    const owner = (await createUserSession("Delete Owner")).cookie;
    const id = await createTodoId(owner, `remove me ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/delete`, {
      method: "POST",
      headers: { cookie: owner },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
  });

  it("returns 404 for another users todo", async () => {
    const alice = (await createUserSession("Delete Alice")).cookie;
    const bob = (await createUserSession("Delete Bob")).cookie;
    const id = await createTodoId(
      alice,
      `alice delete secret ${crypto.randomUUID()}`,
    );
    const res = await app.request(`/todos/${id}/delete`, {
      method: "POST",
      headers: { cookie: bob },
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /todos/:id/full-edit dueDate", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Due Date User")).cookie;
  });

  it("rejects an invalid due date and keeps the entered value", async () => {
    const title = `keep due ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, dueDate: "2026-02-30" }),
    });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain("YYYY-MM-DD");
    expect(text).toContain('value="2026-02-30"');
  });
});

describe("POST /todos/:id/full-edit memo", () => {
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
});

describe("POST /todos/:id/full-edit isToday", () => {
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
});

describe("GET /all shows links to edit pages", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Edit Link User")).cookie;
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

describe("POST /todos/:id/full-edit recurrence", () => {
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
});
