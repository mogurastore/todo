import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  createTodoId,
  createTodoWithSubtasks,
  formBody,
} from "../test/request";
import { createUserSession } from "../test/session";

let cookie: string;

beforeAll(async () => {
  cookie = (await createUserSession("Subtask Create User")).cookie;
});

describe("GET /todos/:id/edit subtask add form", () => {
  it("shows the add form even when the todo has no subtasks", async () => {
    const todoId = await createTodoId(
      cookie,
      `no subtasks ${crypto.randomUUID()}`,
    );
    const res = await app.request(`/todos/${todoId}/edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("<legend>サブタスク</legend>");
    expect(text).toContain(`hx-post="/todos/${todoId}/subtasks"`);
    expect(text).toContain('hx-target="#subtask-section"');
    expect(text).toContain('name="title"');
    expect(text).toContain('aria-label="サブタスクのタイトル"');
    expect(text).toContain("追加");
  });
});

describe("POST /todos/:id/subtasks", () => {
  it("creates the subtask at the front and persists it", async () => {
    const existingTitle = `existing ${crypto.randomUUID()}`;
    const { todoId } = await createTodoWithSubtasks(
      cookie,
      `parent ${crypto.randomUUID()}`,
      [existingTitle],
    );
    const newTitle = `new subtask ${crypto.randomUUID()}`;
    const res = await app.request(`/todos/${todoId}/subtasks`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: newTitle }),
    });
    expect(res.status).toBe(200);
    const fragment = await res.text();
    expect(fragment).not.toContain("<html");
    expect(fragment).toContain('id="subtask-section"');
    expect(fragment).toContain(newTitle);
    expect(fragment.indexOf(newTitle)).toBeLessThan(
      fragment.indexOf(existingTitle),
    );
    expect(fragment).not.toContain("checked");

    const page = await app.request(`/todos/${todoId}/edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text.indexOf(newTitle)).toBeGreaterThanOrEqual(0);
    expect(text.indexOf(newTitle)).toBeLessThan(text.indexOf(existingTitle));
  });

  it("rejects an empty or whitespace-only title with an alert", async () => {
    const existingTitle = `existing ${crypto.randomUUID()}`;
    const { todoId } = await createTodoWithSubtasks(
      cookie,
      `parent ${crypto.randomUUID()}`,
      [existingTitle],
    );
    for (const title of ["", "   "]) {
      const res = await app.request(`/todos/${todoId}/subtasks`, {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title }),
      });
      expect(res.status).toBe(200);
      const fragment = await res.text();
      expect(fragment).toContain('role="alert"');
      expect(fragment).toContain("タイトルを入力してください");
      expect(fragment).toContain(existingTitle);
    }
  });

  it("rejects a title over 200 characters and keeps the input", async () => {
    const existingTitle = `existing ${crypto.randomUUID()}`;
    const { todoId } = await createTodoWithSubtasks(
      cookie,
      `parent ${crypto.randomUUID()}`,
      [existingTitle],
    );
    const longTitle = "a".repeat(201);
    const res = await app.request(`/todos/${todoId}/subtasks`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: longTitle }),
    });
    expect(res.status).toBe(200);
    const fragment = await res.text();
    expect(fragment).toContain('role="alert"');
    expect(fragment).toContain("タイトルは200文字以内で入力してください");
    expect(fragment).toContain(`value="${longTitle}"`);
    expect(fragment).toContain(existingTitle);

    const page = await app.request(`/todos/${todoId}/edit`, {
      headers: { cookie },
    });
    expect(await page.text()).not.toContain(longTitle);
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/subtasks", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "new title" }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("returns 404 for another users todo", async () => {
    const alice = (await createUserSession("Subtask Create Alice")).cookie;
    const bob = (await createUserSession("Subtask Create Bob")).cookie;
    const todoId = await createTodoId(alice, `secret ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${todoId}/subtasks`, {
      method: "POST",
      headers: {
        cookie: bob,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ title: "hijacked" }),
    });
    expect(res.status).toBe(404);
  });

  it("allows creating subtasks with duplicate titles", async () => {
    const todoId = await createTodoId(
      cookie,
      `duplicates ${crypto.randomUUID()}`,
    );
    const title = `same subtask ${crypto.randomUUID()}`;
    for (let i = 0; i < 2; i++) {
      const res = await app.request(`/todos/${todoId}/subtasks`, {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title }),
      });
      expect(res.status).toBe(200);
    }
    const page = await app.request(`/todos/${todoId}/edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text.split(`<span class="todo-title">${title}</span>`)).toHaveLength(
      3,
    );
  });
});
