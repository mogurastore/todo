import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { TEST_SECRET } from "../test/env";
import { createMcpTestClient } from "../test/mcp";
import { createTestSession } from "../test/session";

const { getAccessToken, mcpCall, mcpTool } = createMcpTestClient({
  clientId: "https://client.tools-test/mcp-client.json",
  clientName: "Tools Test Client",
  redirectUri: "https://client.tools-test/callback",
});

describe("MCP todo tools", () => {
  it("returns 401 for unauthenticated tool calls", async () => {
    const res = await mcpCall(undefined, "tools/call", {
      name: "todo-list",
      arguments: {},
    });
    expect(res.status).toBe(401);
  });

  it("lists six todo operations", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Tools List",
      email: `tools-list-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const res = await mcpCall(token, "tools/list", {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const names = body.result?.tools?.map((t) => t.name) ?? [];
    for (const name of [
      "todo-list",
      "todo-get",
      "todo-create",
      "todo-update",
      "todo-set-done",
      "todo-delete",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("creates, gets, updates, toggles, and deletes with an authorized key", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Tools CRUD",
      email: `tools-crud-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);

    const created = await mcpTool<{
      todo: { id: number; title: string; memo: string | null; isDone: boolean };
    }>(token, "todo-create", { title: "mcp crud" });
    expect(created.todo.title).toBe("mcp crud");
    const id = created.todo.id;

    const listed = await mcpTool<{ todos: Array<{ id: number }> }>(
      token,
      "todo-list",
      {},
    );
    expect(listed.todos.map((t) => t.id)).toContain(id);

    const fetched = await mcpTool<{ todo: { id: number; title: string } }>(
      token,
      "todo-get",
      { id },
    );
    expect(fetched.todo.title).toBe("mcp crud");

    const updated = await mcpTool<{
      todo: { title: string; memo: string | null; dueDate: string | null };
    }>(token, "todo-update", {
      id,
      title: "mcp crud edited",
      memo: "note",
      dueDate: "2026-12-10",
    });
    expect(updated.todo.title).toBe("mcp crud edited");
    expect(updated.todo.memo).toBe("note");
    expect(updated.todo.dueDate).toBe("2026-12-10");

    const done = await mcpTool<{ todo: { isDone: boolean } }>(
      token,
      "todo-set-done",
      { id, isDone: true },
    );
    expect(done.todo.isDone).toBe(true);

    const undone = await mcpTool<{ todo: { isDone: boolean } }>(
      token,
      "todo-set-done",
      { id, isDone: false },
    );
    expect(undone.todo.isDone).toBe(false);

    const deleted = await mcpTool<{ deleted: boolean }>(token, "todo-delete", {
      id,
    });
    expect(deleted.deleted).toBe(true);

    const after = await mcpTool<{ todos: Array<{ id: number }> }>(
      token,
      "todo-list",
      {},
    );
    expect(after.todos.map((t) => t.id)).not.toContain(id);
  });

  it("formats invalid input as an MCP error result", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Tools Validation",
      email: `tools-validation-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);

    const res = await mcpCall(
      token,
      "tools/call",
      { name: "todo-create", arguments: { title: "" } },
      { "Mcp-Name": "todo-create" },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text: string }>;
        structuredContent?: { error?: string };
      };
    };
    expect(body.result?.isError).toBe(true);
    expect(body.result?.structuredContent?.error).toContain(
      "タイトルを入力してください",
    );
    expect(body.result?.content?.[0]?.text).toContain(
      "タイトルを入力してください",
    );
  });

  it("returns an error when accessing another users todo", async () => {
    const cookieA = await createTestSession(env.DB, TEST_SECRET, {
      name: "Tools Owner",
      email: `tools-owner-${crypto.randomUUID()}@example.com`,
    });
    const cookieB = await createTestSession(env.DB, TEST_SECRET, {
      name: "Tools Other",
      email: `tools-other-${crypto.randomUUID()}@example.com`,
    });
    const tokenA = await getAccessToken(cookieA);
    const tokenB = await getAccessToken(cookieB);

    const created = await mcpTool<{ todo: { id: number } }>(
      tokenA,
      "todo-create",
      { title: "owner todo" },
    );

    const res = await mcpCall(
      tokenB,
      "tools/call",
      { name: "todo-get", arguments: { id: created.todo.id } },
      { "Mcp-Name": "todo-get" },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result?: { isError?: boolean } };
    expect(body.result?.isError).toBe(true);
  });

  it("clears memo and focus date on partial update", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Tools Coercion",
      email: `tools-coercion-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);

    const created = await mcpTool<{
      todo: { id: number; memo: string | null; focusDate: string | null };
    }>(token, "todo-create", {
      title: "clear me",
      memo: "note",
      isToday: true,
    });
    expect(created.todo.memo).toBe("note");
    expect(created.todo.focusDate).not.toBeNull();

    const cleared = await mcpTool<{
      todo: {
        title: string;
        memo: string | null;
        focusDate: string | null;
      };
    }>(token, "todo-update", {
      id: created.todo.id,
      memo: null,
      isToday: false,
    });
    expect(cleared.todo.title).toBe("clear me");
    expect(cleared.todo.memo).toBeNull();
    expect(cleared.todo.focusDate).toBeNull();
  });

  it("filters todo-list by status", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Tools Status",
      email: `tools-status-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const active = await mcpTool<{ todo: { id: number } }>(
      token,
      "todo-create",
      { title: "status active" },
    );
    const done = await mcpTool<{ todo: { id: number } }>(token, "todo-create", {
      title: "status done",
    });
    await mcpTool(token, "todo-set-done", { id: done.todo.id, isDone: true });

    const activeList = await mcpTool<{ todos: Array<{ id: number }> }>(
      token,
      "todo-list",
      { status: "active" },
    );
    expect(activeList.todos.map((t) => t.id)).toContain(active.todo.id);
    expect(activeList.todos.map((t) => t.id)).not.toContain(done.todo.id);

    const completedList = await mcpTool<{ todos: Array<{ id: number }> }>(
      token,
      "todo-list",
      { status: "completed" },
    );
    expect(completedList.todos.map((t) => t.id)).toContain(done.todo.id);
    expect(completedList.todos.map((t) => t.id)).not.toContain(active.todo.id);
  });

  it("keeps the focus date when isToday is omitted on update", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Tools Focus Keep",
      email: `tools-focus-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const created = await mcpTool<{
      todo: { id: number; focusDate: string | null };
    }>(token, "todo-create", { title: "keep focus", isToday: true });
    expect(created.todo.focusDate).not.toBeNull();

    const updated = await mcpTool<{
      todo: { title: string; focusDate: string | null };
    }>(token, "todo-update", {
      id: created.todo.id,
      title: "keep focus renamed",
    });
    expect(updated.todo.title).toBe("keep focus renamed");
    expect(updated.todo.focusDate).toBe(created.todo.focusDate);
  });
});
