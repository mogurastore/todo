import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { TEST_SECRET } from "../test/env";
import { createTestSession } from "../test/session";

describe("GET / default list", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Default List User",
      email: `default-${crypto.randomUUID()}@example.com`,
    });
  });

  it("returns 200 on first access", async () => {
    const res = await app.request("/", { headers: { cookie } });
    expect(res.status).toBe(200);
  });
});
