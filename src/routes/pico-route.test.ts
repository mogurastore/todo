import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { TEST_SECRET } from "../test/env";
import { getDashboard } from "../test/request";
import { createTestSession } from "../test/session";

describe("GET /login Pico CSS", () => {
  it("login page references style.css with responsive markup", async () => {
    const res = await app.request("/login");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("style.css");
    expect(text).not.toContain("pico");
    expect(text).toContain('<meta name="viewport"');
    expect(text).toContain('class="container"');
    expect(text).toContain("<header");
    expect(text).toContain("<nav");
    expect(text).toContain('<a href="/">');
    expect(text).not.toContain("data-sign-out");
  });

  describe("with D1 session", () => {
    let cookie: string;

    beforeAll(async () => {
      cookie = await createTestSession(env.DB, TEST_SECRET, {
        name: "Pico User",
      });
    });

    it("dashboard uses Pico CSS container markup", async () => {
      const text = await getDashboard(cookie);
      expect(text).toContain("style.css");
      expect(text).not.toContain("pico");
      expect(text).toContain('class="container"');
      expect(text).toContain("<header");
      expect(text).toContain("<nav");
      expect(text).toContain("data-sign-out");
    });
  });
});
