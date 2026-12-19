import type { Context, Next } from "hono";
import { type AuthBindings, getAuth } from "../lib/auth";

export type SessionUser = {
  id: string | number;
  name?: string | null;
  email?: string | null;
  image?: string | null;
};

export async function getSession(c: Context) {
  try {
    const session = await getAuth(
      c.env as Partial<AuthBindings>,
    ).api.getSession({
      headers: c.req.raw.headers,
    });
    return session as {
      user: {
        id: string | number;
        name?: string | null;
        email?: string | null;
        image?: string | null;
      };
    } | null;
  } catch (e) {
    console.error("getSession failed", e);
    return null;
  }
}

export async function requireAuth(
  c: Context<{ Variables: { user: SessionUser } }>,
  next: Next,
) {
  const session = await getSession(c);
  const user = session?.user;
  if (!user) {
    return c.redirect("/login");
  }
  c.set("user", user);
  await next();
}
