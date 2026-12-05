import path from 'node:path'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import ssrPlugin from 'vite-ssr-components/plugin'
import { defineConfig } from 'vitest/config'
import { TEST_SECRET } from './src/test/env.ts'

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, 'drizzle'))

  return defineConfig({
    plugins: [
      ssrPlugin(),
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            BETTER_AUTH_SECRET: TEST_SECRET,
            BETTER_AUTH_URL: 'http://localhost',
            GITHUB_CLIENT_ID: 'dummy-github-client-id',
            GITHUB_CLIENT_SECRET: 'dummy-github-client-secret',
          },
        },
      }),
    ],
    test: {
      setupFiles: ['./src/test/apply-migrations.ts'],
    },
  })
})
