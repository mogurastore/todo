import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";

import * as schema from "../../auth-schema";
import app from "../index";
import { ensureDefaultList } from "../lib/lists";
import { createUserSession } from "../test/session";

describe("POST /lists/:id/delete", () => {
  it("deletes and redirects to /all", async () => {
    const { cookie, userId } = await createUserSession("Delete Http");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "delete-http",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const res = await app.request(`/lists/${second.id}/delete`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/all");
    const detail = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    expect(detail.status).toBe(404);
  });

  it("refuses default list and unknown or other users list", async () => {
    const alice = await createUserSession("Delete Http Alice");
    const bob = await createUserSession("Delete Http Bob");
    const aliceDef = await ensureDefaultList(env.DB, alice.userId);

    const defRes = await app.request(`/lists/${aliceDef.id}/delete`, {
      method: "POST",
      headers: { cookie: alice.cookie },
    });
    expect(defRes.status).toBe(400);
    expect(await defRes.text()).toContain("デフォルトのリストは削除できません");

    const unknown = await app.request("/lists/999999999/delete", {
      method: "POST",
      headers: { cookie: alice.cookie },
    });
    expect(unknown.status).toBe(404);

    const other = await app.request(`/lists/${aliceDef.id}/delete`, {
      method: "POST",
      headers: { cookie: bob.cookie },
    });
    expect(other.status).toBe(404);
  });
});

describe("GET /lists/:id delete UI", () => {
  it("shows delete button only for non-default lists with notice", async () => {
    const { cookie, userId } = await createUserSession("Delete UI");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "ui-delete",
        isDefault: false,
        position: "a1",
      })
      .returning();

    const secondPage = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    const secondText = await secondPage.text();
    expect(secondText).toContain("削除");
    expect(secondText).toContain("list-delete-dialog");
    expect(secondText).toContain(`/lists/${second.id}/delete`);
    expect(secondText).toContain("リスト内のTodoもすべて削除されます");

    const defPage = await app.request(`/lists/${def.id}`, {
      headers: { cookie },
    });
    const defText = await defPage.text();
    expect(defText).not.toContain("list-delete-dialog");
  });
});
