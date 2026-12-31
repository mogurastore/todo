import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { createTodoId } from "../test/request";
import { createUserSession } from "../test/session";

let cookie: string;

beforeAll(async () => {
  cookie = (await createUserSession("Subtask Toggle User")).cookie;
});

async function createTodoWithSubtasks(
  sessionCookie: string,
  parentTitle: string,
  subtaskTitles: string[],
): Promise<{ todoId: number; subtaskIds: string[] }> {
  const todoId = await createTodoId(sessionCookie, parentTitle);
  const setup = new URLSearchParams();
  setup.append("title", parentTitle);
  for (const subtaskTitle of subtaskTitles) {
    setup.append("newSubtaskTitle", subtaskTitle);
  }
  const saved = await app.request(`/todos/${todoId}/full-edit`, {
    method: "POST",
    headers: {
      cookie: sessionCookie,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: setup.toString(),
  });
  expect(saved.status).toBe(302);
  const page = await app.request(`/todos/${todoId}/full-edit`, {
    headers: { cookie: sessionCookie },
  });
  const subtaskIds = [
    ...(await page.text()).matchAll(/name="subtaskId" value="(\d+)"/g),
  ].map((m) => m[1]);
  expect(subtaskIds).toHaveLength(subtaskTitles.length);
  return { todoId, subtaskIds };
}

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

describe("POST /todos/:id/subtasks/:subtaskId/toggle (htmx)", () => {
  it("marks a subtask as done and back without completing the parent", async () => {
    const parentTitle = `parent ${crypto.randomUUID()}`;
    const firstTitle = `first ${crypto.randomUUID()}`;
    const secondTitle = `second ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(
      cookie,
      parentTitle,
      [firstTitle, secondTitle],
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
    expect(subtaskRowSlice(doneFragment, secondTitle)).not.toContain("checked");

    const editPage = await (
      await app.request(`/todos/${todoId}/edit`, { headers: { cookie } })
    ).text();
    expect(subtaskRowSlice(editPage, firstTitle)).toContain("checked");

    const listPage = await (
      await app.request("/all", { headers: { cookie } })
    ).text();
    expect(listPage).toContain(`${parentTitle}を完了にする`);

    const undone = await app.request(toggleUrl, {
      method: "POST",
      headers: { cookie },
    });
    expect(undone.status).toBe(200);
    const undoneFragment = await undone.text();
    expect(subtaskRowSlice(undoneFragment, firstTitle)).not.toContain(
      "checked",
    );

    const afterPage = await (
      await app.request(`/todos/${todoId}/edit`, { headers: { cookie } })
    ).text();
    expect(subtaskRowSlice(afterPage, firstTitle)).not.toContain("checked");
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/subtasks/1/toggle", {
      method: "POST",
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("returns 404 for another users subtask without changing it", async () => {
    const alice = (await createUserSession("Subtask Toggle Alice")).cookie;
    const bob = (await createUserSession("Subtask Toggle Bob")).cookie;
    const subtaskTitle = `alice child ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(
      alice,
      `alice parent ${crypto.randomUUID()}`,
      [subtaskTitle],
    );
    const res = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}/toggle`,
      { method: "POST", headers: { cookie: bob } },
    );
    expect(res.status).toBe(404);

    const page = await (
      await app.request(`/todos/${todoId}/edit`, { headers: { cookie: alice } })
    ).text();
    expect(subtaskRowSlice(page, subtaskTitle)).not.toContain("checked");
  });

  it("returns 404 when the subtask belongs to another todo", async () => {
    const subtaskTitle = `other parent child ${crypto.randomUUID()}`;
    const owner = await createTodoWithSubtasks(
      cookie,
      `owner ${crypto.randomUUID()}`,
      [subtaskTitle],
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

    const page = await (
      await app.request(`/todos/${owner.todoId}/edit`, {
        headers: { cookie },
      })
    ).text();
    expect(subtaskRowSlice(page, subtaskTitle)).not.toContain("checked");
  });

  it("returns 404 for a missing subtask and invalid ids", async () => {
    const { todoId } = await createTodoWithSubtasks(
      cookie,
      `parent ${crypto.randomUUID()}`,
      [`child ${crypto.randomUUID()}`],
    );
    for (const url of [
      `/todos/${todoId}/subtasks/999999/toggle`,
      `/todos/not-a-number/subtasks/1/toggle`,
      `/todos/${todoId}/subtasks/not-a-number/toggle`,
    ]) {
      const res = await app.request(url, {
        method: "POST",
        headers: { cookie },
      });
      expect(res.status).toBe(404);
    }
  });
});
