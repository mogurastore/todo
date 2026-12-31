import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { createTodoId, createTodoWithSubtasks } from "../test/request";
import { createUserSession } from "../test/session";

let cookie: string;

beforeAll(async () => {
  cookie = (await createUserSession("Subtask Toggle User")).cookie;
});

function subtaskRowSlice(text: string, subtaskTitle: string): string {
  const at = text.indexOf(subtaskTitle);
  expect(at).toBeGreaterThan(-1);
  return text.slice(text.lastIndexOf("<li", at), text.indexOf("</li>", at));
}

describe("GET /todos/:id/edit subtask toggle", () => {
  it("shows an enabled checkbox that posts to the subtask toggle", async () => {
    const subtaskTitle = `toggleable ${crypto.randomUUID()}`;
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
    const row = subtaskRowSlice(text, subtaskTitle);
    expect(row).toContain(
      `hx-post="/todos/${todoId}/subtasks/${subtaskIds[0]}/toggle"`,
    );
    expect(row).toContain('hx-trigger="change"');
    expect(row).toContain('hx-target="#subtask-list"');
    expect(row).not.toContain("disabled");
  });
});

describe("POST /todos/:id/subtasks/:subtaskId/toggle", () => {
  it("returns the subtask-list fragment with the toggled subtask checked", async () => {
    const firstTitle = `first ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(
      cookie,
      `parent ${crypto.randomUUID()}`,
      [firstTitle],
    );
    const toggleUrl = `/todos/${todoId}/subtasks/${subtaskIds[0]}/toggle`;

    const done = await app.request(toggleUrl, {
      method: "POST",
      headers: { cookie },
    });
    expect(done.status).toBe(200);
    const doneFragment = await done.text();
    expect(doneFragment).toContain('id="subtask-list"');
    expect(doneFragment).not.toContain("<html");
    expect(doneFragment).toContain(`hx-post="${toggleUrl}"`);
    expect(subtaskRowSlice(doneFragment, firstTitle)).toContain("checked");
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/subtasks/1/toggle", {
      method: "POST",
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("returns 404 for another users subtask", async () => {
    const alice = (await createUserSession("Subtask Toggle Alice")).cookie;
    const bob = (await createUserSession("Subtask Toggle Bob")).cookie;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(
      alice,
      `alice parent ${crypto.randomUUID()}`,
      [`alice child ${crypto.randomUUID()}`],
    );
    const res = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}/toggle`,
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
      `/todos/${otherTodoId}/subtasks/${owner.subtaskIds[0]}/toggle`,
      { method: "POST", headers: { cookie } },
    );
    expect(res.status).toBe(404);
  });
});
