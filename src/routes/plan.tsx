import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { ensureDefaultList, listListsForUser } from "../lib/lists";
import { groupPlanCandidates, listPlanCandidates } from "../lib/plan";
import { parseNumericId } from "../lib/request";
import { getTodoForUser, todayDateString, updateTodo } from "../lib/todos";
import { requireAuth, type SessionUser } from "../middleware/session";
import { TodoNotFoundPage } from "../views/layout";
import { PlanCandidateSections, PlanPage } from "../views/plan";

const app = new Hono<{ Variables: { user: SessionUser } }>();

app.get("/plan", requireAuth, async (c) => {
  const user = c.get("user");

  await ensureDefaultList(env.DB, Number(user.id));
  const today = todayDateString(new Date());
  const candidates = await listPlanCandidates(env.DB, Number(user.id), today);
  const lists = await listListsForUser(env.DB, Number(user.id));

  return c.render(
    <PlanPage groups={groupPlanCandidates(candidates, today)} lists={lists} />,
  );
});

app.post("/plan/:id", requireAuth, async (c) => {
  const user = c.get("user");
  const today = todayDateString(new Date());
  const isHtmx = c.req.header("HX-Request") === "true";

  async function renderCandidateFragment() {
    const candidates = await listPlanCandidates(env.DB, Number(user.id), today);
    return c.html(
      <PlanCandidateSections groups={groupPlanCandidates(candidates, today)} />,
    );
  }

  const rawId = c.req.param("id");
  const id = parseNumericId(rawId ?? "");
  const todo =
    id === null ? null : await getTodoForUser(env.DB, id, Number(user.id));
  if (!todo || todo.isDone) {
    if (isHtmx) {
      return renderCandidateFragment();
    }
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  await updateTodo(env.DB, todo.id, Number(user.id), {
    title: todo.title,
    memo: todo.memo,
    dueDate: todo.dueDate,
    focusDate: today,
    recurrenceInterval: todo.recurrenceInterval,
    recurrenceUnit: todo.recurrenceUnit,
    recurrenceWeekdays: todo.recurrenceWeekdays,
  });

  if (isHtmx) {
    return renderCandidateFragment();
  }

  return c.redirect("/plan");
});

export default app;
