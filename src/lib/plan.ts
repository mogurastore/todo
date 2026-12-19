import { and, asc, eq, isNull, ne, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../../auth-schema";
import type { Todo } from "./todos";
import { yesterdayDateString } from "./todos";

export type PlanGroups = {
  carryover: Todo[];
  byDueDate: Todo[];
  recent: Todo[];
};

export const PLAN_BY_DUE_DATE_LIMIT = 5;

function isCarryover(todo: Todo, today: string): boolean {
  return (
    todo.focusDate !== null && todo.focusDate === yesterdayDateString(today)
  );
}

function compareDateThenId(
  aDate: string | null,
  bDate: string | null,
  aId: number,
  bId: number,
): number {
  if ((aDate ?? "") < (bDate ?? "")) {
    return -1;
  }
  if ((aDate ?? "") > (bDate ?? "")) {
    return 1;
  }
  return aId - bId;
}

export function groupPlanCandidates(todos: Todo[], today: string): PlanGroups {
  const carryover = todos
    .filter((todo) => isCarryover(todo, today))
    .sort((a, b) => compareDateThenId(a.focusDate, b.focusDate, a.id, b.id));
  const rest = todos.filter((todo) => !isCarryover(todo, today));
  const byDueDate = rest
    .filter((todo) => todo.dueDate !== null)
    .sort((a, b) => compareDateThenId(a.dueDate, b.dueDate, a.id, b.id))
    .slice(0, PLAN_BY_DUE_DATE_LIMIT);
  const recent = rest
    .filter((todo) => todo.dueDate === null)
    .sort((a, b) => b.id - a.id);
  return { carryover, byDueDate, recent };
}

export async function listPlanCandidates(
  db: D1Database,
  userId: number,
  today: string,
): Promise<Todo[]> {
  const orm = drizzle(db, { schema });
  const rows = await orm
    .select({ todo: schema.todo })
    .from(schema.todo)
    .innerJoin(schema.list, eq(schema.todo.listId, schema.list.id))
    .where(
      and(
        eq(schema.list.userId, userId),
        eq(schema.list.isArchived, false),
        eq(schema.todo.isDone, false),
        or(isNull(schema.todo.focusDate), ne(schema.todo.focusDate, today)),
      ),
    )
    .orderBy(
      asc(schema.list.position),
      asc(schema.todo.position),
      asc(schema.todo.id),
    );
  return rows.map((row) => row.todo);
}
