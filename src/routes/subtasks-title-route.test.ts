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
  cookie = (await createUserSession("Subtask Title User")).cookie;
});

describe("GET /todos/:id/edit subtask title input", () => {
  it("shows a text input that posts the title on blur", async () => {
    const subtaskTitle = `renamable ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(
      cookie,
      `parent ${crypto.randomUUID()}`,
      [subtaskTitle],
    );
    const res = await app.request(`/todos/${todoId}/edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain(
      `hx-post="/todos/${todoId}/subtasks/${subtaskIds[0]}/title"`,
    );
    expect(text).toContain('hx-trigger="blur changed"');
    expect(text).toContain('hx-swap="none"');
    expect(text).toContain('name="title"');
    expect(text).toContain(`value="${subtaskTitle}"`);
    expect(text).toContain(
      `aria-label="サブタスクのタイトル「${subtaskTitle}」"`,
    );
    expect(text).toContain('class="todo-title"');
    expect(text).toContain("required");
    expect(text).toContain('pattern=".*\\S.*"');
    expect(text).toContain('maxlength="200"');
    expect(text).not.toContain(
      `<span class="todo-title">${subtaskTitle}</span>`,
    );
  });
});

describe("POST /todos/:id/subtasks/:subtaskId/title", () => {
  it("renames the subtask with the trimmed title and returns an empty 200", async () => {
    const oldTitle = `old ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(
      cookie,
      `parent ${crypto.randomUUID()}`,
      [oldTitle],
    );
    const newTitle = `new ${crypto.randomUUID()}`;
    const res = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}/title`,
      {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: `  ${newTitle}  ` }),
      },
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");

    const page = await app.request(`/todos/${todoId}/edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain(`value="${newTitle}"`);
    expect(text).not.toContain(oldTitle);
  });

  it("rejects an empty, whitespace-only, or overlong title with an empty 400", async () => {
    const oldTitle = `old ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(
      cookie,
      `parent ${crypto.randomUUID()}`,
      [oldTitle],
    );
    for (const title of ["", "   ", "a".repeat(201)]) {
      const res = await app.request(
        `/todos/${todoId}/subtasks/${subtaskIds[0]}/title`,
        {
          method: "POST",
          headers: {
            cookie,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: formBody({ title }),
        },
      );
      expect(res.status).toBe(400);
      expect(await res.text()).toBe("");
    }

    const page = await app.request(`/todos/${todoId}/edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain(`value="${oldTitle}"`);
    expect(text).not.toContain("a".repeat(201));
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/subtasks/1/title", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "new title" }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("returns 404 for another users subtask", async () => {
    const alice = (await createUserSession("Subtask Title Alice")).cookie;
    const bob = (await createUserSession("Subtask Title Bob")).cookie;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(
      alice,
      `alice parent ${crypto.randomUUID()}`,
      [`alice child ${crypto.randomUUID()}`],
    );
    const res = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}/title`,
      {
        method: "POST",
        headers: {
          cookie: bob,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: "hijacked" }),
      },
    );
    expect(res.status).toBe(404);
  });

  it("returns 404 when the subtask belongs to another todo", async () => {
    const owner = await createTodoWithSubtasks(
      cookie,
      `owner ${crypto.randomUUID()}`,
      [`other parent child ${crypto.randomUUID()}`],
    );
    const otherTodoId = await createTodoId(
      cookie,
      `other ${crypto.randomUUID()}`,
    );
    const res = await app.request(
      `/todos/${otherTodoId}/subtasks/${owner.subtaskIds[0]}/title`,
      {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: "hijacked" }),
      },
    );
    expect(res.status).toBe(404);
  });
});
