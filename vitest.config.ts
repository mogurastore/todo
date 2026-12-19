import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import ssrPlugin from "vite-ssr-components/plugin";
import { defineConfig } from "vitest/config";
import { TEST_SECRET } from "./src/test/env.ts";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(
    path.join(import.meta.dirname, "drizzle"),
  );

  return defineConfig({
    plugins: [
      ssrPlugin(),
      cloudflareTest({
        config: "./cloudflare.config.ts",
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            BETTER_AUTH_SECRET: TEST_SECRET,
            BETTER_AUTH_URL: "http://localhost",
            DISCORD_CLIENT_ID: "dummy-discord-client-id",
            DISCORD_CLIENT_SECRET: "dummy-discord-client-secret",
          },
        },
      }),
    ],
    test: {
      setupFiles: ["./src/test/apply-migrations.ts"],
      exclude: ["**/apm_modules/**", "**/node_modules/**", "**/dist/**"],
    },
  });
});
