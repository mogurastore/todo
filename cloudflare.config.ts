import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "todo",
    compatibilityDate: "2026-11-30",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/index.tsx",
    workersDev: false,
    domains: ["todo.mogura.dev"],
    env: {
      BETTER_AUTH_SECRET: bindings.secret(),
      DISCORD_CLIENT_ID: bindings.secret(),
      DISCORD_CLIENT_SECRET: bindings.secret(),
      BETTER_AUTH_URL: bindings.secret(),
      DB: bindings.d1({
        name: "todo-db",
        id: "4acaf7f0-7b0c-4379-a003-c39e86150a87",
      }),
    },
  },
});
