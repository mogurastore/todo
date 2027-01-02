import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  createListId,
  editPageText,
  formBody,
  todoIdsInList,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /todos/:id/edit move", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Move User")).cookie;
  });

  it("shows the list selector on the edit page", async () => {
    const firstId = await createListId(cookie, `select ${crypto.randomUUID()}`);
    const title = `move select ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, returnTo: `/lists/${firstId}` }),
    });
    const ids = await todoIdsInList(cookie, firstId);
    const res = await app.request(`/todos/${ids[0]}/edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('name="listId"');
    expect(text).toContain("所属リスト");
  });

  it("moves the todo to the specified list", async () => {
    const firstId = await createListId(cookie, `first ${crypto.randomUUID()}`);
    const secondId = await createListId(
      cookie,
      `second ${crypto.randomUUID()}`,
    );
    const firstTitle = `first todo ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: firstTitle, returnTo: `/lists/${firstId}` }),
    });
    const match = await todoIdsInList(cookie, firstId);
    expect(match.length).toBeGreaterThan(0);
    const targetId = match[0];
    const res = await app.request(`/todos/${targetId}/edit`, {
      method: "POST",
      headers: {
        cookie,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ listId: String(secondId) }),
    });
    expect(res.status).toBe(200);
    expect(await todoIdsInList(cookie, secondId)).toContain(targetId);
    expect(await todoIdsInList(cookie, firstId)).not.toContain(targetId);
  });

  it("updates the title when the same list is selected", async () => {
    const listId = await createListId(cookie, `same ${crypto.randomUUID()}`);
    const title = `same todo ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, returnTo: `/lists/${listId}` }),
    });
    const ids = await todoIdsInList(cookie, listId);
    const targetId = ids[0];
    const after = `same updated ${crypto.randomUUID()}`;
    const res = await app.request(`/todos/${targetId}/edit`, {
      method: "POST",
      headers: {
        cookie,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ title: after, listId: String(listId) }),
    });
    expect(res.status).toBe(200);
    expect(await editPageText(cookie, targetId)).toContain(after);
    expect(await todoIdsInList(cookie, listId)).toContain(targetId);
  });

  it("returns 400 for a nonexistent list", async () => {
    const listId = await createListId(cookie, `invalid ${crypto.randomUUID()}`);
    const title = `invalid todo ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, returnTo: `/lists/${listId}` }),
    });
    const ids = await todoIdsInList(cookie, listId);
    const targetId = ids[0];
    const res = await app.request(`/todos/${targetId}/edit`, {
      method: "POST",
      headers: {
        cookie,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ listId: "999999999" }),
    });
    expect(res.status).toBe(400);
  });

  it("does not save the memo when the destination list is invalid", async () => {
    const listId = await createListId(cookie, `keep ${crypto.randomUUID()}`);
    const title = `keep todo ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, returnTo: `/lists/${listId}` }),
    });
    const ids = await todoIdsInList(cookie, listId);
    const targetId = ids[0];
    const memo = `keep memo ${crypto.randomUUID()}`;
    const res = await app.request(`/todos/${targetId}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ memo, listId: "999999999" }),
    });
    expect(res.status).toBe(400);
    expect(await editPageText(cookie, targetId)).not.toContain(memo);
  });

  it("moves a completed todo with subtasks to the specified list", async () => {
    const firstId = await createListId(
      cookie,
      `done first ${crypto.randomUUID()}`,
    );
    const secondId = await createListId(
      cookie,
      `done second ${crypto.randomUUID()}`,
    );
    const title = `done todo ${crypto.randomUUID()}`;
    const subtask = `done subtask ${crypto.randomUUID()}`;
    await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, returnTo: `/lists/${firstId}` }),
    });
    const ids = await todoIdsInList(cookie, firstId);
    const targetId = ids[0];
    await app.request(`/todos/${targetId}/subtasks`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: subtask }),
    });
    await app.request(`/todos/${targetId}/toggle`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ returnTo: `/lists/${firstId}` }),
    });
    const res = await app.request(`/todos/${targetId}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ listId: String(secondId) }),
    });
    expect(res.status).toBe(200);
    expect(await todoIdsInList(cookie, secondId)).toContain(targetId);
    expect(await editPageText(cookie, targetId)).toContain(subtask);
  });
});
