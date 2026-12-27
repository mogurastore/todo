import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";

import * as schema from "../../auth-schema";
import app from "../index";
import { archiveListForUser, ensureDefaultList } from "../lib/lists";
import { createTodo } from "../lib/todos";
import { expectClientScriptOnce, formBody } from "../test/request";
import { createUserSession } from "../test/session";

describe("GET /lists/:id filters", () => {
  it("shows only that list todos and menu with returnTo", async () => {
    const { cookie, userId } = await createUserSession("List Detail User");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "second-detail",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const defTitle = `def todo ${crypto.randomUUID()}`;
    const secondTitle = `second todo ${crypto.randomUUID()}`;
    await createTodo(env.DB, def.id, defTitle);
    await createTodo(env.DB, second.id, secondTitle);

    const res = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain(secondTitle);
    expect(text).not.toContain(defTitle);
    expect(text).toContain(`name="returnTo" value="/lists/${second.id}"`);
    expect(text).toContain(`href="/lists/${def.id}"`);
    expect(text).toContain(`href="/lists/${second.id}"`);
  });

  it("places rename, archive and delete in a popover menu beside the list name", async () => {
    const { cookie, userId } = await createUserSession("List Menu User");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "menu-list",
        isDefault: false,
        position: "a1",
      })
      .returning();

    const res = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('popovertarget="list-menu"');
    expect(text).toContain('aria-label="menu-listの操作"');
    expect(text).toContain('id="list-menu"');
    expect(text).toContain('popover="auto"');
    const menuStart = text.indexOf('id="list-menu"');
    const menuEnd = text.indexOf('id="list-rename-dialog"', menuStart);
    const menu = text.slice(menuStart, menuEnd);
    expect(menu).toContain("名前を変更");
    expect(menu).toContain("アーカイブ");
    expect(menu).toContain("削除");
    expect(menu).toContain('commandfor="list-rename-dialog"');
    expect(menu).toContain('commandfor="list-archive-dialog"');
    expect(menu).toContain('commandfor="list-delete-dialog"');

    const defPage = await app.request(`/lists/${def.id}`, {
      headers: { cookie },
    });
    expect(await defPage.text()).not.toContain('popovertarget="list-menu"');
  });

  it("shows rename, unarchive and delete without archive in the menu for an archived list", async () => {
    const { cookie, userId } = await createUserSession(
      "List Menu Archived User",
    );
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "archived-menu-list",
        isDefault: false,
        position: "a1",
      })
      .returning();
    await archiveListForUser(env.DB, second.id, user.id);

    const res = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('popovertarget="list-menu"');
    const menuStart = text.indexOf('id="list-menu"');
    const menuEnd = text.indexOf('id="list-unarchive-dialog"', menuStart);
    const menu = text.slice(menuStart, menuEnd);
    expect(menu).toContain("アーカイブ解除");
    expect(menu).toContain("削除");
    expect(menu).toContain("名前を変更");
    expect(menu).toContain('commandfor="list-unarchive-dialog"');
    expect(menu).toContain('commandfor="list-delete-dialog"');
    expect(menu).toContain('commandfor="list-rename-dialog"');
    expect(menu).not.toContain('commandfor="list-archive-dialog"');
  });

  it("creates a todo in that list from POST /todos", async () => {
    const { cookie, userId } = await createUserSession("List Create User");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "second-create",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const title = `created in second ${crypto.randomUUID()}`;
    const created = await app.request("/todos", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, returnTo: `/lists/${second.id}` }),
    });
    expect(created.status).toBe(302);
    expect(created.headers.get("location")).toBe(`/lists/${second.id}`);

    const secondPage = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    expect(await secondPage.text()).toContain(title);

    const defPage = await app.request(`/lists/${def.id}`, {
      headers: { cookie },
    });
    expect(await defPage.text()).not.toContain(title);
  });
});

describe("GET /lists/:id 404", () => {
  it("returns 404 for unknown and other users list", async () => {
    const alice = await createUserSession("List Alice 404");
    const bob = await createUserSession("List Bob 404");
    const aliceDef = await ensureDefaultList(env.DB, alice.userId);

    const unknown = await app.request("/lists/999999999", {
      headers: { cookie: alice.cookie },
    });
    expect(unknown.status).toBe(404);

    const other = await app.request(`/lists/${aliceDef.id}`, {
      headers: { cookie: bob.cookie },
    });
    expect(other.status).toBe(404);
  });

  it("loads client.ts on the 404 page so logout works", async () => {
    const alice = await createUserSession("List Alice 404 script");
    const res = await app.request("/lists/999999999", {
      headers: { cookie: alice.cookie },
    });
    expect(res.status).toBe(404);
    const text = await res.text();
    expect(text).toContain("Todoが見つかりません");
    expect(text).toContain("data-sign-out");
    expectClientScriptOnce(text);
  });
});
