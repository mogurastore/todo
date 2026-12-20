import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  archiveList,
  createListId,
  createTodoId,
  createTodoInList,
  createTodoWithSubtasks,
  createTodoWithSubtasksInList,
  formBody,
  getTodoEditPageText,
  subtaskIdsInPageText,
  unarchiveList,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /todos/:id/subtasks", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Subtask Create User")).cookie;
  });

  it("creates one subtask and returns the created row fragment", async () => {
    const todoId = await createTodoId(
      cookie,
      `create parent ${crypto.randomUUID()}`,
    );
    const title = `created sub ${crypto.randomUUID()}`;

    const res = await app.request(`/todos/${todoId}/subtasks`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title }),
    });
    expect(res.status).toBe(201);
    const fragment = await res.text();
    expect(fragment).not.toContain("<html");
    expect(fragment).not.toContain("Todoの編集");
    const id = subtaskIdsInPageText(fragment)[0];
    expect(id).toBeTruthy();
    expect(fragment).toContain(`value="${title}"`);
    expect(fragment).not.toMatch(
      new RegExp(`<input[^>]*name="subtaskDone_${id}"[^>]*checked`),
    );

    const text = await getTodoEditPageText(cookie, todoId);
    expect(text).toContain(`name="subtaskId" value="${id}"`);
    expect(text.split(title)).toHaveLength(2);
  });

  it("creates exactly one more subtask when the todo already has one", async () => {
    const existingTitle = `existing sub ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(cookie, [
      existingTitle,
    ]);
    const title = `second sub ${crypto.randomUUID()}`;

    const res = await app.request(`/todos/${todoId}/subtasks`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title }),
    });
    expect(res.status).toBe(201);

    const text = await getTodoEditPageText(cookie, todoId);
    const ids = subtaskIdsInPageText(text);
    expect(ids).toHaveLength(2);
    expect(ids).toContain(subtaskIds[0]);
    expect(text).toContain(existingTitle);
    expect(text.split(title)).toHaveLength(2);
  });

  it("redirects to /login when unauthenticated and creates nothing", async () => {
    const todoId = await createTodoId(
      cookie,
      `create auth ${crypto.randomUUID()}`,
    );
    const title = `unauthenticated sub ${crypto.randomUUID()}`;
    const res = await app.request(`/todos/${todoId}/subtasks`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");

    const text = await getTodoEditPageText(cookie, todoId);
    expect(text).not.toContain(title);
    expect(text).not.toContain('name="subtaskId"');
  });

  it("returns 404 for another users todo and for a missing todo without creating", async () => {
    const alice = (await createUserSession("Sub Create Alice")).cookie;
    const bob = (await createUserSession("Sub Create Bob")).cookie;
    const aliceTodoId = await createTodoId(
      alice,
      `alice create parent ${crypto.randomUUID()}`,
    );
    const title = `hacked sub ${crypto.randomUUID()}`;

    const byOther = await app.request(`/todos/${aliceTodoId}/subtasks`, {
      method: "POST",
      headers: {
        cookie: bob,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ title }),
    });
    expect(byOther.status).toBe(404);

    const missing = await app.request("/todos/999999/subtasks", {
      method: "POST",
      headers: {
        cookie: alice,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ title }),
    });
    expect(missing.status).toBe(404);
    const missingBody = await missing.text();
    expect(missingBody).toContain("Todoが見つかりません");
    expect(missingBody).not.toContain("<html");

    const text = await getTodoEditPageText(alice, aliceTodoId);
    expect(text).not.toContain(title);
    expect(text).not.toContain('name="subtaskId"');
  });

  it("returns 422 and creates nothing for an empty or too-long title", async () => {
    const todoId = await createTodoId(
      cookie,
      `create invalid ${crypto.randomUUID()}`,
    );

    const empty = await app.request(`/todos/${todoId}/subtasks`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "   " }),
    });
    expect(empty.status).toBe(422);
    const emptyBody = await empty.text();
    expect(emptyBody).toContain("タイトルを入力してください");
    expect(emptyBody).toContain('role="status"');
    expect(emptyBody).not.toContain("<form");

    const tooLong = await app.request(`/todos/${todoId}/subtasks`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "a".repeat(201) }),
    });
    expect(tooLong.status).toBe(422);
    expect(await tooLong.text()).toContain("200文字以内");

    const text = await getTodoEditPageText(cookie, todoId);
    expect(text).not.toContain('name="subtaskId"');
  });

  it("does not create when the todos list is archived", async () => {
    const listId = await createListId(
      cookie,
      `create archived ${crypto.randomUUID()}`,
    );
    const todoId = await createTodoInList(
      cookie,
      listId,
      `create archived parent ${crypto.randomUUID()}`,
    );
    await archiveList(cookie, listId);

    const title = `archived created sub ${crypto.randomUUID()}`;
    const res = await app.request(`/todos/${todoId}/subtasks`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title }),
    });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("アーカイブ中");

    await unarchiveList(cookie, listId);
    const text = await getTodoEditPageText(cookie, todoId);
    expect(text).not.toContain(title);
    expect(text).not.toContain('name="subtaskId"');
  });
});

describe("DELETE /todos/:id/subtasks/:subtaskId", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Subtask Delete User")).cookie;
  });

  it("deletes only the targeted subtask", async () => {
    const firstTitle = `delete first ${crypto.randomUUID()}`;
    const secondTitle = `delete second ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(cookie, [
      firstTitle,
      secondTitle,
    ]);

    const res = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}`,
      {
        method: "DELETE",
        headers: { cookie },
      },
    );
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");

    const text = await getTodoEditPageText(cookie, todoId);
    expect(text).not.toContain(firstTitle);
    expect(text).toContain(secondTitle);
    expect(text).toContain("subtask patch parent");
    const ids = subtaskIdsInPageText(text);
    expect(ids).toEqual([subtaskIds[1]]);
  });

  it("redirects to /login when unauthenticated and deletes nothing", async () => {
    const title = `delete auth ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(cookie, [
      title,
    ]);

    const res = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}`,
      { method: "DELETE" },
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");

    const text = await getTodoEditPageText(cookie, todoId);
    expect(text).toContain(title);
  });

  it("returns 404 for another users subtask, a missing subtask, a subtask of another todo, and a missing todo", async () => {
    const alice = (await createUserSession("Sub Delete Alice")).cookie;
    const bob = (await createUserSession("Sub Delete Bob")).cookie;
    const aliceTitle = `alice delete sub ${crypto.randomUUID()}`;
    const aliceSub = await createTodoWithSubtasks(alice, [aliceTitle]);

    const byOther = await app.request(
      `/todos/${aliceSub.todoId}/subtasks/${aliceSub.subtaskIds[0]}`,
      { method: "DELETE", headers: { cookie: bob } },
    );
    expect(byOther.status).toBe(404);

    const missingSubtask = await app.request(
      `/todos/${aliceSub.todoId}/subtasks/999999`,
      { method: "DELETE", headers: { cookie: alice } },
    );
    expect(missingSubtask.status).toBe(404);

    const otherTodoId = await createTodoId(
      alice,
      `other delete parent ${crypto.randomUUID()}`,
    );
    const wrongTodo = await app.request(
      `/todos/${otherTodoId}/subtasks/${aliceSub.subtaskIds[0]}`,
      { method: "DELETE", headers: { cookie: alice } },
    );
    expect(wrongTodo.status).toBe(404);

    const missingTodo = await app.request(
      `/todos/999999/subtasks/${aliceSub.subtaskIds[0]}`,
      { method: "DELETE", headers: { cookie: alice } },
    );
    expect(missingTodo.status).toBe(404);

    const text = await getTodoEditPageText(alice, aliceSub.todoId);
    expect(text).toContain(aliceTitle);
    expect(text).toContain(
      `name="subtaskId" value="${aliceSub.subtaskIds[0]}"`,
    );
  });

  it("does not delete when the subtask todos list is archived", async () => {
    const listId = await createListId(
      cookie,
      `delete archived ${crypto.randomUUID()}`,
    );
    const title = `archived delete sub ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasksInList(
      cookie,
      listId,
      [title],
    );

    await archiveList(cookie, listId);

    const res = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}`,
      {
        method: "DELETE",
        headers: { cookie },
      },
    );
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("アーカイブ中");

    await unarchiveList(cookie, listId);
    const text = await getTodoEditPageText(cookie, todoId);
    expect(text).toContain(title);
  });
});
