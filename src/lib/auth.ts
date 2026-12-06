import { env } from "cloudflare:workers";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../../auth-schema";
import { ensureDefaultList } from "./lists";

export const SOCIAL_PROVIDERS = ["discord"] as const;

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

if (!env.DB) {
  throw new Error("DB バインディングがありません");
}

export const auth = betterAuth({
  appName: "todo",
  basePath: "/api/auth",
  secret: resolveSecret(env.BETTER_AUTH_SECRET),
  baseURL: required(env.BETTER_AUTH_URL, "BETTER_AUTH_URL"),
  advanced: {
    ipAddress: {
      ipAddressHeaders: ["cf-connecting-ip"],
    },
    database: {
      generateId: "serial",
    },
  },
  database: drizzleAdapter(drizzle(env.DB, { schema }), {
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
            await ensureDefaultList(env.DB, userId);
          } catch (e) {
            console.error("ensureDefaultList failed", e);
          }
        },
      },
    },
  },
  socialProviders: {
    discord: {
      clientId: required(env.DISCORD_CLIENT_ID, "DISCORD_CLIENT_ID"),
      clientSecret: required(env.DISCORD_CLIENT_SECRET, "DISCORD_CLIENT_SECRET"),
    },
  },
});
