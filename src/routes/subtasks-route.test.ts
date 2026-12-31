import { beforeAll, describe, expect, it } from "vitest";

import app from "../index";
import { createTodoId } from "../test/request";
import { createUserSession } from "../test/session";

let cookie: string;

beforeAll(async () => {
  cookie = (await createUserSession("Subtask SingleForm User")).cookie;
});

describe("GET /todos/:id/full-edit subtasks", () => {
  it("shows subtask rows inside the todo edit form", async () => {
    const id = await createTodoId(
      cookie,
      `singleform section ${crypto.randomUUID()}`,
    );
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("サブタスク");
    expect(text).toContain(`action="/todos/${id}/full-edit`);
    expect(text).toContain('name="newSubtaskTitle"');
  });

  it("gives the dynamically added row the same list style", async () => {
    const id = await createTodoId(
      cookie,
      `template style ${crypto.randomUUID()}`,
    );
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const text = await res.text();
    const template = text.match(
      /<template[^>]*data-subtask-template[^>]*>([\s\S]*?)<\/template>/,
    );
    expect(template).not.toBeNull();
    if (!template) {
      throw new Error("template is null");
    }
    expect(template[1]).toContain('class="todo-item"');
    expect(template[1]).toContain('name="newSubtaskTitle"');
  });
});

describe("POST /todos/:id/full-edit subtasks", () => {
  it("creates subtasks together with the todo save", async () => {
    const id = await createTodoId(
      cookie,
      `singleform create ${crypto.randomUUID()}`,
    );
    const params = new URLSearchParams();
    params.append("title", "parent title");
    params.append("newSubtaskTitle", `child A ${crypto.randomUUID()}`);
    params.append("newSubtaskTitle", `child B ${crypto.randomUUID()}`);
    const saved = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    expect(saved.status).toBe(302);
    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain("child A");
    expect(text).toContain("child B");
  });

  it("preserves todo inputs when only subtasks are invalid", async () => {
    const id = await createTodoId(
      cookie,
      `preserve todo ${crypto.randomUUID()}`,
    );
    const changedTitle = `changed parent ${crypto.randomUUID()}`;
    const params = new URLSearchParams();
    params.append("title", changedTitle);
    params.append("newSubtaskTitle", "a".repeat(201));
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain(changedTitle);
    expect(text).toContain("200文字以内");
  });

  it("preserves existing subtask edits when new rows are invalid", async () => {
    const id = await createTodoId(
      cookie,
      `preserve rows ${crypto.randomUUID()}`,
    );
    const setup = new URLSearchParams();
    setup.append("title", "parent");
    setup.append("newSubtaskTitle", `original ${crypto.randomUUID()}`);
    await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: setup.toString(),
    });
    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const match = (await page.text()).match(/name="subtaskId" value="(\d+)"/);
    expect(match).not.toBeNull();
    if (!match) {
      throw new Error("subtaskId match is null");
    }

    const renamed = `renamed ${crypto.randomUUID()}`;
    const save = new URLSearchParams();
    save.append("title", "parent");
    save.append("subtaskId", match[1]);
    save.append(`subtaskTitle_${match[1]}`, renamed);
    save.append("newSubtaskTitle", "a".repeat(201));
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: save.toString(),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain(renamed);
  });
});
