import { describe, expect, it } from "vitest";
import app from "../index";
import { createTodoId } from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /todos/:id/delete", () => {
  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/delete", { method: "POST" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("redirects to / when deleting a todo", async () => {
    const owner = (await createUserSession("Delete Owner")).cookie;
    const id = await createTodoId(owner, `remove me ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/delete`, {
      method: "POST",
      headers: { cookie: owner },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
  });

  it("returns 404 for another users todo", async () => {
    const alice = (await createUserSession("Delete Alice")).cookie;
    const bob = (await createUserSession("Delete Bob")).cookie;
    const id = await createTodoId(
      alice,
      `alice delete secret ${crypto.randomUUID()}`,
    );
    const res = await app.request(`/todos/${id}/delete`, {
      method: "POST",
      headers: { cookie: bob },
    });
    expect(res.status).toBe(404);
  });
});
