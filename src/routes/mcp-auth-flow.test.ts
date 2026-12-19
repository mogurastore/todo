import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import { TEST_SECRET } from "../test/env";
import { installCimdFetchStub, makePkce } from "../test/mcp";
import { createTestSession } from "../test/session";

const CLIENT_ID = "https://client.test/mcp-client.json";
const REDIRECT_URI = "https://client.test/callback";
const RESOURCE = "http://localhost/mcp";

installCimdFetchStub({
  clientId: CLIENT_ID,
  clientName: "Test MCP Client",
  redirectUri: REDIRECT_URI,
});

async function authorize(cookie: string, scope: string) {
  const { verifier, challenge } = await makePkce();
  const state = crypto.randomUUID();
  const authUrl =
    `/api/auth/oauth2/authorize?response_type=code&client_id=${encodeURIComponent(CLIENT_ID)}` +
    `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
    `&scope=${encodeURIComponent(scope)}` +
    `&state=${encodeURIComponent(state)}` +
    `&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256` +
    `&resource=${encodeURIComponent(RESOURCE)}&prompt=consent`;
  const authRes = await app.request(authUrl, { headers: { cookie } });
  return { authRes, verifier, state };
}

async function exchangeCode(code: string, verifier: string) {
  const tokenRes = await app.request("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      client_id: CLIENT_ID,
      code_verifier: verifier,
      resource: RESOURCE,
    }).toString(),
  });
  return tokenRes;
}

describe("MCP authorization flow", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "MCP Flow User",
      email: `mcp-flow-${crypto.randomUUID()}@example.com`,
    });
  });

  it("completes consent and key issuance when logged in with Discord", async () => {
    const { authRes, verifier } = await authorize(
      cookie,
      "todo offline_access",
    );
    expect([302, 303]).toContain(authRes.status);
    const consentUrl = authRes.headers.get("location");
    if (!consentUrl) {
      throw new Error("location header is null");
    }
    expect(consentUrl).toContain("/consent");

    const consentPage = await app.request(consentUrl, { headers: { cookie } });
    expect(consentPage.status).toBe(200);
    const html = await consentPage.text();
    expect(html).toContain("Test MCP Client");
    expect(html).toContain("todo");
    expect(html).toContain(RESOURCE);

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
    expect(consentRes.status).toBe(200);
    const consentBody = (await consentRes.json()) as {
      redirect: boolean;
      url: string;
    };
    const code = new URL(consentBody.url).searchParams.get("code");
    if (!code) {
      throw new Error("code is null");
    }
    expect(code).toBeTruthy();

    const tokenRes = await exchangeCode(code, verifier);
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
      scope: string;
    };
    expect(tokens.scope).toContain("todo");

    const mcpRes = await app.request("/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {},
      }),
    });
    expect(mcpRes.status).not.toBe(401);
    expect(mcpRes.status).not.toBe(403);
  });

  it("returns to the client when consent is denied", async () => {
    const { authRes } = await authorize(cookie, "todo offline_access");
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
      body: JSON.stringify({ accept: false, oauth_query: signedQuery }),
    });
    expect(consentRes.status).toBe(200);
    const body = (await consentRes.json()) as {
      redirect: boolean;
      url: string;
    };
    expect(body.redirect).toBe(true);
    expect(body.url).toContain("access_denied");
  });

  it("asks for consent again after consent is revoked", async () => {
    const listRes = await app.request("/api/auth/oauth2/get-consents", {
      headers: { cookie },
    });
    expect(listRes.status).toBe(200);
    const consents = (await listRes.json()) as Array<{ id: string }>;
    expect(consents.length).toBeGreaterThan(0);
    const id = consents[0].id;
    const delRes = await app.request("/api/auth/oauth2/delete-consent", {
      method: "POST",
      headers: {
        cookie,
        "Content-Type": "application/json",
        origin: "http://localhost",
      },
      body: JSON.stringify({ id }),
    });
    expect(delRes.status).toBe(200);

    const { authRes } = await authorize(cookie, "todo offline_access");
    expect([302, 303]).toContain(authRes.status);
    expect(authRes.headers.get("location")).toContain("/consent");
  });

  it("returns 403 with re-authorization prompt when scopes are insufficient", async () => {
    const { authRes, verifier } = await authorize(cookie, "offline_access");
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
      body: JSON.stringify({ accept: true, oauth_query: signedQuery }),
    });
    expect(consentRes.status).toBe(200);
    const code = new URL(
      ((await consentRes.json()) as { url: string }).url,
    ).searchParams.get("code");
    if (!code) {
      throw new Error("code is null");
    }
    const tokenRes = await exchangeCode(code, verifier);
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as { access_token: string };
    const mcpRes = await app.request("/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
        params: {},
      }),
    });
    expect(mcpRes.status).toBe(403);
    expect(mcpRes.headers.get("www-authenticate")).toContain(
      "insufficient_scope",
    );
  });

  it("rejects legacy session-style requests", async () => {
    const { authRes } = await authorize(cookie, "todo offline_access");
    const consentUrl = authRes.headers.get("location");
    if (!consentUrl) {
      throw new Error("location header is null");
    }
    const signedQuery = new URL(consentUrl, "http://localhost").search.slice(1);
    await app.request("/api/auth/oauth2/consent", {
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
    const second = await authorize(cookie, "todo offline_access");
    const secondConsentUrl = second.authRes.headers.get("location");
    if (!secondConsentUrl) {
      throw new Error("location header is null");
    }
    if (secondConsentUrl.includes("/consent")) {
      const sq2 = new URL(secondConsentUrl, "http://localhost").search.slice(1);
      const cr = await app.request("/api/auth/oauth2/consent", {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/json",
          origin: "http://localhost",
        },
        body: JSON.stringify({
          accept: true,
          scope: "todo offline_access",
          oauth_query: sq2,
        }),
      });
      const code = new URL(
        ((await cr.json()) as { url: string }).url,
      ).searchParams.get("code");
      if (!code) {
        throw new Error("code is null");
      }
      const tokenRes = await exchangeCode(code, second.verifier);
      const tokens = (await tokenRes.json()) as { access_token: string };
      const legacyRes = await app.request("/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${tokens.access_token}`,
          "mcp-session-id": "old-session-id",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "initialize",
          params: {},
        }),
      });
      expect([400, 404]).toContain(legacyRes.status);
    } else {
      const code = new URL(secondConsentUrl).searchParams.get("code");
      if (!code) {
        throw new Error("code is null");
      }
      const tokenRes = await exchangeCode(code, second.verifier);
      const tokens = (await tokenRes.json()) as { access_token: string };
      const legacyRes = await app.request("/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${tokens.access_token}`,
          "mcp-session-id": "old-session-id",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "initialize",
          params: {},
        }),
      });
      expect([400, 404]).toContain(legacyRes.status);
    }
  });
});
