import { describe, expect, it } from "vitest";
import app from "../index";

function jsonRpcBody(method: string) {
  return JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {} });
}

function requestUnauthenticatedMcp() {
  return app.request("/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: jsonRpcBody("initialize"),
  });
}

function challengeScopes(wwwAuthenticate: string): string[] {
  const scope = (wwwAuthenticate.match(/scope="([^"]*)"/) ?? [])[1] ?? "";
  return scope.split(" ").filter(Boolean);
}

describe("POST /mcp unauthenticated", () => {
  it("returns 401 with discovery info to start the authorization flow", async () => {
    const res = await requestUnauthenticatedMcp();
    expect(res.status).toBe(401);
    const www = res.headers.get("www-authenticate");
    expect(www).toContain("resource_metadata");
    const body = (await res.json()) as { jsonrpc: string; error: unknown };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.error).toBeDefined();
  });

  it("advertises todo and offline_access in the 401 challenge", async () => {
    const res = await requestUnauthenticatedMcp();
    expect(res.status).toBe(401);
    const www = res.headers.get("www-authenticate") ?? "";
    const scopes = challengeScopes(www);
    expect(scopes).toContain("todo");
    expect(scopes).toContain("offline_access");
  });
});

describe("POST /mcp endpoint method", () => {
  it("returns 405 for non-POST methods", async () => {
    for (const method of ["GET", "PUT", "DELETE"] as const) {
      const res = await app.request("/mcp", { method });
      expect(res.status).toBe(405);
    }
  });

  it("rejects legacy session-style requests", async () => {
    const res = await app.request("/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": "old-session-id",
      },
      body: jsonRpcBody("initialize"),
    });
    expect([400, 401, 404]).toContain(res.status);
  });
});

describe("GET /consent page", () => {
  it("redirects unauthenticated users to login", async () => {
    const res = await app.request("/consent?sig=dummy");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("/login");
  });

  it("returns 400 for unsigned requests", async () => {
    const { env } = await import("cloudflare:workers");
    const { TEST_SECRET } = await import("../test/env");
    const { createTestSession } = await import("../test/session");
    const cookie = await createTestSession(
      (env as unknown as { DB: D1Database }).DB,
      TEST_SECRET,
      {
        name: "Consent Edge",
        email: `consent-edge-${crypto.randomUUID()}@example.com`,
      },
    );
    const res = await app.request("/consent", { headers: { cookie } });
    expect(res.status).toBe(400);
  });
});

describe("GET /.well-known/* discovery documents", () => {
  it("discovers the protected resource document", async () => {
    const res = await app.request("/.well-known/oauth-protected-resource");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      resource: string;
      authorization_servers: unknown;
      scopes_supported: string[];
    };
    expect(body.resource).toContain("/mcp");
    expect(body.authorization_servers).toBeDefined();
    expect(body.scopes_supported).toContain("todo");
  });

  it("discovers the authorization server document", async () => {
    const candidates = [
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server/api/auth",
      "/api/auth/.well-known/oauth-authorization-server",
    ];
    let found = false;
    for (const path of candidates) {
      const res = await app.request(path);
      if (res.status === 200) {
        const body = (await res.json()) as {
          issuer: string;
          authorization_endpoint: string;
          token_endpoint: string;
        };
        expect(body.issuer).toBeDefined();
        expect(body.authorization_endpoint).toBeDefined();
        expect(body.token_endpoint).toBeDefined();
        found = true;
        break;
      }
    }
    expect(found).toBe(true);
  });
});
