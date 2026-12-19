import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";

import * as schema from "../../auth-schema";
import app from "../index";
import { ensureDefaultList } from "../lib/lists";
import { createUserSession } from "../test/session";

describe("GET / menu shows list links", () => {
  it("shows default and second list links on /, /all and /plan", async () => {
    const { cookie, userId } = await createUserSession("Menu Lists User");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "second-list",
        isDefault: false,
        position: "a1",
      })
      .returning();

    for (const path of ["/", "/all", "/plan"] as const) {
      const res = await app.request(path, { headers: { cookie } });
      expect(res.status).toBe(200);
      const text = await res.text();
      const detailsStart = text.indexOf("<details");
      const detailsEnd = text.indexOf("</details>");
      expect(detailsStart).toBeGreaterThanOrEqual(0);
      const menuHtml = text.slice(detailsStart, detailsEnd);
      expect(menuHtml).toContain(`href="/lists/${def.id}"`);
      expect(menuHtml).toContain(def.name);
      expect(menuHtml).toContain(`href="/lists/${second.id}"`);
      expect(menuHtml).toContain("second-list");
    }
  });
});
