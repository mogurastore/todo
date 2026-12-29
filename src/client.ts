import "htmx.org";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/client";
import Sortable from "sortablejs";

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

function showReorderError() {
  for (const alert of document.querySelectorAll<HTMLElement>(
    "[data-todo-reorder-error]",
  )) {
    alert.textContent = "並び替えを保存できませんでした";
    alert.hidden = false;
  }
}

async function revertToServerOrder(originalOrder: HTMLElement[]) {
  try {
    const res = await fetch(window.location.href, {
      headers: { Accept: "text/html" },
    });
    if (!res.ok) {
      throw new Error("failed to reload todo list");
    }
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    const serverLists = doc.querySelector("#todo-lists");
    const currentLists = document.querySelector("#todo-lists");
    if (!serverLists || !currentLists) {
      throw new Error("todo list not found");
    }
    currentLists.replaceWith(serverLists);
    initTodoSortables();
  } catch {
    for (const item of originalOrder) {
      item.parentElement?.appendChild(item);
    }
  }
  showReorderError();
}

function initTodoSortables() {
  for (const list of Array.from(
    document.querySelectorAll<HTMLElement>("[data-todo-reorder-scope]"),
  )) {
    if (list.dataset.todoSortableInitialized === "true") {
      continue;
    }
    list.dataset.todoSortableInitialized = "true";
    let originalOrder: HTMLElement[] = [];
    new Sortable(list, {
      handle: "[data-todo-drag-handle]",
      draggable: "[data-todo-id]",
      animation: 150,
      onStart: () => {
        originalOrder = Array.from(
          list.querySelectorAll<HTMLElement>("[data-todo-id]"),
        );
      },
      onEnd: async (event) => {
        if (
          event.oldIndex === undefined ||
          event.newIndex === undefined ||
          event.oldIndex === event.newIndex
        ) {
          return;
        }
        const items = Array.from(
          list.querySelectorAll<HTMLElement>("[data-todo-id]"),
        );
        const dragged = event.item as HTMLElement;
        const todoId = dragged.dataset.todoId;
        const newIndex = items.indexOf(dragged);
        if (!todoId || newIndex === -1) {
          return;
        }
        let anchor: HTMLElement | undefined;
        let direction: "before" | "after";
        if (newIndex < items.length - 1) {
          anchor = items[newIndex + 1];
          direction = "before";
        } else {
          anchor = items[newIndex - 1];
          direction = "after";
        }
        const anchorId = anchor?.dataset.todoId;
        const scopeKind = list.dataset.todoReorderScope;
        const section = list.dataset.todoSection;
        if (!anchorId || !scopeKind || !section) {
          await revertToServerOrder(originalOrder);
          return;
        }
        const params = new URLSearchParams({
          anchorId,
          direction,
          scopeKind,
          section,
        });
        if (scopeKind === "list" && list.dataset.todoListId) {
          params.set("listId", list.dataset.todoListId);
        }
        try {
          const res = await fetch(`/todos/${todoId}/reorder`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: params,
          });
          if (!res.ok) {
            throw new Error("failed to reorder todo");
          }
        } catch {
          await revertToServerOrder(originalOrder);
        }
      },
    });
  }
}

initTodoSortables();
document.addEventListener("htmx:afterSwap", () => {
  initTodoSortables();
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
