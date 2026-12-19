import { Hono } from "hono";
import { type AuthBindings, getAuth } from "../lib/auth";
import { handleMcpRequest } from "../lib/mcp";

const app = new Hono();

app.on(["POST", "GET", "HEAD", "OPTIONS"], "/api/auth/*", (c) => {
  return getAuth(c.env as Partial<AuthBindings>).handler(c.req.raw);
});

app.on(["GET", "HEAD", "OPTIONS"], "/.well-known/*", (c) => {
  return getAuth(c.env as Partial<AuthBindings>).handler(c.req.raw);
});

app.all("/mcp", async (c) => {
  if (c.req.method !== "POST") {
    return c.text("Method Not Allowed", 405, { Allow: "POST" });
  }
  return handleMcpRequest(c.req.raw, c.env as Partial<AuthBindings>);
});

export default app;
