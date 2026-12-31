import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import app from "../index";
import { archiveListForUser, ensureDefaultList } from "../lib/lists";
import { createUserSession } from "../test/session";

describe("GET /all archived todos exclusion", () => {
  it("excludes archived todos from /all and /", async () => {
    const { cookie, userId } = await createUserSession("Unarchive Exclude All");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "excluded-list",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const hiddenTitle = `hidden todo ${crypto.randomUUID()}`;
    const visibleTitle = `visible todo ${crypto.randomUUID()}`;
    const { createTodo } = await import("../lib/todos");
    await createTodo(env.DB, second.id, hiddenTitle);
    await createTodo(env.DB, def.id, visibleTitle);
    await archiveListForUser(env.DB, second.id, user.id);

    const allText = await (
      await app.request("/all", { headers: { cookie } })
    ).text();
    expect(allText).toContain(visibleTitle);
    expect(allText).not.toContain(hiddenTitle);

    const todayText = await (
      await app.request("/", { headers: { cookie } })
    ).text();
    expect(todayText).not.toContain(hiddenTitle);
  });
});

describe("POST /lists/:id/unarchive", () => {
  it("unarchives and redirects to the list", async () => {
    const { cookie, userId } = await createUserSession("Unarchive Http");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "unarchive-http",
        isDefault: false,
        position: "a1",
      })
      .returning();
    await archiveListForUser(env.DB, second.id, user.id);
    const res = await app.request(`/lists/${second.id}/unarchive`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/lists/${second.id}`);
  });

  it("returns 404 for an unknown list", async () => {
    const alice = await createUserSession("Unarchive Http Alice");

    const unknown = await app.request("/lists/999999999/unarchive", {
      method: "POST",
      headers: { cookie: alice.cookie },
    });
    expect(unknown.status).toBe(404);
  });

  it("refuses default list", async () => {
    const { cookie, userId } = await createUserSession(
      "Unarchive Http Default",
    );
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const res = await app.request(`/lists/${def.id}/unarchive`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /lists/:id unarchive UI", () => {
  it("shows unarchive dialog on archived list detail", async () => {
    const { cookie, userId } = await createUserSession("Unarchive UI Detail");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "ui-unarchive-detail",
        isDefault: false,
        position: "a1",
      })
      .returning();
    await archiveListForUser(env.DB, second.id, user.id);

    const page = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain("アーカイブ解除");
    expect(text).toContain("list-unarchive-dialog");
    expect(text).toContain(`/lists/${second.id}/unarchive`);
  });
});
