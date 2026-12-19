import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";

import * as schema from "../../auth-schema";
import app from "../index";
import { ensureDefaultList } from "../lib/lists";
import { formBody } from "../test/request";
import { createUserSession } from "../test/session";

describe("POST /lists/:id/rename", () => {
  it("renames and redirects to the list detail", async () => {
    const { cookie, userId } = await createUserSession("Rename Http");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "before-http",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const res = await app.request(`/lists/${second.id}/rename`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "after-http" }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/lists/${second.id}`);
    const detail = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    expect(await detail.text()).toContain("after-http");
  });

  it("trims and rejects empty and too-long names with dialog open", async () => {
    const { cookie, userId } = await createUserSession("Rename Http Invalid");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "before-invalid",
        isDefault: false,
        position: "a1",
      })
      .returning();

    const empty = await app.request(`/lists/${second.id}/rename`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "" }),
    });
    expect(empty.status).toBe(400);
    const emptyText = await empty.text();
    expect(emptyText).toContain("リスト名を入力してください");
    expect(emptyText).toContain("list-rename-dialog");
    expect(emptyText).toContain("open");

    const tooLong = await app.request(`/lists/${second.id}/rename`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "あ".repeat(201) }),
    });
    expect(tooLong.status).toBe(400);
    expect(await tooLong.text()).toContain(
      "リスト名は200文字以内で入力してください",
    );

    const padded = await app.request(`/lists/${second.id}/rename`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "  padded-name  " }),
    });
    expect(padded.status).toBe(302);
    const detail = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    expect(await detail.text()).toContain("padded-name");
  });

  it("refuses default list and unknown or other users list", async () => {
    const alice = await createUserSession("Rename Http Alice");
    const bob = await createUserSession("Rename Http Bob");
    const aliceDef = await ensureDefaultList(env.DB, alice.userId);

    const defRes = await app.request(`/lists/${aliceDef.id}/rename`, {
      method: "POST",
      headers: {
        cookie: alice.cookie,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ name: "changed" }),
    });
    expect(defRes.status).toBe(400);
    expect(await defRes.text()).toContain(
      "デフォルトのリスト名は変更できません",
    );

    const unknown = await app.request("/lists/999999999/rename", {
      method: "POST",
      headers: {
        cookie: alice.cookie,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ name: "x" }),
    });
    expect(unknown.status).toBe(404);

    const other = await app.request(`/lists/${aliceDef.id}/rename`, {
      method: "POST",
      headers: {
        cookie: bob.cookie,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ name: "x" }),
    });
    expect(other.status).toBe(404);
  });
});

describe("GET /lists/:id rename UI", () => {
  it("shows dialog only for non-default lists", async () => {
    const { cookie, userId } = await createUserSession("Rename UI");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "ui-second",
        isDefault: false,
        position: "a1",
      })
      .returning();

    const secondPage = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    const secondText = await secondPage.text();
    expect(secondText).toContain("名前を変更");
    expect(secondText).toContain("list-rename-dialog");
    expect(secondText).toContain(`/lists/${second.id}/rename`);

    const defPage = await app.request(`/lists/${def.id}`, {
      headers: { cookie },
    });
    const defText = await defPage.text();
    expect(defText).not.toContain("名前を変更");
    expect(defText).not.toContain("list-rename-dialog");
  });

  it("submits the rename form on Enter instead of cancelling", async () => {
    const { cookie, userId } = await createUserSession("Rename UI Enter");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "enter-second",
        isDefault: false,
        position: "a1",
      })
      .returning();

    const page = await app.request(`/lists/${second.id}`, {
      headers: { cookie },
    });
    const text = await page.text();
    const dialogStart = text.indexOf('id="list-rename-dialog"');
    expect(dialogStart).toBeGreaterThanOrEqual(0);
    const dialogEnd = text.indexOf("</dialog>", dialogStart);
    const dialog = text.slice(dialogStart, dialogEnd);
    const buttons = [
      ...dialog.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g),
    ].map(([, attrs, label]) => ({ attrs, label: label.trim() }));
    const firstSubmit = buttons.find(({ attrs }) => {
      const type = attrs.match(/type="([^"]*)"/)?.[1];
      return type === undefined || type === "submit";
    });
    expect(firstSubmit?.label).toBe("保存");
    const cancel = buttons.find(({ label }) => label === "キャンセル");
    expect(cancel?.attrs).toMatch(/formmethod="dialog"|command="close"/);
  });
});
