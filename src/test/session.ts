import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../../auth-schema";
import { ensureDefaultList } from "../lib/lists";
import { TEST_SECRET } from "./env";

async function signCookieValue(token: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(token),
  );
  const base64 = btoa(String.fromCharCode(...new Uint8Array(signature)));
  return encodeURIComponent(`${token}.${base64}`);
}

export async function createTestSession(
  db: D1Database,
  secret: string,
  user: { name?: string; email?: string; image?: string } = {},
) {
  const orm = drizzle(db, { schema });
  const now = new Date();
  const [insertedUser] = await orm
    .insert(schema.user)
    .values({
      name: user.name ?? "Test User",
      email: user.email ?? "test@example.com",
      emailVerified: true,
      image: user.image,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: schema.user.id });
  const userId = insertedUser.id;
  const token = crypto.randomUUID().replace(/-/g, "");
  await orm.insert(schema.session).values({
    token,
    userId,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    createdAt: now,
    updatedAt: now,
  });
  const signed = await signCookieValue(token, secret);
  return `better-auth.session_token=${signed}`;
}

export async function createListWithUser(name = "Test User") {
  const orm = drizzle(env.DB, { schema });
  const now = new Date();
  const [user] = await orm
    .insert(schema.user)
    .values({
      name,
      email: `${name.replace(/[^a-zA-Z0-9]/g, "")}-${crypto.randomUUID()}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: schema.user.id });
  return ensureDefaultList(env.DB, user.id);
}

export async function createUserSession(name: string) {
  const email = `${name.replace(/[^a-zA-Z0-9]/g, "")}-${crypto.randomUUID()}@example.com`;
  const cookie = await createTestSession(env.DB, TEST_SECRET, { name, email });
  const orm = drizzle(env.DB, { schema });
  const [user] = await orm
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, email))
    .limit(1);
  return { cookie, email, userId: user.id };
}

export async function createUserSessionWithSecondList(
  sessionName: string,
  listName: string,
) {
  const { cookie, userId } = await createUserSession(sessionName);
  const orm = drizzle(env.DB, { schema });
  const def = await ensureDefaultList(env.DB, userId);
  const [second] = await orm
    .insert(schema.list)
    .values({
      userId,
      name: listName,
      isDefault: false,
      position: "a1",
    })
    .returning();
  return { cookie, userId, def, second };
}
