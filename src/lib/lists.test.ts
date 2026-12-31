import { env } from "cloudflare:workers";
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import { createListWithUser, createUserSession } from "../test/session";
import {
  archiveListForUser,
  createListForUser,
  DEFAULT_LIST_NAME,
  deleteListForUser,
  ensureDefaultList,
  getListForUser,
  listAllListsForUser,
  listArchivedListsForUser,
  listListsForUser,
  renameListForUser,
  unarchiveListForUser,
} from "./lists";

async function createUser() {
  const orm = drizzle(env.DB, { schema });
  const now = new Date();
  const [inserted] = await orm
    .insert(schema.user)
    .values({
      name: "List User",
      email: `list-${crypto.randomUUID()}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: schema.user.id });
  return inserted.id;
}

describe("ensureDefaultList", () => {
  it("creates a default list with isDefault true", async () => {
    const userId = await createUser();
    const list = await ensureDefaultList(env.DB, userId);
    expect(list.userId).toBe(userId);
    expect(list.name).toBe(DEFAULT_LIST_NAME);
    expect(list.isDefault).toBe(true);
  });

  it("assigns the first position key to the default list", async () => {
    const userId = await createUser();
    const list = await ensureDefaultList(env.DB, userId);
    expect(list.position).toBe("a0");
  });

  it("keeps the position on repeated calls", async () => {
    const userId = await createUser();
    const first = await ensureDefaultList(env.DB, userId);
    const second = await ensureDefaultList(env.DB, userId);
    expect(second.position).toBe(first.position);
  });

  it("is idempotent for the same user", async () => {
    const userId = await createUser();
    const first = await ensureDefaultList(env.DB, userId);
    const second = await ensureDefaultList(env.DB, userId);
    expect(second.id).toBe(first.id);
    const orm = drizzle(env.DB, { schema });
    const rows = await orm
      .select({ value: count() })
      .from(schema.list)
      .where(eq(schema.list.userId, userId));
    expect(rows[0].value).toBe(1);
  });

  it("rejects a second default list at the database level", async () => {
    const userId = await createUser();
    await ensureDefaultList(env.DB, userId);
    const orm = drizzle(env.DB, { schema });
    await expect(
      orm
        .insert(schema.list)
        .values({ userId, name: "dup", isDefault: true, position: "a1" }),
    ).rejects.toThrow();
  });
});

describe("renameListForUser", () => {
  it("renames a non-default list", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Rename Lib");
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "before",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const renamed = await renameListForUser(
      env.DB,
      second.id,
      user.id,
      "after",
    );
    expect(renamed?.name).toBe("after");
  });

  it("refuses to rename the default list", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Rename Lib Default");
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const renamed = await renameListForUser(env.DB, def.id, user.id, "changed");
    expect(renamed).toBeNull();
    const [kept] = await orm
      .select()
      .from(schema.list)
      .where(eq(schema.list.id, def.id))
      .limit(1);
    expect(kept.name).toBe(def.name);
  });

  it("returns null for unknown and other users list", async () => {
    const alice = await createUserSession("Rename Lib Alice");
    const bob = await createUserSession("Rename Lib Bob");
    const orm = drizzle(env.DB, { schema });
    await ensureDefaultList(env.DB, alice.userId);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: alice.userId,
        name: "alice list",
        isDefault: false,
        position: "a1",
      })
      .returning();
    expect(
      await renameListForUser(env.DB, 999999999, alice.userId, "x"),
    ).toBeNull();
    expect(
      await renameListForUser(env.DB, second.id, bob.userId, "x"),
    ).toBeNull();
  });
});

describe("archiveListForUser", () => {
  it("archives a non-default list keeping position and todos with subtasks", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Archive Lib");
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "to-archive",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const [todo] = await orm
      .insert(schema.todo)
      .values({ listId: second.id, title: "kept todo", position: "a0" })
      .returning();
    await orm
      .insert(schema.subtask)
      .values({ todoId: todo.id, title: "kept sub", position: "a0" });

    const archived = await archiveListForUser(env.DB, second.id, user.id);
    expect(archived?.isArchived).toBe(true);
    expect(archived?.position).toBe("a1");

    const [keptTodo] = await orm
      .select()
      .from(schema.todo)
      .where(eq(schema.todo.id, todo.id))
      .limit(1);
    expect(keptTodo.title).toBe("kept todo");
    const keptSubs = await orm
      .select()
      .from(schema.subtask)
      .where(eq(schema.subtask.todoId, todo.id));
    expect(keptSubs).toHaveLength(1);
  });

  it("hides archived from normal lists and shows in archived lists", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Archive Lib Filter");
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "filter-me",
        isDefault: false,
        position: "a1",
      })
      .returning();
    await archiveListForUser(env.DB, second.id, user.id);

    const normal = await listListsForUser(env.DB, user.id);
    expect(normal.map((l) => l.id)).not.toContain(second.id);
    const archivedLists = await listArchivedListsForUser(env.DB, user.id);
    expect(archivedLists.map((l) => l.id)).toContain(second.id);
  });

  it("returns null for an already archived list", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Archive Lib Twice");
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "archive-twice",
        isDefault: false,
        position: "a1",
      })
      .returning();
    expect(
      (await archiveListForUser(env.DB, second.id, user.id))?.isArchived,
    ).toBe(true);
    expect(await archiveListForUser(env.DB, second.id, user.id)).toBeNull();
  });

  it("refuses default list and unknown or other users list", async () => {
    const alice = await createUserSession("Archive Lib Alice");
    const bob = await createUserSession("Archive Lib Bob");
    const orm = drizzle(env.DB, { schema });
    const aliceDef = await ensureDefaultList(env.DB, alice.userId);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: alice.userId,
        name: "alice archive",
        isDefault: false,
        position: "a1",
      })
      .returning();
    expect(
      await archiveListForUser(env.DB, aliceDef.id, alice.userId),
    ).toBeNull();
    expect(
      await archiveListForUser(env.DB, 999999999, alice.userId),
    ).toBeNull();
    expect(await archiveListForUser(env.DB, second.id, bob.userId)).toBeNull();
  });
});

describe("listAllListsForUser", () => {
  it("lists all lists including archived in position order", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Archive Lib All");
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "all-second",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const [third] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "all-third",
        isDefault: false,
        position: "a2",
      })
      .returning();
    await archiveListForUser(env.DB, second.id, user.id);

    const all = await listAllListsForUser(env.DB, user.id);
    expect(all.map((l) => l.id)).toEqual([def.id, second.id, third.id]);
  });
});

describe("deleteListForUser", () => {
  it("deletes a non-default list", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Delete Lib");
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "to-delete",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const deleted = await deleteListForUser(env.DB, second.id, user.id);
    expect(deleted).toBe(true);
    const rows = await orm
      .select()
      .from(schema.list)
      .where(eq(schema.list.id, second.id))
      .limit(1);
    expect(rows).toHaveLength(0);
  });

  it("refuses to delete the default list", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Delete Lib Default");
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    expect(await deleteListForUser(env.DB, def.id, user.id)).toBe(false);
    const [kept] = await orm
      .select()
      .from(schema.list)
      .where(eq(schema.list.id, def.id))
      .limit(1);
    expect(kept.name).toBe(def.name);
  });

  it("returns false for unknown and other users list", async () => {
    const alice = await createUserSession("Delete Lib Alice");
    const bob = await createUserSession("Delete Lib Bob");
    const orm = drizzle(env.DB, { schema });
    await ensureDefaultList(env.DB, alice.userId);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: alice.userId,
        name: "alice list",
        isDefault: false,
        position: "a1",
      })
      .returning();
    expect(await deleteListForUser(env.DB, 999999999, alice.userId)).toBe(
      false,
    );
    expect(await deleteListForUser(env.DB, second.id, bob.userId)).toBe(false);
  });

  it("deletes todos and subtasks in the list together", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Delete Lib Cascade");
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "cascade",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const [todo] = await orm
      .insert(schema.todo)
      .values({
        listId: second.id,
        title: "todo in deleted list",
        position: "a0",
      })
      .returning();
    await orm
      .insert(schema.subtask)
      .values({ todoId: todo.id, title: "sub", position: "a0" });
    expect(await deleteListForUser(env.DB, second.id, user.id)).toBe(true);
    expect(
      await orm.select().from(schema.todo).where(eq(schema.todo.id, todo.id)),
    ).toHaveLength(0);
    expect(
      await orm
        .select()
        .from(schema.subtask)
        .where(eq(schema.subtask.todoId, todo.id)),
    ).toHaveLength(0);
  });

  it("deletes an archived list with its todos and subtasks", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Delete Lib Archived");
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "archived-cascade",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const [todo] = await orm
      .insert(schema.todo)
      .values({
        listId: second.id,
        title: "todo in archived deleted list",
        position: "a0",
      })
      .returning();
    await orm
      .insert(schema.subtask)
      .values({ todoId: todo.id, title: "sub", position: "a0" });
    await archiveListForUser(env.DB, second.id, user.id);

    expect(await deleteListForUser(env.DB, second.id, user.id)).toBe(true);
    expect(
      await orm.select().from(schema.todo).where(eq(schema.todo.id, todo.id)),
    ).toHaveLength(0);
    expect(
      await orm
        .select()
        .from(schema.subtask)
        .where(eq(schema.subtask.todoId, todo.id)),
    ).toHaveLength(0);
  });
});

describe("unarchiveListForUser", () => {
  it("unarchives keeping position and returning to normal lists", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Unarchive Lib");
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "to-unarchive",
        isDefault: false,
        position: "a1",
      })
      .returning();
    await archiveListForUser(env.DB, second.id, user.id);

    const unarchived = await unarchiveListForUser(env.DB, second.id, user.id);
    expect(unarchived?.isArchived).toBe(false);
    expect(unarchived?.position).toBe("a1");

    const normal = await listListsForUser(env.DB, user.id);
    expect(normal.map((l) => l.id)).toContain(second.id);
    const archivedLists = await listArchivedListsForUser(env.DB, user.id);
    expect(archivedLists.map((l) => l.id)).not.toContain(second.id);
  });

  it("refuses default and unknown or other users list", async () => {
    const alice = await createUserSession("Unarchive Lib Alice");
    const bob = await createUserSession("Unarchive Lib Bob");
    const orm = drizzle(env.DB, { schema });
    const aliceDef = await ensureDefaultList(env.DB, alice.userId);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: alice.userId,
        name: "alice unarchive",
        isDefault: false,
        position: "a1",
      })
      .returning();
    expect(
      await unarchiveListForUser(env.DB, second.id, alice.userId),
    ).toBeNull();
    expect(
      await unarchiveListForUser(env.DB, aliceDef.id, alice.userId),
    ).toBeNull();
    expect(
      await unarchiveListForUser(env.DB, 999999999, alice.userId),
    ).toBeNull();
    await archiveListForUser(env.DB, second.id, alice.userId);
    expect(
      await unarchiveListForUser(env.DB, second.id, bob.userId),
    ).toBeNull();
  });

  it("restores the original ordering", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Unarchive Order");
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [b] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "b-list",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const [c] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "c-list",
        isDefault: false,
        position: "a2",
      })
      .returning();
    await archiveListForUser(env.DB, b.id, user.id);
    await unarchiveListForUser(env.DB, b.id, user.id);
    const normal = await listListsForUser(env.DB, user.id);
    expect(normal.map((l) => l.id).indexOf(b.id)).toBeLessThan(
      normal.map((l) => l.id).indexOf(c.id),
    );
  });
});

describe("createListForUser", () => {
  it("creates a non-default list for the user with the first position key", async () => {
    const { userId } = await createUserSession("Create Lib First");
    const created = await createListForUser(env.DB, userId, "買い物");
    expect(created.userId).toBe(userId);
    expect(created.name).toBe("買い物");
    expect(created.isDefault).toBe(false);
    expect(created.isArchived).toBe(false);
    expect(created.position).toBe("a0");
  });

  it("appends after existing lists in creation order", async () => {
    const list = await createListWithUser();
    const second = await createListForUser(env.DB, list.userId, "second-list");
    const third = await createListForUser(env.DB, list.userId, "third-list");
    const listPosition = list.position;
    const secondPosition = second.position;
    const thirdPosition = third.position;
    if (!listPosition || !secondPosition || !thirdPosition) {
      throw new Error("position is null");
    }
    expect(secondPosition > listPosition).toBe(true);
    expect(thirdPosition > secondPosition).toBe(true);
    const lists = await listListsForUser(env.DB, list.userId);
    expect(lists.map((l) => l.name)).toEqual([
      DEFAULT_LIST_NAME,
      "second-list",
      "third-list",
    ]);
    expect(lists.map((l) => l.id)).toEqual([list.id, second.id, third.id]);
  });

  it("creates the list only for the specified user", async () => {
    const alice = await createListWithUser();
    const bob = await createListWithUser();
    const created = await createListForUser(env.DB, alice.userId, "alice-only");
    expect(created.userId).toBe(alice.userId);
    expect(
      (await listListsForUser(env.DB, alice.userId)).map((l) => l.id),
    ).toContain(created.id);
    expect(
      (await listListsForUser(env.DB, bob.userId)).map((l) => l.id),
    ).not.toContain(created.id);
  });
});

describe("getListForUser", () => {
  it("returns a list owned by the user, including the default list", async () => {
    const list = await createListWithUser();
    const second = await createListForUser(env.DB, list.userId, "second-list");
    expect((await getListForUser(env.DB, list.id, list.userId))?.id).toBe(
      list.id,
    );
    const fetched = await getListForUser(env.DB, second.id, list.userId);
    expect(fetched?.name).toBe("second-list");
    expect(fetched?.userId).toBe(list.userId);
  });

  it("returns an archived list owned by the user", async () => {
    const list = await createListWithUser();
    const second = await createListForUser(env.DB, list.userId, "to-archive");
    await archiveListForUser(env.DB, second.id, list.userId);
    const fetched = await getListForUser(env.DB, second.id, list.userId);
    expect(fetched?.id).toBe(second.id);
    expect(fetched?.isArchived).toBe(true);
  });

  it("returns null for another users list and for an unknown id", async () => {
    const alice = await createListWithUser();
    const bob = await createListWithUser();
    const created = await createListForUser(env.DB, alice.userId, "alice-list");
    expect(await getListForUser(env.DB, created.id, bob.userId)).toBeNull();
    expect(await getListForUser(env.DB, alice.id, bob.userId)).toBeNull();
    expect(await getListForUser(env.DB, 999999999, alice.userId)).toBeNull();
  });
});

describe("renameListForUser archived", () => {
  it("renames an archived list", async () => {
    const orm = drizzle(env.DB, { schema });
    const { userId } = await createUserSession("Guard Rename Lib");
    const user = { id: userId };
    await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "archived-rename",
        isDefault: false,
        position: "a1",
      })
      .returning();
    await archiveListForUser(env.DB, second.id, user.id);
    const renamed = await renameListForUser(
      env.DB,
      second.id,
      user.id,
      "changed",
    );
    expect(renamed?.name).toBe("changed");
    const [kept] = await orm
      .select()
      .from(schema.list)
      .where(eq(schema.list.id, second.id))
      .limit(1);
    expect(kept.name).toBe("changed");
  });
});
