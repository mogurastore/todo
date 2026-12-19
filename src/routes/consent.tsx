import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { Hono } from "hono";
import { type AuthBindings, getAuth, resolveSecret } from "../lib/auth";
import { getSession } from "../middleware/session";
import { ConsentPage } from "../views/auth";
import { SiteHeader } from "../views/layout";

function extractSignedQuery(url: string): string | null {
  const params = new URL(url).searchParams;
  const signedKeys = new Set([
    "sig",
    "ba_param",
    "exp",
    ...params.getAll("ba_param"),
  ]);
  const filtered = new URLSearchParams();
  for (const [key, value] of params) {
    if (signedKeys.has(key)) filtered.append(key, value);
  }
  if (!filtered.get("sig")) return null;
  return filtered.toString();
}

const app = new Hono();

app.get("/consent", async (c) => {
  const session = await getSession(c);
  if (!session?.user) {
    const current = new URL(c.req.url);
    return c.redirect(`/login?${current.searchParams.toString()}`);
  }
  const signedQuery = extractSignedQuery(c.req.url);
  if (!signedQuery) {
    c.status(400);
    return c.render(
      <>
        <SiteHeader showLogout />
        <main class="container">
          <p>承認情報が見つかりません。連携元からやり直してください。</p>
        </main>
      </>,
    );
  }
  const auth = getAuth(c.env as Partial<AuthBindings>);
  try {
    const ctx = await auth.$context;
    const secret =
      (ctx as unknown as { secret?: string }).secret ??
      resolveSecret((c.env as Partial<AuthBindings>).BETTER_AUTH_SECRET);
    const valid = await verifyOAuthQueryParams(signedQuery, secret);
    if (!valid) throw new Error("invalid_signature");
  } catch {
    c.status(400);
    return c.render(
      <>
        <SiteHeader showLogout />
        <main class="container">
          <p>承認情報が無効です。連携元からやり直してください。</p>
        </main>
      </>,
    );
  }
  const params = new URLSearchParams(signedQuery);
  const clientId = params.get("client_id") ?? "";
  const scopeRaw = params.get("scope") ?? "";
  const scopes = scopeRaw.split(" ").filter(Boolean);
  const resource = params.get("resource");
  const redirectUri = params.get("redirect_uri") ?? "";
  let clientName = clientId;
  let clientIdHost = "";
  try {
    clientIdHost = new URL(clientId).host;
  } catch {
    clientIdHost = clientId;
  }
  let redirectHost = redirectUri;
  try {
    const parsed = new URL(redirectUri);
    redirectHost = parsed.host || redirectUri;
  } catch {
    redirectHost = redirectUri;
  }
  try {
    const pub = (await (
      auth.api as unknown as {
        getOAuthClientPublic: (
          args: unknown,
        ) => Promise<{ name?: string | null; client_name?: string | null }>;
      }
    ).getOAuthClientPublic({
      query: { client_id: clientId },
      headers: c.req.raw.headers,
    })) as { name?: string | null; client_name?: string | null };
    const resolved = pub?.name ?? pub?.client_name;
    if (resolved) clientName = resolved;
  } catch {
    clientName = clientId;
  }
  return c.render(
    <ConsentPage
      clientName={clientName}
      clientIdHost={clientIdHost}
      redirectHost={redirectHost}
      scopes={scopes}
      resource={resource}
    />,
  );
});

export default app;
