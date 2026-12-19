import { Script } from "vite-ssr-components/hono";
import { SOCIAL_PROVIDERS } from "../lib/auth";
import { SiteHeader } from "./layout";

const PROVIDER_LABELS: Record<(typeof SOCIAL_PROVIDERS)[number], string> = {
  discord: "Discord",
};

export function LoginPage() {
  return (
    <>
      <SiteHeader />
      <main class="container">
        {SOCIAL_PROVIDERS.map((provider) => (
          <p>
            <button type="button" data-sign-in={provider}>
              {PROVIDER_LABELS[provider]}でログイン
            </button>
          </p>
        ))}
        <Script src="/src/client.ts" />
      </main>
    </>
  );
}

export function ConsentPage({
  clientName,
  clientIdHost,
  redirectHost,
  scopes,
  resource,
}: {
  clientName: string;
  clientIdHost: string;
  redirectHost: string;
  scopes: string[];
  resource: string | null;
}) {
  const scopeValue = scopes.join(" ");
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <h2>連携の承認</h2>
        <p>
          {clientName}（{clientIdHost}
          ）があなたのTodoへのアクセスを求めています。
        </p>
        <p>
          許可すると、Todoの読み書きと今日の予定の操作ができます。あなたのListのTodoのみが対象です。
        </p>
        <ul>
          <li>クライアント: {clientName}</li>
          <li>クライアントの身元: {clientIdHost}</li>
          <li>スコープ: {scopes.join(", ")}</li>
          {resource ? <li>利用先: {resource}</li> : null}
          <li>戻り先: {redirectHost}</li>
        </ul>
        <p>
          連携後はいつでも取り消せます。取り消すとこのクライアントからのアクセスはできなくなります。
        </p>
        <p role="alert" data-consent-error></p>
        <input type="hidden" data-consent-scope value={scopeValue} />
        <div class="grid">
          <button type="button" data-consent="allow">
            承認する
          </button>
          <button type="button" class="secondary outline" data-consent="deny">
            拒否する
          </button>
        </div>
        <Script src="/src/client.ts" />
      </main>
    </>
  );
}
