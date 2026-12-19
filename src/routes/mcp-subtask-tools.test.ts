import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { TEST_SECRET } from "../test/env";
import { createMcpTestClient } from "../test/mcp";
import { createTestSession } from "../test/session";

const { getAccessToken, mcpCall, mcpTool } = createMcpTestClient({
  clientId: "https://client.subtask-test/mcp-client.json",
  clientName: "Subtask Test Client",
  redirectUri: "https://client.subtask-test/callback",
});

describe("MCP subtask tools", () => {
  it("lists subtasks with subtask-list", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Subtask List",
      email: `subtask-list-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const created = await mcpTool<{ todo: { id: number } }>(
      token,
      "todo-create",
      {
        title: `parent ${crypto.randomUUID()}`,
      },
    );
    const todoId = created.todo.id;
    await mcpTool(token, "subtask-create", { todoId, title: "sub1" });
    await mcpTool(token, "subtask-create", { todoId, title: "sub2" });
    const listed = await mcpTool<{
      subtasks: Array<{ id: number; title: string; isDone: boolean }>;
    }>(token, "subtask-list", { todoId });
    expect(listed.subtasks.map((s) => s.title).sort()).toEqual([
      "sub1",
      "sub2",
    ]);
  });

  it("creates, renames, toggles, and deletes subtasks", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Subtask CRUD",
      email: `subtask-crud-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const created = await mcpTool<{ todo: { id: number } }>(
      token,
      "todo-create",
      {
        title: `parent ${crypto.randomUUID()}`,
      },
    );
    const todoId = created.todo.id;

    const sub = await mcpTool<{
      subtask: { id: number; title: string; isDone: boolean };
    }>(token, "subtask-create", { todoId, title: "first" });
    expect(sub.subtask.title).toBe("first");
    expect(sub.subtask.isDone).toBe(false);
    const id = sub.subtask.id;

    const renamed = await mcpTool<{ subtask: { title: string } }>(
      token,
      "subtask-update",
      {
        id,
        title: "renamed",
      },
    );
    expect(renamed.subtask.title).toBe("renamed");

    const done = await mcpTool<{ subtask: { isDone: boolean } }>(
      token,
      "subtask-set-done",
      {
        id,
        isDone: true,
      },
    );
    expect(done.subtask.isDone).toBe(true);

    const deleted = await mcpTool<{ deleted: boolean }>(
      token,
      "subtask-delete",
      { id },
    );
    expect(deleted.deleted).toBe(true);

    const listed = await mcpTool<{ subtasks: Array<{ id: number }> }>(
      token,
      "subtask-list",
      { todoId },
    );
    expect(listed.subtasks.map((s) => s.id)).not.toContain(id);
  });

  it("embeds subtasks in todo-get and todo-list", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Subtask Embed",
      email: `subtask-embed-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const created = await mcpTool<{ todo: { id: number } }>(
      token,
      "todo-create",
      {
        title: `parent ${crypto.randomUUID()}`,
      },
    );
    const todoId = created.todo.id;
    await mcpTool(token, "subtask-create", { todoId, title: "embedded" });

    const fetched = await mcpTool<{
      todo: {
        id: number;
        subtasks: Array<{ id: number; title: string; isDone: boolean }>;
      };
    }>(token, "todo-get", { id: todoId });
    expect(fetched.todo.subtasks.map((s) => s.title)).toContain("embedded");
    expect(fetched.todo.subtasks[0]).not.toHaveProperty("position");

    const listed = await mcpTool<{
      todos: Array<{ id: number; subtasks: Array<{ title: string }> }>;
    }>(token, "todo-list", {});
    const row = listed.todos.find((t) => t.id === todoId);
    if (!row) {
      throw new Error("todo row is null");
    }
    expect(row.subtasks.map((s) => s.title)).toContain("embedded");
  });

  it("validates and isolates owners like HTTP", async () => {
    const cookieA = await createTestSession(env.DB, TEST_SECRET, {
      name: "Subtask Owner",
      email: `subtask-owner-${crypto.randomUUID()}@example.com`,
    });
    const cookieB = await createTestSession(env.DB, TEST_SECRET, {
      name: "Subtask Other",
      email: `subtask-other-${crypto.randomUUID()}@example.com`,
    });
    const tokenA = await getAccessToken(cookieA);
    const tokenB = await getAccessToken(cookieB);
    const created = await mcpTool<{ todo: { id: number } }>(
      tokenA,
      "todo-create",
      {
        title: `parent ${crypto.randomUUID()}`,
      },
    );
    const todoId = created.todo.id;

    const empty = await mcpTool<{ error: string }>(tokenA, "subtask-create", {
      todoId,
      title: "",
    });
    expect(empty.error).toContain("タイトルを入力してください");

    const long = await mcpTool<{ error: string }>(tokenA, "subtask-create", {
      todoId,
      title: "a".repeat(201),
    });
    expect(long.error).toContain("200文字以内");

    const sub = await mcpTool<{ subtask: { id: number } }>(
      tokenA,
      "subtask-create",
      {
        todoId,
        title: "secret",
      },
    );

    for (const [name, args] of [
      ["subtask-list", { todoId }],
      ["subtask-create", { todoId, title: "hijack" }],
      ["subtask-update", { id: sub.subtask.id, title: "hijack" }],
      ["subtask-set-done", { id: sub.subtask.id, isDone: true }],
      ["subtask-delete", { id: sub.subtask.id }],
    ] as const) {
      const res = await mcpCall(
        tokenB,
        "tools/call",
        { name, arguments: args },
        { "Mcp-Name": name },
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { result?: { isError?: boolean } };
      expect(body.result?.isError).toBe(true);
    }
  });

  it("lists five subtask operations", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Subtask Tools List",
      email: `subtask-tools-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const res = await mcpCall(token, "tools/list", {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const names = body.result?.tools?.map((t) => t.name) ?? [];
    for (const name of [
      "subtask-list",
      "subtask-create",
      "subtask-update",
      "subtask-set-done",
      "subtask-delete",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("duplicates subtasks as undone when completing a recurring todo", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Subtask Recurrence",
      email: `subtask-rec-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const created = await mcpTool<{ todo: { id: number } }>(
      token,
      "todo-create",
      {
        title: `repeat ${crypto.randomUUID()}`,
        dueDate: "2026-12-14",
        recurrenceInterval: 1,
        recurrenceUnit: "day",
      },
    );
    const todoId = created.todo.id;
    const sub = await mcpTool<{ subtask: { id: number } }>(
      token,
      "subtask-create",
      {
        todoId,
        title: "item",
      },
    );
    await mcpTool(token, "subtask-set-done", {
      id: sub.subtask.id,
      isDone: true,
    });
    await mcpTool(token, "todo-set-done", { id: todoId, isDone: true });

    const listed = await mcpTool<{
      todos: Array<{
        id: number;
        subtasks: Array<{ title: string; isDone: boolean }>;
      }>;
    }>(token, "todo-list", {});
    const spawned = listed.todos.find((t) => t.id !== todoId);
    if (!spawned) {
      throw new Error("todo row is null");
    }
    expect(spawned.subtasks.map((s) => s.title)).toContain("item");
    expect(spawned.subtasks.every((s) => s.isDone === false)).toBe(true);
  });
});
