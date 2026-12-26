import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import app from "../index";
import { archiveListForUser, ensureDefaultList } from "../lib/lists";
import {
  createUserSession,
  createUserSessionWithSecondList,
} from "../test/session";

describe("POST /lists/:id/archive", () => {
  it("archives and redirects to the list", async () => {
    const { cookie, userId } = await createUserSession("Archive Http");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "archive-http",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const res = await app.request(`/lists/${second.id}/archive`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/lists/${second.id}`);

    const [row] = await orm
      .select()
      .from(schema.list)
      .where(eq(schema.list.id, second.id))
      .limit(1);
    expect(row.isArchived).toBe(true);
  });

  it("redirects to the list when already archived", async () => {
    const { cookie, userId, second } = await createUserSessionWithSecondList(
      "Archive Http Already",
      "archive-http-already",
    );
    await archiveListForUser(env.DB, second.id, userId);
    const res = await app.request(`/lists/${second.id}/archive`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/lists/${second.id}`);
  });

  it("refuses default list and unknown or other users list", async () => {
    const alice = await createUserSession("Archive Http Alice");
    const bob = await createUserSession("Archive Http Bob");
    const aliceDef = await ensureDefaultList(env.DB, alice.userId);

    const defRes = await app.request(`/lists/${aliceDef.id}/archive`, {
      method: "POST",
      headers: { cookie: alice.cookie },
    });
    expect(defRes.status).toBe(400);
    expect(await defRes.text()).toContain(
      "デフォルトのリストはアーカイブできません",
    );

    const unknown = await app.request("/lists/999999999/archive", {
      method: "POST",
      headers: { cookie: alice.cookie },
    });
    expect(unknown.status).toBe(404);

    const other = await app.request(`/lists/${aliceDef.id}/archive`, {
      method: "POST",
      headers: { cookie: bob.cookie },
    });
    expect(other.status).toBe(404);
  });
});

describe("GET /archived UI", () => {
  it("links to /archived from menu and shows archived list on /archived", async () => {
    const { cookie, userId } = await createUserSession("Archive UI");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "ui-archive",
        isDefault: false,
        position: "a1",
      })
      .returning();
    await archiveListForUser(env.DB, second.id, user.id);

    const res = await app.request("/all", { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();
    const detailsStart = text.indexOf("<details");
    const detailsEnd = text.indexOf("</details>");
    const menuHtml = text.slice(detailsStart, detailsEnd);
    expect(menuHtml).toContain('href="/archived"');
    expect(menuHtml).not.toContain("ui-archive");

    const archivedRes = await app.request("/archived", { headers: { cookie } });
    expect(archivedRes.status).toBe(200);
    const archivedText = await archivedRes.text();
    expect(archivedText).toContain('href="/archived"');
    expect(archivedText).toContain(`href="/lists/${second.id}"`);
    expect(archivedText).toContain("ui-archive");
  });

  it("shows empty message on /archived when no lists are archived", async () => {
    const { cookie, userId } = await createUserSession("Archive UI Empty");
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);

    const archivedRes = await app.request("/archived", { headers: { cookie } });
    expect(archivedRes.status).toBe(200);
    const archivedText = await archivedRes.text();
    expect(archivedText).toContain("アーカイブ済みのリストはありません");
  });

  it("shows archive button and dialog on non-default list detail", async () => {
    const { cookie, userId } = await createUserSession("Archive UI Detail");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "ui-archive-detail",
        isDefault: false,
        position: "a1",
      })
      .returning();

    const secondPage = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    const secondText = await secondPage.text();
    expect(secondText).toContain("アーカイブ");
    expect(secondText).toContain("list-archive-dialog");
    expect(secondText).toContain(`/lists/${second.id}/archive`);

    const defPage = await app.request(`/lists/${def.id}`, {
      headers: { cookie },
    });
    const defText = await defPage.text();
    expect(defText).not.toContain("list-archive-dialog");
  });
});
