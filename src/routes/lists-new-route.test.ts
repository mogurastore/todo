import { describe, expect, it } from "vitest";

import app from "../index";
import { formBody } from "../test/request";
import { createUserSession } from "../test/session";

describe("GET /lists/new", () => {
  it("shows a create list link at the end of the view switcher", async () => {
    const { cookie } = await createUserSession("List New Menu");
    const res = await app.request("/", { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();
    const detailsStart = text.indexOf("<details");
    const detailsEnd = text.indexOf("</details>");
    expect(detailsStart).toBeGreaterThanOrEqual(0);
    const menuHtml = text.slice(detailsStart, detailsEnd);
    expect(menuHtml).toContain('href="/lists/new"');
    expect(menuHtml).toContain("リストを作成");
  });

  it("shows the create list page", async () => {
    const { cookie } = await createUserSession("List New Page");
    const res = await app.request("/lists/new", { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("リストの作成");
    expect(text).toContain('action="/lists"');
    expect(text).toContain('aria-label="リスト名"');
    expect(text).toContain(">作成</button>");
    expect(text).not.toContain("戻る");
  });
});

describe("POST /lists", () => {
  it("returns 400 and re-renders for an empty name", async () => {
    const { cookie } = await createUserSession("List New Invalid");
    const res = await app.request("/lists", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "" }),
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("リスト名を入力してください");
  });

  it("trims surrounding whitespace and returns 400 for 201 characters", async () => {
    const { cookie } = await createUserSession("List New Trim");
    const res = await app.request("/lists", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "  padded  " }),
    });
    expect(res.status).toBe(302);
    const location = res.headers.get("location");
    if (!location) {
      throw new Error("location header is null");
    }
    const detail = await app.request(location, {
      headers: { cookie },
    });
    expect(await detail.text()).toContain("padded");
    const tooLong = await app.request("/lists", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "あ".repeat(201) }),
    });
    expect(tooLong.status).toBe(400);
  });

  it("redirects to the created list on success", async () => {
    const { cookie } = await createUserSession("List New Create");
    const name = `new list ${crypto.randomUUID()}`;
    const res = await app.request("/lists", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name }),
    });
    expect(res.status).toBe(302);
    const location = res.headers.get("location");
    if (!location) {
      throw new Error("location header is null");
    }
    expect(location).toMatch(/^\/lists\/\d+$/);
    const detail = await app.request(location, { headers: { cookie } });
    expect(detail.status).toBe(200);
    const detailText = await detail.text();
    expect(detailText).toContain(name);
    expect(detailText).toContain("まだTodoがありません");
  });
});
