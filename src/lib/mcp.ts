import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { MCP_SCOPE, getAuth, resolveMcpResource, type AuthBindings } from "./auth";

export function createEmptyMcpHandler() {
  return createMcpHandler(
    () =>
      new McpServer({
        name: "todo-mcp",
        version: "0.1.0",
      }),
    {
      legacy: "reject",
    },
  );
}

export async function handleMcpRequest(request: Request, overrides?: Partial<AuthBindings>) {
  const auth = getAuth(overrides);
  const baseURL =
    overrides?.BETTER_AUTH_URL ??
    (env as unknown as AuthBindings).BETTER_AUTH_URL ??
    "http://localhost";
  const resource = resolveMcpResource(baseURL);
  const mcpHandler = createEmptyMcpHandler();
  const protectedHandler = requireMcpAuth(auth, (req) => mcpHandler.fetch(req), {
    resource,
    requiredScopes: [MCP_SCOPE],
  });
  return protectedHandler(request);
}
