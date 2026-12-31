import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  createListId,
  createTodoId,
  formBody,
  todoIdsInList,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /todos/:id/full-edit move", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Move User")).cookie;
  });

  it("shows the list selector on the full edit page", async () => {
    const id = await createTodoId(cookie, `move select ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('name="listId"');
    expect(text).toContain("所属");
  });

  it("redirects after moving the todo to the specified list", async () => {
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
    const res = await app.request(
      `/todos/${targetId}/full-edit?returnTo=${encodeURIComponent(`/lists/${firstId}`)}`,
      {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: firstTitle, listId: String(secondId) }),
      },
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location") ?? "").toContain(
      `returnTo=${encodeURIComponent(`/lists/${firstId}`)}`,
    );
  });

  it("redirects normally when the same list is selected", async () => {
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
    const res = await app.request(
      `/todos/${targetId}/full-edit?returnTo=${encodeURIComponent(`/lists/${listId}`)}`,
      {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title: after, listId: String(listId) }),
      },
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location") ?? "").toContain(
      `returnTo=${encodeURIComponent(`/lists/${listId}`)}`,
    );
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
    const res = await app.request(
      `/todos/${targetId}/full-edit?returnTo=${encodeURIComponent(`/lists/${listId}`)}`,
      {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title, listId: "999999999" }),
      },
    );
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("移動先のリストが見つかりません");
  });

  it("keeps the entered memo for an invalid destination list", async () => {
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
    const res = await app.request(`/todos/${targetId}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, memo, listId: "999999999" }),
    });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain("移動先のリストが見つかりません");
    expect(text).toContain(memo);
  });

  it("redirects after moving a completed todo with its subtasks", async () => {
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
    const params = new URLSearchParams();
    params.append("title", title);
    params.append("newSubtaskTitle", subtask);
    params.append("listId", String(firstId));
    await app.request(`/todos/${targetId}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    await app.request(`/todos/${targetId}/toggle`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ returnTo: `/lists/${firstId}` }),
    });
    const moveParams = new URLSearchParams();
    moveParams.append("title", title);
    moveParams.append("listId", String(secondId));
    const res = await app.request(`/todos/${targetId}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: moveParams.toString(),
    });
    expect(res.status).toBe(302);
  });
});
