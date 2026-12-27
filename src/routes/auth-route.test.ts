import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { TEST_SECRET } from "../test/env";
import { expectClientScriptOnce, getDashboard } from "../test/request";
import { createTestSession } from "../test/session";

describe("GET /", () => {
  it("redirects to login when unauthenticated", async () => {
    const res = await app.request("/");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });
});

describe("GET /login", () => {
  it("shows Discord login button", async () => {
    const res = await app.request("/login");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("Discord");
    expect(text).toContain('data-sign-in="discord"');
    expectClientScriptOnce(text);
    expect(text).not.toContain("<h1>");
  });
});

describe("GET /consent", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Consent User",
      email: "consent@example.com",
    });
  });

  it("returns 400 with client.ts loaded when the signed query is missing", async () => {
    const res = await app.request("/consent", { headers: { cookie } });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain("承認情報が見つかりません");
    expect(text).toContain("data-sign-out");
    expectClientScriptOnce(text);
  });

  it("returns 400 with client.ts loaded when the signed query is invalid", async () => {
    const res = await app.request("/consent?sig=invalid", {
      headers: { cookie },
    });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain("承認情報が無効です");
    expect(text).toContain("data-sign-out");
    expectClientScriptOnce(text);
  });
});

describe("GET /api/auth/get-session", () => {
  it("returns null session when unauthenticated", async () => {
    const res = await app.request("/api/auth/get-session");
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  it.each([{ provider: "discord", domain: "discord.com" }])(
    "starts $provider sign-in via JSON endpoint",
    async ({ provider, domain }) => {
      const res = await app.request("/api/auth/sign-in/social", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, callbackURL: "/" }),
      });
      expect(res.status).toBe(200);
      const body = await res.text();
      expect(body).toContain(domain);
    },
  );
});

describe("GET / with D1 session", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = await createTestSession(env.DB, TEST_SECRET);
  });

  it("shows dashboard without header decorations when authenticated", async () => {
    const text = await getDashboard(cookie);
    expectClientScriptOnce(text);
    expect(text).not.toContain("<h1>");
    expect(text).not.toContain("<img");
    expect(text).not.toContain("こんにちは");
  });

  it("redirects authenticated /login to /", async () => {
    const res = await app.request("/login", { headers: { cookie } });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
  });

  it("clears the session on sign-out", async () => {
    const signOut = await app.request("/api/auth/sign-out", {
      method: "POST",
      headers: { cookie, origin: "http://localhost" },
    });
    expect(signOut.status).toBe(200);
    const session = await app.request("/api/auth/get-session", {
      headers: { cookie },
    });
    expect(session.status).toBe(200);
    expect(await session.json()).toBeNull();
  });
});
