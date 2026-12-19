import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import app from "../index";
import { TEST_SECRET } from "../test/env";
import { createTestSession } from "../test/session";

describe("GET / default list", () => {
  let cookie: string;
  let userId: number;

  beforeAll(async () => {
    cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Default List User",
      email: `default-${crypto.randomUUID()}@example.com`,
    });
    const orm = drizzle(env.DB, { schema });
    const sessionToken = decodeURIComponent(cookie.split("=")[1]).split(".")[0];
    const [found] = await orm
      .select({ userId: schema.session.userId })
      .from(schema.session)
      .where(eq(schema.session.token, sessionToken))
      .limit(1);
    userId = found.userId;
  });

  it("creates a default list on first access", async () => {
    const orm = drizzle(env.DB, { schema });
    const before = await orm
      .select()
      .from(schema.list)
      .where(eq(schema.list.userId, userId));
    expect(before).toHaveLength(0);
    const res = await app.request("/", { headers: { cookie } });
    expect(res.status).toBe(200);
    const after = await orm
      .select()
      .from(schema.list)
      .where(eq(schema.list.userId, userId));
    expect(after).toHaveLength(1);
    expect(after[0].isDefault).toBe(true);
  });
});
