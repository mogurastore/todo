import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { TEST_SECRET } from "../test/env";
import { createMcpTestClient } from "../test/mcp";
import { createTestSession } from "../test/session";

const { getAccessToken, mcpCall, mcpTool } = createMcpTestClient({
  clientId: "https://client.plan-test/mcp-client.json",
  clientName: "Plan Test Client",
  redirectUri: "https://client.plan-test/callback",
});

describe("MCP today and plan candidates", () => {
  it("lists plan tools", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Plan List",
      email: `plan-list-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const res = await mcpCall(token, "tools/list", {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const names = body.result?.tools?.map((t) => t.name) ?? [];
    for (const name of ["plan-candidates", "plan-add"]) {
      expect(names).toContain(name);
    }
  });

  it("lists only today todos", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Plan Today",
      email: `plan-today-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const { todayDateString } = await import("../lib/todos");
    const today = todayDateString(new Date());

    const withToday = await mcpTool<{ todo: { id: number } }>(
      token,
      "todo-create",
      {
        title: "today target",
        isToday: true,
      },
    );
    await mcpTool(token, "todo-create", { title: "not today" });

    const listed = await mcpTool<{
      todos: Array<{ id: number; focusDate: string | null }>;
    }>(token, "todo-list", { todayOnly: true });
    expect(listed.todos.map((t) => t.id)).toContain(withToday.todo.id);
    expect(listed.todos.length).toBeGreaterThanOrEqual(1);
    for (const t of listed.todos) {
      expect(t.focusDate).toBe(today);
    }
  });

  it("returns plan candidates through MCP tools", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Plan Candidates",
      email: `plan-cand-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);

    const created = await mcpTool<{ todo: { id: number } }>(
      token,
      "todo-create",
      {
        title: `candidate ${crypto.randomUUID()}`,
        dueDate: "2026-12-20",
      },
    );

    const listed = await mcpTool<{
      carryover: Array<{ id: number }>;
      byDueDate: Array<{ id: number }>;
      recent: Array<{ id: number }>;
    }>(token, "plan-candidates", {});
    const allIds = [
      ...listed.carryover.map((t) => t.id),
      ...listed.byDueDate.map((t) => t.id),
      ...listed.recent.map((t) => t.id),
    ];
    expect(allIds).toContain(created.todo.id);
  });

  it("adds a candidate to today", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Plan Add",
      email: `plan-add-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const { todayDateString } = await import("../lib/todos");
    const today = todayDateString(new Date());

    const created = await mcpTool<{ todo: { id: number } }>(
      token,
      "todo-create",
      {
        title: `candidate ${crypto.randomUUID()}`,
      },
    );
    const added = await mcpTool<{
      todo: { id: number; focusDate: string | null };
    }>(token, "plan-add", {
      id: created.todo.id,
    });
    expect(added.todo.focusDate).toBe(today);

    const todayList = await mcpTool<{ todos: Array<{ id: number }> }>(
      token,
      "todo-list",
      {
        todayOnly: true,
      },
    );
    expect(todayList.todos.map((t) => t.id)).toContain(created.todo.id);
  });

  it("rejects adding a completed candidate to today", async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: "Plan Done",
      email: `plan-done-${crypto.randomUUID()}@example.com`,
    });
    const token = await getAccessToken(cookie);
    const created = await mcpTool<{ todo: { id: number } }>(
      token,
      "todo-create",
      {
        title: "done candidate",
      },
    );
    await mcpTool(token, "todo-set-done", {
      id: created.todo.id,
      isDone: true,
    });
    const res = await mcpCall(
      token,
      "tools/call",
      { name: "plan-add", arguments: { id: created.todo.id } },
      { "Mcp-Name": "plan-add" },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result?: { isError?: boolean } };
    expect(body.result?.isError).toBe(true);
  });

  it("rejects adding another users candidate to today", async () => {
    const cookieA = await createTestSession(env.DB, TEST_SECRET, {
      name: "Plan Owner",
      email: `plan-owner-${crypto.randomUUID()}@example.com`,
    });
    const cookieB = await createTestSession(env.DB, TEST_SECRET, {
      name: "Plan Other",
      email: `plan-other-${crypto.randomUUID()}@example.com`,
    });
    const tokenA = await getAccessToken(cookieA);
    const tokenB = await getAccessToken(cookieB);

    const created = await mcpTool<{ todo: { id: number } }>(
      tokenA,
      "todo-create",
      {
        title: "owner candidate",
      },
    );
    const res = await mcpCall(
      tokenB,
      "tools/call",
      { name: "plan-add", arguments: { id: created.todo.id } },
      { "Mcp-Name": "plan-add" },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result?: { isError?: boolean } };
    expect(body.result?.isError).toBe(true);
  });
});
