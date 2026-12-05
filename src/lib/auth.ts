import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/schema";

export type AuthEnv = {
  DB?: D1Database;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
};

export const SOCIAL_PROVIDERS = ["github", "discord"] as const;

export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

const FORBIDDEN_SECRETS = [
  'replace-with-openssl-rand-base64-32',
  'test-secret-for-local-dev-only-32-chars!!',
]

function resolveSecret(env: AuthEnv): string {
  const secret = env.BETTER_AUTH_SECRET
  if (!secret || FORBIDDEN_SECRETS.includes(secret)) {
    throw new Error(
      'BETTER_AUTH_SECRET が未設定か仮の値のままです。.dev.vars（開発）か wrangler secret（本番）で本物のランダム値を設定してください',
    )
  }
  return secret
}

export function createAuth(env: AuthEnv) {
  const db = env.DB ? drizzle(env.DB, { schema }) : undefined;

  return betterAuth({
    appName: "todo",
    basePath: "/api/auth",
    secret: resolveSecret(env),
    baseURL: env.BETTER_AUTH_URL,
    database: db
      ? drizzleAdapter(db, {
          provider: "sqlite",
          schema,
        })
      : undefined,
    socialProviders: {
      github: {
        clientId: env.GITHUB_CLIENT_ID ?? "dummy-github-client-id",
        clientSecret: env.GITHUB_CLIENT_SECRET ?? "dummy-github-client-secret",
      },
      discord: {
        clientId: env.DISCORD_CLIENT_ID ?? "dummy-discord-client-id",
        clientSecret: env.DISCORD_CLIENT_SECRET ?? "dummy-discord-client-secret",
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
