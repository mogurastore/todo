import { env } from "cloudflare:workers";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../../auth-schema";
import { ensureDefaultList } from "./lists";

export const SOCIAL_PROVIDERS = ["discord"] as const;

export type AuthBindings = {
  DB?: D1Database;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
};

const FORBIDDEN_SECRETS = [
  "replace-with-openssl-rand-base64-32",
  "test-secret-for-local-dev-only-32-chars!!",
];

export function resolveSecret(value: string | undefined): string {
  if (!value || FORBIDDEN_SECRETS.includes(value)) {
    throw new Error(
      "BETTER_AUTH_SECRET が未設定か仮の値のままです。.dev.vars（開発）か wrangler secret（本番）で本物のランダム値を設定してください",
    );
  }
  return value;
}

export function required(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(
      `${name} が未設定です。.dev.vars（開発）か wrangler secret（本番）で設定してください`,
    );
  }
  return value;
}

export function createAuth(bindings: AuthBindings) {
  const db = bindings.DB;
  if (!db) {
    throw new Error("DB バインディングがありません");
  }
  return betterAuth({
    appName: "todo",
    basePath: "/api/auth",
    secret: resolveSecret(bindings.BETTER_AUTH_SECRET),
    baseURL: required(bindings.BETTER_AUTH_URL, "BETTER_AUTH_URL"),
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"],
      },
      database: {
        generateId: "serial",
      },
    },
    database: drizzleAdapter(drizzle(db, { schema }), {
      provider: "sqlite",
      schema,
    }),
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            try {
              const userId = Number((user as { id?: unknown }).id);
              if (!Number.isInteger(userId)) {
                return;
              }
              await ensureDefaultList(db, userId);
            } catch (e) {
              console.error("ensureDefaultList failed", e);
            }
          },
        },
      },
    },
    socialProviders: {
      discord: {
        clientId: required(bindings.DISCORD_CLIENT_ID, "DISCORD_CLIENT_ID"),
        clientSecret: required(
          bindings.DISCORD_CLIENT_SECRET,
          "DISCORD_CLIENT_SECRET",
        ),
      },
    },
  });
}

export function getAuth(overrides?: Partial<AuthBindings>) {
  return createAuth({ ...(env as unknown as AuthBindings), ...overrides });
}
