import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import { createAuth } from "./auth";

describe("createAuth user.create hook", () => {
  it("creates a default list for a new user", async () => {
    const auth = createAuth(env);
    const orm = drizzle(env.DB, { schema });
    const now = new Date();
    const [inserted] = await orm
      .insert(schema.user)
      .values({
        name: "Hook User",
        email: `hook-${crypto.randomUUID()}@example.com`,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    const after = auth.options.databaseHooks?.user?.create?.after;
    expect(after).toBeDefined();
    if (!after) {
      throw new Error("after hook is not defined");
    }
    await after(inserted as never);
    const lists = await orm
      .select()
      .from(schema.list)
      .where(eq(schema.list.userId, inserted.id));
    expect(lists).toHaveLength(1);
    expect(lists[0].isDefault).toBe(true);
  });
});
