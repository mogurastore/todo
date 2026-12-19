import { expect } from "vitest";
import app from "../index";

const RESOURCE = "http://localhost/mcp";

export async function makePkce() {
  const encode = (bytes: Uint8Array) => {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return { verifier, challenge: encode(new Uint8Array(digest)) };
}

export function installCimdFetchStub(config: {
  clientId: string;
  clientName: string;
  redirectUri: string;
}) {
  const doc = {
    client_id: config.clientId,
    client_name: config.clientName,
    redirect_uris: [config.redirectUri],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code"],
    response_types: ["code"],
    scope: "todo offline_access",
  };

  (
    globalThis as unknown as { __TEST_CIMD_FETCH__?: unknown }
  ).__TEST_CIMD_FETCH__ = async (input: RequestInfo | URL) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request).url,
    ).toString();
    if (url === config.clientId) {
      return new Response(JSON.stringify(doc), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new TypeError(`unexpected metadata fetch: ${url}`);
  };
}

export function createMcpTestClient(config: {
  clientId: string;
  clientName: string;
  redirectUri: string;
}) {
  installCimdFetchStub(config);

  async function getAccessToken(cookie: string): Promise<string> {
    const { verifier, challenge } = await makePkce();
    const authRes = await app.request(
      `/api/auth/oauth2/authorize?response_type=code&client_id=${encodeURIComponent(config.clientId)}` +
        `&redirect_uri=${encodeURIComponent(config.redirectUri)}` +
        `&scope=${encodeURIComponent("todo offline_access")}` +
        `&state=${crypto.randomUUID()}` +
        `&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256` +
        `&resource=${encodeURIComponent(RESOURCE)}&prompt=consent`,
      { headers: { cookie } },
    );
    const consentUrl = authRes.headers.get("location");
    if (!consentUrl) {
      throw new Error("location header is null");
    }
    const signedQuery = new URL(consentUrl, "http://localhost").search.slice(1);
    const consentRes = await app.request("/api/auth/oauth2/consent", {
      method: "POST",
      headers: {
        cookie,
        "Content-Type": "application/json",
        origin: "http://localhost",
      },
      body: JSON.stringify({
        accept: true,
        scope: "todo offline_access",
        oauth_query: signedQuery,
      }),
    });
    const code = new URL(
      ((await consentRes.json()) as { url: string }).url,
    ).searchParams.get("code");
    if (!code) {
      throw new Error("code is null");
    }
    const tokenRes = await app.request("/api/auth/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: config.redirectUri,
        client_id: config.clientId,
        code_verifier: verifier,
        resource: RESOURCE,
      }).toString(),
    });
    return ((await tokenRes.json()) as { access_token: string }).access_token;
  }

  function mcpHeaders(token?: string, method?: string) {
    const h: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (token) h.Authorization = `Bearer ${token}`;
    if (method) {
      h["MCP-Protocol-Version"] = "2026-07-28";
      h["Mcp-Method"] = method;
    }
    return h;
  }

  function mcpEnvelope(params: unknown) {
    return {
      ...(typeof params === "object" && params !== null ? params : {}),
      _meta: {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    };
  }

  async function mcpCall(
    token: string | undefined,
    method: string,
    params: unknown,
    extraHeaders: Record<string, string> = {},
  ) {
    return app.request("/mcp", {
      method: "POST",
      headers: { ...mcpHeaders(token, method), ...extraHeaders },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: mcpEnvelope(params),
      }),
    });
  }

  async function mcpTool<T>(
    token: string,
    name: string,
    args: unknown,
  ): Promise<T> {
    const res = await mcpCall(
      token,
      "tools/call",
      { name, arguments: args },
      { "Mcp-Name": name },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result?: {
        content?: Array<{ type: string; text: string }>;
        structuredContent?: T;
        isError?: boolean;
      };
      error?: unknown;
    };
    if (body.error)
      throw new Error(`tools/call failed: ${JSON.stringify(body.error)}`);
    const text = body.result?.content?.[0]?.text ?? "";
    if (body.result?.isError) {
      try {
        return JSON.parse(text) as T;
      } catch {
        return { error: text } as T;
      }
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`tools/call non-JSON: ${text.slice(0, 500)}`);
    }
  }

  return { getAccessToken, mcpCall, mcpTool };
}
