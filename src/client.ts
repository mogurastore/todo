import "htmx.org";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/client";

const authClient = createAuthClient({
  plugins: [oauthProviderClient()],
});

for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-sign-in]",
)) {
  button.addEventListener("click", async () => {
    const provider = button.getAttribute("data-sign-in");
    if (provider !== "discord") return;
    await authClient.signIn.social({ provider, callbackURL: "/" });
  });
}

document
  .querySelector("[data-sign-out]")
  ?.addEventListener("click", async () => {
    await authClient.signOut();
    window.location.href = "/";
  });

for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-consent]",
)) {
  button.addEventListener("click", async () => {
    const decision = button.getAttribute("data-consent");
    const scopeEl = document.querySelector<HTMLInputElement>(
      "[data-consent-scope]",
    );
    const scope = scopeEl?.value;
    const { data, error } = await authClient.oauth2.consent({
      accept: decision === "allow",
      ...(scope ? { scope } : {}),
    });
    if (error) {
      const alert = document.querySelector("[data-consent-error]");
      if (alert)
        alert.textContent = error.message ?? "同意の処理に失敗しました";
      return;
    }
    if (data?.url) window.location.href = data.url;
  });
}
