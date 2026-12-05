import { createAuthClient } from "better-auth/client";

const authClient = createAuthClient();

for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-sign-in]",
)) {
  button.addEventListener("click", async () => {
    const provider = button.getAttribute("data-sign-in");
    if (provider !== "github" && provider !== "discord") return;
    await authClient.signIn.social({ provider, callbackURL: "/" });
  });
}

document
  .querySelector("[data-sign-out]")
  ?.addEventListener("click", async () => {
    await authClient.signOut();
    window.location.href = "/";
  });
