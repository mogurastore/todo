import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  archiveList,
  createListId,
  createTodoId,
  createTodoInList,
  createTodoWithSubtasks,
  formBody,
  getTodoEditPageText,
  todoIdsInList,
  unarchiveList,
} from "../test/request";
import { createUserSession } from "../test/session";

async function createTodoWithEveryPatchableField(
  cookie: string,
): Promise<number> {
  const id = await createTodoId(cookie, `rich ${crypto.randomUUID()}`);
  const params = new URLSearchParams();
  params.append("title", "rich title");
  params.append("memo", "keep memo marker");
  params.append("dueDate", "2026-12-14");
  params.append("isToday", "on");
  params.append("recurrenceInterval", "1");
  params.append("recurrenceUnit", "week");
  params.append("recurrenceWeekdays", "1");
  const res = await app.request(`/todos/${id}/edit`, {
    method: "POST",
    headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  expect(res.status).toBe(302);
  return id;
}

function todayCheckboxInput(text: string): string {
  return text.match(/<input[^>]*name="isToday"[^>]*>/)?.[0] ?? "";
}

function subtaskDoneInput(text: string, subtaskId: string): string {
  return (
    text.match(
      new RegExp(`<input[^>]*name="subtaskDone_${subtaskId}"[^>]*>`),
    )?.[0] ?? ""
  );
}

describe("PATCH /todos/:id", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Patch User")).cookie;
  });

  it("updates only the title and preserves the other fields", async () => {
    const id = await createTodoWithEveryPatchableField(cookie);
    const after = `patched title ${crypto.randomUUID()}`;
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: after }),
    });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");

    const text = await getTodoEditPageText(cookie, id);
    expect(text).toContain(after);
    expect(text).toContain("keep memo marker");
    expect(text).toContain('value="2026-12-14"');
    expect(todayCheckboxInput(text)).toContain("checked");
    expect(text).toContain('value="week"');
  });

  it("ignores present fields that are not declared in fields", async () => {
    const id = await createTodoWithEveryPatchableField(cookie);
    const after = `declared title ${crypto.randomUUID()}`;
    const params = new URLSearchParams();
    params.append("fields", "title");
    params.append("title", after);
    params.append("memo", "undeclared memo change");
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    expect(res.status).toBe(204);

    const text = await getTodoEditPageText(cookie, id);
    expect(text).toContain(after);
    expect(text).toContain("keep memo marker");
    expect(text).not.toContain("undeclared memo change");
  });

  it("redirects to /login when unauthenticated and saves nothing", async () => {
    const id = await createTodoId(cookie, `patch auth ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "unauthenticated change" }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");

    const text = await getTodoEditPageText(cookie, id);
    expect(text).not.toContain("unauthenticated change");
  });

  it("returns 404 for another users todo without saving", async () => {
    const alice = (await createUserSession("Patch Alice")).cookie;
    const bob = (await createUserSession("Patch Bob")).cookie;
    const id = await createTodoId(alice, `alice patch ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: {
        cookie: bob,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ title: "hacked title" }),
    });
    expect(res.status).toBe(404);

    const text = await getTodoEditPageText(alice, id);
    expect(text).not.toContain("hacked title");
  });

  it("returns 404 for a missing todo", async () => {
    const res = await app.request("/todos/999999", {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "ghost" }),
    });
    expect(res.status).toBe(404);
    const body = await res.text();
    expect(body).toContain("Todoが見つかりません");
    expect(body).not.toContain("<html");
    expect(body).not.toContain("Todoの編集");
  });

  it("clears the due date and memo when explicitly targeted empty", async () => {
    const id = await createTodoId(cookie, `clear patch ${crypto.randomUUID()}`);
    const setup = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: "clear patch title",
        memo: "memo to clear",
        dueDate: "2026-12-11",
      }),
    });
    expect(setup.status).toBe(302);

    const params = new URLSearchParams();
    params.append("fields", "dueDate,memo");
    params.append("dueDate", "");
    params.append("memo", "");
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    expect(res.status).toBe(204);

    const text = await getTodoEditPageText(cookie, id);
    expect(text).not.toContain("2026-12-11");
    expect(text).not.toContain("memo to clear");
    expect(text).toContain("clear patch title");
  });

  it("clears today when isToday is targeted but not sent", async () => {
    const id = await createTodoWithEveryPatchableField(cookie);
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ fields: "isToday" }),
    });
    expect(res.status).toBe(204);

    const text = await getTodoEditPageText(cookie, id);
    expect(todayCheckboxInput(text)).not.toBe("");
    expect(todayCheckboxInput(text)).not.toContain("checked");
    expect(text).toContain("keep memo marker");
  });

  it("clears the recurrence when the recurrence group is targeted empty", async () => {
    const id = await createTodoWithEveryPatchableField(cookie);
    const params = new URLSearchParams();
    params.append(
      "fields",
      "recurrenceInterval,recurrenceUnit,recurrenceWeekdays",
    );
    params.append("recurrenceInterval", "");
    params.append("recurrenceUnit", "");
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    expect(res.status).toBe(204);

    const text = await getTodoEditPageText(cookie, id);
    expect(text).not.toContain(
      'aria-label="繰り返しの間隔" min="1" max="99" value="1"',
    );
    expect(text).toContain('value="2026-12-14"');
  });

  it("returns a 422 fragment and saves nothing for an empty title", async () => {
    const id = await createTodoWithEveryPatchableField(cookie);
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "   " }),
    });
    expect(res.status).toBe(422);
    const body = await res.text();
    expect(body).toContain("タイトルを入力してください");
    expect(body).toContain('role="status"');
    expect(body).not.toContain("<form");
    expect(body).not.toContain("Todoの編集");

    const text = await getTodoEditPageText(cookie, id);
    expect(text).toContain("rich title");
  });

  it("returns 422 and saves nothing for a too-long memo", async () => {
    const id = await createTodoWithEveryPatchableField(cookie);
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ memo: "a".repeat(5001) }),
    });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("メモは5000文字以内");

    const text = await getTodoEditPageText(cookie, id);
    expect(text).toContain("keep memo marker");
  });

  it("returns 422 and saves nothing for an inconsistent recurrence", async () => {
    const id = await createTodoId(
      cookie,
      `bad recurrence ${crypto.randomUUID()}`,
    );
    const params = new URLSearchParams();
    params.append(
      "fields",
      "recurrenceInterval,recurrenceUnit,recurrenceWeekdays,dueDate",
    );
    params.append("dueDate", "2026-12-14");
    params.append("recurrenceInterval", "1");
    params.append("recurrenceUnit", "");
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("繰り返しの単位を選択してください");

    const text = await getTodoEditPageText(cookie, id);
    expect(text).not.toContain(
      'aria-label="繰り返しの間隔" min="1" max="99" value="1"',
    );
  });

  it("returns 422 and saves nothing for an invalid due date", async () => {
    const id = await createTodoId(cookie, `bad due ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ dueDate: "2026-02-30" }),
    });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("YYYY-MM-DD");
  });

  it("moves the todo to the targeted list only", async () => {
    const id = await createTodoWithEveryPatchableField(cookie);
    const listId = await createListId(
      cookie,
      `patch target ${crypto.randomUUID()}`,
    );
    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ listId: String(listId) }),
    });
    expect(res.status).toBe(204);

    expect(await todoIdsInList(cookie, listId)).toContain(id);
    const text = await getTodoEditPageText(cookie, id);
    expect(text).toContain("rich title");
    expect(text).toContain("keep memo marker");
  });

  it("returns 422 and does not move for a missing or other users list", async () => {
    const id = await createTodoId(cookie, `move bad ${crypto.randomUUID()}`);
    const other = (await createUserSession("Patch List Owner")).cookie;
    const foreignListId = await createListId(
      other,
      `foreign ${crypto.randomUUID()}`,
    );
    for (const listId of ["999999", String(foreignListId)]) {
      const res = await app.request(`/todos/${id}`, {
        method: "PATCH",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ listId }),
      });
      expect(res.status).toBe(422);
      expect(await res.text()).toContain("移動先のリストが見つかりません");
    }
  });

  it("does not save when the todos list is archived", async () => {
    const listId = await createListId(
      cookie,
      `patch archived ${crypto.randomUUID()}`,
    );
    const id = await createTodoInList(
      cookie,
      listId,
      `archived patch ${crypto.randomUUID()}`,
    );
    await archiveList(cookie, listId);

    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "changed while archived" }),
    });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("アーカイブ中");

    await unarchiveList(cookie, listId);
    const text = await getTodoEditPageText(cookie, id);
    expect(text).not.toContain("changed while archived");
  });

  it("returns 422 and does not move into an archived list", async () => {
    const id = await createTodoId(
      cookie,
      `move archived ${crypto.randomUUID()}`,
    );
    const listId = await createListId(
      cookie,
      `patch move archived ${crypto.randomUUID()}`,
    );
    await archiveList(cookie, listId);

    const res = await app.request(`/todos/${id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ listId: String(listId) }),
    });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("アーカイブ中");
    expect(await todoIdsInList(cookie, listId)).not.toContain(id);
  });
});

describe("PATCH /todos/:id/subtasks/:subtaskId", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Subtask Patch User")).cookie;
  });

  it("updates only the targeted subtask title", async () => {
    const firstTitle = `sub first ${crypto.randomUUID()}`;
    const secondTitle = `sub second ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(cookie, [
      firstTitle,
      secondTitle,
    ]);

    const renamed = `sub renamed ${crypto.randomUUID()}`;
    const res = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}`,
      {
        method: "PATCH",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: renamed }),
      },
    );
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");

    const text = await getTodoEditPageText(cookie, todoId);
    expect(text).toContain(renamed);
    expect(text).not.toContain(firstTitle);
    expect(text).toContain(secondTitle);
    expect(text).toContain("subtask patch parent");
    expect(subtaskDoneInput(text, subtaskIds[0])).not.toContain("checked");
  });

  it("updates only isDone and clears it when targeted but not sent", async () => {
    const title = `sub done ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(cookie, [
      title,
    ]);

    const done = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}`,
      {
        method: "PATCH",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ isDone: "on" }),
      },
    );
    expect(done.status).toBe(204);
    let text = await getTodoEditPageText(cookie, todoId);
    expect(subtaskDoneInput(text, subtaskIds[0])).toContain("checked");
    expect(text).toContain(title);

    const cleared = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}`,
      {
        method: "PATCH",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ fields: "isDone" }),
      },
    );
    expect(cleared.status).toBe(204);
    text = await getTodoEditPageText(cookie, todoId);
    expect(subtaskDoneInput(text, subtaskIds[0])).not.toContain("checked");
    expect(text).toContain(title);
  });

  it("returns 422 and saves nothing for an empty subtask title", async () => {
    const title = `sub keep ${crypto.randomUUID()}`;
    const { todoId, subtaskIds } = await createTodoWithSubtasks(cookie, [
      title,
    ]);

    const params = new URLSearchParams();
    params.append("fields", "title,isDone");
    params.append("title", "");
    params.append("isDone", "on");
    const res = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}`,
      {
        method: "PATCH",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      },
    );
    expect(res.status).toBe(422);
    const body = await res.text();
    expect(body).toContain("タイトルを入力してください");
    expect(body).toContain('role="status"');
    expect(body).not.toContain("<form");

    const text = await getTodoEditPageText(cookie, todoId);
    expect(text).toContain(title);
    expect(subtaskDoneInput(text, subtaskIds[0])).not.toContain("checked");
  });

  it("redirects to /login when unauthenticated and saves nothing", async () => {
    const { todoId, subtaskIds } = await createTodoWithSubtasks(cookie, [
      `sub auth ${crypto.randomUUID()}`,
    ]);
    const res = await app.request(
      `/todos/${todoId}/subtasks/${subtaskIds[0]}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formBody({ title: "unauthenticated subtask" }),
      },
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");

    const text = await getTodoEditPageText(cookie, todoId);
    expect(text).not.toContain("unauthenticated subtask");
  });

  it("returns 404 for another users subtask, a missing subtask, and a subtask of another todo", async () => {
    const alice = (await createUserSession("Sub Patch Alice")).cookie;
    const bob = (await createUserSession("Sub Patch Bob")).cookie;
    const aliceTitle = `alice sub ${crypto.randomUUID()}`;
    const aliceSub = await createTodoWithSubtasks(alice, [aliceTitle]);

    const byOther = await app.request(
      `/todos/${aliceSub.todoId}/subtasks/${aliceSub.subtaskIds[0]}`,
      {
        method: "PATCH",
        headers: {
          cookie: bob,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: "hacked subtask" }),
      },
    );
    expect(byOther.status).toBe(404);

    const missingSubtask = await app.request(
      `/todos/${aliceSub.todoId}/subtasks/999999`,
      {
        method: "PATCH",
        headers: {
          cookie: alice,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: "ghost subtask" }),
      },
    );
    expect(missingSubtask.status).toBe(404);

    const otherTodoId = await createTodoId(
      alice,
      `other parent ${crypto.randomUUID()}`,
    );
    const wrongTodo = await app.request(
      `/todos/${otherTodoId}/subtasks/${aliceSub.subtaskIds[0]}`,
      {
        method: "PATCH",
        headers: {
          cookie: alice,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: "cross todo subtask" }),
      },
    );
    expect(wrongTodo.status).toBe(404);

    const missingTodo = await app.request(
      `/todos/999999/subtasks/${aliceSub.subtaskIds[0]}`,
      {
        method: "PATCH",
        headers: {
          cookie: alice,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: "ghost todo subtask" }),
      },
    );
    expect(missingTodo.status).toBe(404);

    const text = await getTodoEditPageText(alice, aliceSub.todoId);
    expect(text).toContain(aliceTitle);
    expect(text).not.toContain("hacked subtask");
    expect(text).not.toContain("cross todo subtask");
  });

  it("does not save when the subtask todos list is archived", async () => {
    const listId = await createListId(
      cookie,
      `sub archived ${crypto.randomUUID()}`,
    );
    const todoId = await createTodoInList(
      cookie,
      listId,
      `sub archived parent ${crypto.randomUUID()}`,
    );
    const title = `archived sub ${crypto.randomUUID()}`;
    const setup = new URLSearchParams();
    setup.append("title", "sub archived parent");
    setup.append("newSubtaskTitle", title);
    const saved = await app.request(`/todos/${todoId}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: setup.toString(),
    });
    expect(saved.status).toBe(302);
    const subId = (await getTodoEditPageText(cookie, todoId)).match(
      /name="subtaskId" value="(\d+)"/,
    )?.[1];
    expect(subId).toBeTruthy();

    await archiveList(cookie, listId);

    const res = await app.request(`/todos/${todoId}/subtasks/${subId}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "changed while archived" }),
    });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("アーカイブ中");

    await unarchiveList(cookie, listId);
    const text = await getTodoEditPageText(cookie, todoId);
    expect(text).toContain(title);
    expect(text).not.toContain("changed while archived");
  });
});
