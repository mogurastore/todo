import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { createTodoId, createTodoWithSubtasks } from "../test/request";
import { createUserSession } from "../test/session";

let cookie: string;

beforeAll(async () => {
  cookie = (await createUserSession("Subtask Delete User")).cookie;
});

describe("GET /todos/:id/edit subtask delete", () => {
  it("shows a delete button for the subtask", async () => {
    const subtaskTitle = `deletable ${crypto.randomUUID()}`;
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
      `hx-post="/todos/${todoId}/subtasks/${subtaskIds[0]}/delete"`,
    );
    expect(text).toContain('hx-target="#subtask-list"');
    expect(text).toContain('hx-swap="outerHTML"');
    expect(text).toContain(">×</button>");
    expect(text).toContain('class="todo-subtask-delete"');
    expect(text).toContain(`aria-label="サブタスク「${subtaskTitle}」を削除"`);
  });
});

describe("POST /todos/:id/subtasks/:subtaskId/delete", () => {
  it("deletes the subtask and returns the subtask-list fragment without it", async () => {
    const firstTitle = `first ${crypto.randomUUID()}`;
    const secondTitle = `second ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(
      cookie,
      `parent ${crypto.randomUUID()}`,
      [firstTitle, secondTitle],
    );
    const deleteUrl = `/todos/${todoId}/subtasks/${subtaskIds[0]}/delete`;

    const res = await app.request(deleteUrl, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const fragment = await res.text();
    expect(fragment).toContain('id="subtask-list"');
    expect(fragment).not.toContain("<html");
    expect(fragment).not.toContain(firstTitle);
    expect(fragment).toContain(secondTitle);
    expect(fragment).not.toContain(deleteUrl);

    const page = await app.request(`/todos/${todoId}/edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).not.toContain(firstTitle);
    expect(text).toContain(secondTitle);
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/subtasks/1/delete", {
      method: "POST",
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("returns 404 for another users subtask", async () => {
    const alice = (await createUserSession("Subtask Delete Alice")).cookie;
    const bob = (await createUserSession("Subtask Delete Bob")).cookie;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(
      alice,
      `alice parent ${crypto.randomUUID()}`,
      [`alice child ${crypto.randomUUID()}`],
    );
    const res = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}/delete`,
      { method: "POST", headers: { cookie: bob } },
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
      `/todos/${otherTodoId}/subtasks/${owner.subtaskIds[0]}/delete`,
      { method: "POST", headers: { cookie } },
    );
    expect(res.status).toBe(404);
  });
});
