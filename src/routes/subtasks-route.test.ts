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
    expect(text.indexOf("child A")).toBeLessThan(text.indexOf("child B"));
  });

  it("renames, toggles and deletes subtasks in one save", async () => {
    const id = await createTodoId(
      cookie,
      `singleform mixed ${crypto.randomUUID()}`,
    );
    const keepTitle = `keep ${crypto.randomUUID()}`;
    const removeTitle = `remove ${crypto.randomUUID()}`;
    const setup = new URLSearchParams();
    setup.append("title", "parent");
    setup.append("newSubtaskTitle", keepTitle);
    setup.append("newSubtaskTitle", removeTitle);
    await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: setup.toString(),
    });
    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    const ids = [...text.matchAll(/name="subtaskId" value="(\d+)"/g)].map(
      (m) => m[1],
    );
    expect(ids.length).toBe(2);

    const renamed = `renamed ${crypto.randomUUID()}`;
    const save = new URLSearchParams();
    save.append("title", "parent");
    for (const subId of ids) {
      save.append("subtaskId", subId);
    }
    save.append(`subtaskTitle_${ids[0]}`, renamed);
    save.append(`subtaskDone_${ids[0]}`, "on");
    save.append(`subtaskTitle_${ids[1]}`, removeTitle);
    save.append(`subtaskDelete_${ids[1]}`, "on");
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: save.toString(),
    });
    expect(res.status).toBe(302);

    const after = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    const afterText = await after.text();
    expect(afterText).toContain(renamed);
    expect(afterText).not.toContain(removeTitle);
  });

  it("rejects an invalid subtask title without saving anything", async () => {
    const id = await createTodoId(
      cookie,
      `singleform invalid ${crypto.randomUUID()}`,
    );
    const params = new URLSearchParams();
    params.append("title", "parent");
    params.append("newSubtaskTitle", "a".repeat(201));
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("200文字以内");
    const after = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(await after.text()).not.toContain("a".repeat(10));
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
    const after = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(await after.text()).not.toContain(changedTitle);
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

  it("rejects another users subtask id without saving", async () => {
    const alice = (await createUserSession("SingleForm Alice")).cookie;
    const bob = (await createUserSession("SingleForm Bob")).cookie;
    const aliceId = await createTodoId(
      alice,
      `alice parent ${crypto.randomUUID()}`,
    );
    const setup = new URLSearchParams();
    setup.append("title", "alice parent");
    setup.append("newSubtaskTitle", `alice child ${crypto.randomUUID()}`);
    await app.request(`/todos/${aliceId}/full-edit`, {
      method: "POST",
      headers: {
        cookie: alice,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: setup.toString(),
    });
    const alicePage = await app.request(`/todos/${aliceId}/full-edit`, {
      headers: { cookie: alice },
    });
    const match = (await alicePage.text()).match(
      /name="subtaskId" value="(\d+)"/,
    );
    expect(match).not.toBeNull();
    if (!match) {
      throw new Error("subtaskId match is null");
    }

    const bobId = await createTodoId(bob, `bob parent ${crypto.randomUUID()}`);
    const attack = new URLSearchParams();
    attack.append("title", "bob parent");
    attack.append("subtaskId", match[1]);
    attack.append(`subtaskTitle_${match[1]}`, "hacked");
    const res = await app.request(`/todos/${bobId}/full-edit`, {
      method: "POST",
      headers: {
        cookie: bob,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: attack.toString(),
    });
    expect(res.status).toBe(400);

    const after = await app.request(`/todos/${aliceId}/full-edit`, {
      headers: { cookie: alice },
    });
    expect(await after.text()).not.toContain("hacked");
  });
});
