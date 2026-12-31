import type { List } from "../lib/lists";
import type { PlanGroups } from "../lib/plan";
import { type Todo, todayDateString } from "../lib/todos";
import { SiteHeader } from "./layout";
import { DueDateLabel, TodoNav } from "./todo-list";

export function PlanCandidateItem({ todo }: { todo: Todo }) {
  return (
    <li key={todo.id} class="todo-item todo-two-line todo-plan">
      <div class="todo-two-line-main">
        <span class="todo-two-line-title">{todo.title}</span>
        <form
          method="post"
          action={`/plan/${todo.id}`}
          hx-post={`/plan/${todo.id}`}
          hx-target="#plan-candidates"
          hx-swap="outerHTML"
          class="todo-two-line-edit"
        >
          <button
            type="submit"
            class="secondary outline todo-plan-add"
            aria-label={`${todo.title}を今日の予定に追加`}
          >
            追加
          </button>
        </form>
      </div>
      {todo.dueDate ? (
        <div class="todo-two-line-sub todo-plan-sub">
          <DueDateLabel
            dueDate={todo.dueDate}
            today={todayDateString(new Date())}
          />
        </div>
      ) : null}
    </li>
  );
}

export function PlanSection({
  label,
  todos,
  emptyText,
}: {
  label: string;
  todos: Todo[];
  emptyText: string;
}) {
  return (
    <section aria-label={label}>
      <h4>{label}</h4>
      {todos.length === 0 ? (
        <p>{emptyText}</p>
      ) : (
        <ul class="todo-list">
          {todos.map((todo) => (
            <PlanCandidateItem todo={todo} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function PlanCandidateSections({ groups }: { groups: PlanGroups }) {
  const isEmpty =
    groups.carryover.length === 0 &&
    groups.byDueDate.length === 0 &&
    groups.recent.length === 0;
  return (
    <div id="plan-candidates">
      {isEmpty ? (
        <p>候補がありません</p>
      ) : (
        <>
          <PlanSection
            label="昨日のフォーカス"
            todos={groups.carryover}
            emptyText="持ち越しはありません"
          />
          <PlanSection
            label="締め切り日順"
            todos={groups.byDueDate}
            emptyText="締め切り日ありの候補はありません"
          />
          <PlanSection
            label="最近追加された"
            todos={groups.recent}
            emptyText="候補はありません"
          />
        </>
      )}
    </div>
  );
}

export function PlanPage({
  groups,
  lists,
}: {
  groups: PlanGroups;
  lists: List[];
}) {
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <section>
          <TodoNav lists={lists} />
        </section>
        <h3>今日の予定を組む</h3>
        <PlanCandidateSections groups={groups} />
      </main>
    </>
  );
}
