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

for (const unit of Array.from(
  document.querySelectorAll("[data-recurrence-unit]"),
)) {
  const select = unit as unknown as HTMLSelectElement;
  const form = select.closest("form");
  const weekdays = form?.querySelector<HTMLElement>(
    "[data-recurrence-weekdays]",
  );
  const sync = () => {
    if (weekdays) {
      weekdays.hidden = select.value !== "week";
    }
  };
  select.addEventListener("change", sync);
  sync();
}

for (const addButton of Array.from(
  document.querySelectorAll<HTMLButtonElement>("[data-add-subtask-row]"),
)) {
  const form = addButton.closest("form");
  const list = form?.querySelector("[data-subtask-list]");
  const template = form?.querySelector<HTMLTemplateElement>(
    "[data-subtask-template]",
  );
  if (!list || !template) continue;
  addButton.addEventListener("click", () => {
    const row = template.content.cloneNode(true);
    list.appendChild(row);
  });
}

document.addEventListener("htmx:beforeSwap", (event) => {
  const detail = (
    event as CustomEvent<{
      xhr?: { status: number };
      shouldSwap?: boolean;
      isError?: boolean;
      target?: Element;
    }>
  ).detail;
  if (detail.target?.id !== "subtask-section") return;
  if (detail.xhr?.status === 400) {
    detail.shouldSwap = true;
    detail.isError = false;
  }
});

document.addEventListener("htmx:afterSwap", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.id !== "subtask-section") return;
  target.querySelector<HTMLInputElement>('input[name="title"]')?.focus();
});

for (const form of Array.from(document.querySelectorAll("form"))) {
  form.addEventListener("click", (event) => {
    const removeButton = (event.target as HTMLElement).closest(
      "[data-remove-subtask-row]",
    );
    if (!removeButton || !form.contains(removeButton)) return;
    removeButton.closest("[data-new-subtask-row]")?.remove();
  });
}
