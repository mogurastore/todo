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

  it("embeds subtasks in todo-get", async () => {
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
  });

  it("rejects updating another users subtask", async () => {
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

    const sub = await mcpTool<{ subtask: { id: number } }>(
      tokenA,
      "subtask-create",
      {
        todoId,
        title: "secret",
      },
    );

    const res = await mcpCall(
      tokenB,
      "tools/call",
      {
        name: "subtask-update",
        arguments: { id: sub.subtask.id, title: "hijack" },
      },
      { "Mcp-Name": "subtask-update" },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result?: { isError?: boolean } };
    expect(body.result?.isError).toBe(true);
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
});
