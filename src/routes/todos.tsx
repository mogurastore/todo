import { Hono, type Context } from 'hono'
import { env } from 'cloudflare:workers'
import { ensureDefaultList, createListForUser, getListForUser, listListsForUser, listArchivedListsForUser, renameListForUser, deleteListForUser, archiveListForUser, unarchiveListForUser, validateListForm } from '../lib/lists'
import {
  createTodo,
  deleteTodo,
  getTodoForUser,
  listTodos,
  listTodosForUser,
  saveTodoEdit,
  setTodoDone,
  todayDateString,
  validateTodoForm,
  toWeekdayBitmask,
  type Todo,
} from '../lib/todos'
import {
  countSubtasksByTodoIds,
  listSubtasks,
  validateSubtaskBulk,
  type SubtaskBulkRow,
} from '../lib/subtasks'
import {
  parseListIdFromReturnTo,
  parseNumericId,
  resolveReturnTo,
  resolveReturnToFromRequest,
  toStringList,
  type ReturnTo,
} from '../lib/request'
import { requireAuth, type SessionUser } from '../middleware/session'
import { TodoNotFoundPage } from '../views/layout'
import { TodoPage, TodoSections } from '../views/todo-list'
import { ListNewPage } from '../views/list-new'
import { TodoEditPage } from '../views/todo-edit'

const app = new Hono<{ Variables: { user: SessionUser } }>()

async function loadTodoForEdit(
  db: D1Database,
  rawId: string | undefined,
  userId: number,
): Promise<Todo | null> {
  const id = parseNumericId(rawId ?? '')
  if (id === null) {
    return null
  }
  return getTodoForUser(db, id, userId)
}

async function loadTodosForList(userId: number, focusOnly: boolean) {
  await ensureDefaultList(env.DB, userId)
  const todos = await listTodosForUser(env.DB, userId, focusOnly ? { focusDate: todayDateString(new Date()) } : undefined)
  const counts = await countSubtasksByTodoIds(
    env.DB,
    todos.map((todo) => todo.id),
  )
  const lists = await listListsForUser(env.DB, userId)
  const archivedLists = await listArchivedListsForUser(env.DB, userId)
  return { todos, counts, lists, archivedLists }
}

async function renderTodoEdit(
  c: Context,
  todo: Todo,
  userId: number,
  returnTo: ReturnTo,
  options?: {
    error?: string
    titleValue?: string
    listIdValue?: string
    memoValue?: string
    dueDateValue?: string
    isTodayChecked?: boolean
    recurrenceIntervalValue?: string
    recurrenceUnitValue?: string
    recurrenceWeekdaysValue?: string[]
    subtaskError?: string
    subtaskRows?: SubtaskBulkRow[]
    newSubtaskTitles?: string[]
  },
) {
  const subtasks = await listSubtasks(env.DB, todo.id, userId)
  const lists = await listListsForUser(env.DB, userId)
  return c.render(
    <TodoEditPage
      todo={todo}
      subtasks={subtasks}
      lists={lists}
      returnTo={returnTo}
      error={options?.error}
      titleValue={options?.titleValue}
      listIdValue={options?.listIdValue}
      memoValue={options?.memoValue}
      dueDateValue={options?.dueDateValue}
      isTodayChecked={options?.isTodayChecked ?? todo.focusDate === todayDateString(new Date())}
      recurrenceIntervalValue={options?.recurrenceIntervalValue}
      recurrenceUnitValue={options?.recurrenceUnitValue}
      recurrenceWeekdaysValue={options?.recurrenceWeekdaysValue}
      subtaskError={options?.subtaskError}
      subtaskRows={options?.subtaskRows}
      newSubtaskTitles={options?.newSubtaskTitles}
    />,
  )
}

app.get('/todos/:id/edit', requireAuth, async (c) => {
  const user = c.get('user')

  const todo = await loadTodoForEdit(env.DB, c.req.param('id'), Number(user.id))
  if (!todo) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  return renderTodoEdit(c, todo, Number(user.id), resolveReturnToFromRequest(c))
})

app.post('/todos/:id/edit', requireAuth, async (c) => {
  const user = c.get('user')

  const todo = await loadTodoForEdit(env.DB, c.req.param('id'), Number(user.id))
  if (!todo) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }
  const currentTodo = todo

  const returnTo = resolveReturnToFromRequest(c)
  const body = await c.req.parseBody({ all: true })
  const validated = validateTodoForm(body)
  const existingSubtasks = await listSubtasks(env.DB, todo.id, Number(user.id))
  const subtaskResult = validateSubtaskBulk(body, existingSubtasks)
  const rawListId = Array.isArray(body.listId) ? body.listId[0] : body.listId
  const listIdText = typeof rawListId === 'string' ? rawListId.trim() : ''
  let targetListId: number | null = null
  function renderInvalidList(value: string) {
    c.status(400)
    return renderTodoEdit(c, currentTodo, Number(user.id), returnTo, {
      error: '移動先のリストが見つかりません',
      titleValue: 'error' in validated ? validated.titleValue : validated.data.title,
      listIdValue: value,
      memoValue: 'error' in validated ? validated.memoValue : (validated.data.memo ?? ''),
      dueDateValue: 'error' in validated ? validated.dueDateValue : (validated.data.dueDate ?? ''),
      isTodayChecked: 'error' in validated ? validated.isTodayValue : validated.data.isToday,
      recurrenceIntervalValue:
        'error' in validated
          ? validated.recurrenceIntervalValue
          : (validated.data.recurrenceInterval?.toString() ?? ''),
      recurrenceUnitValue:
        'error' in validated ? validated.recurrenceUnitValue : (validated.data.recurrenceUnit ?? ''),
      recurrenceWeekdaysValue:
        'error' in validated
          ? validated.recurrenceWeekdaysValue
          : (validated.data.recurrenceWeekdays?.map(String) ?? []),
      subtaskError: 'error' in subtaskResult ? subtaskResult.error : undefined,
      subtaskRows: 'error' in subtaskResult ? subtaskResult.rows : undefined,
      newSubtaskTitles:
        'error' in subtaskResult ? subtaskResult.newSubtaskTitles : toStringList(body.newSubtaskTitle),
    })
  }
  if (listIdText !== '') {
    const parsed = parseNumericId(listIdText)
    if (parsed === null) {
      return renderInvalidList(listIdText)
    }
    const targetList = await getListForUser(env.DB, parsed, Number(user.id))
    if (!targetList) {
      return renderInvalidList(listIdText)
    }
    targetListId = targetList.id
  }

  if ('error' in validated || 'error' in subtaskResult) {
    c.status(400)
    return renderTodoEdit(c, todo, Number(user.id), returnTo, {
      error: 'error' in validated ? validated.error : undefined,
      titleValue: 'error' in validated ? validated.titleValue : validated.data.title,
      listIdValue: listIdText !== '' ? listIdText : undefined,
      memoValue: 'error' in validated ? validated.memoValue : (validated.data.memo ?? ''),
      dueDateValue: 'error' in validated ? validated.dueDateValue : (validated.data.dueDate ?? ''),
      isTodayChecked: 'error' in validated ? validated.isTodayValue : validated.data.isToday,
      recurrenceIntervalValue:
        'error' in validated
          ? validated.recurrenceIntervalValue
          : (validated.data.recurrenceInterval?.toString() ?? ''),
      recurrenceUnitValue:
        'error' in validated ? validated.recurrenceUnitValue : (validated.data.recurrenceUnit ?? ''),
      recurrenceWeekdaysValue:
        'error' in validated
          ? validated.recurrenceWeekdaysValue
          : (validated.data.recurrenceWeekdays?.map(String) ?? []),
      subtaskError: 'error' in subtaskResult ? subtaskResult.error : undefined,
      subtaskRows: 'error' in subtaskResult ? subtaskResult.rows : undefined,
      newSubtaskTitles:
        'error' in subtaskResult ? subtaskResult.newSubtaskTitles : toStringList(body.newSubtaskTitle),
    })
  }

  const saved = await saveTodoEdit(env.DB, todo.id, Number(user.id), {
    title: validated.data.title,
    memo: validated.data.memo,
    dueDate: validated.data.dueDate,
    focusDate: validated.data.isToday ? todayDateString(new Date()) : null,
    recurrenceInterval: validated.data.recurrenceInterval,
    recurrenceUnit: validated.data.recurrenceUnit,
    recurrenceWeekdays:
      validated.data.recurrenceWeekdays === null
        ? null
        : toWeekdayBitmask(validated.data.recurrenceWeekdays),
    subtaskUpdates: subtaskResult.data.updates,
    subtaskCreates: subtaskResult.data.creates,
    targetListId,
  })
  if (!saved) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  return c.redirect(`/todos/${todo.id}/edit?returnTo=${encodeURIComponent(returnTo)}`)
})

app.post('/todos/:id/delete', requireAuth, async (c) => {
  const user = c.get('user')

  const todo = await loadTodoForEdit(env.DB, c.req.param('id'), Number(user.id))
  if (!todo) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  const returnTo = resolveReturnToFromRequest(c)
  await deleteTodo(env.DB, todo.id, Number(user.id))

  return c.redirect(returnTo)
})

app.post('/todos/:id/toggle', requireAuth, async (c) => {
  const user = c.get('user')

  const todo = await loadTodoForEdit(env.DB, c.req.param('id'), Number(user.id))
  if (!todo) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  const body = await c.req.parseBody({ all: true })
  const returnTo = resolveReturnTo(body['returnTo'])

  await setTodoDone(env.DB, todo.id, Number(user.id), !todo.isDone)

  const listId = parseListIdFromReturnTo(returnTo)
  if (listId !== null) {
    const list = await getListForUser(env.DB, listId, Number(user.id))
    if (list) {
      const todos = await listTodos(env.DB, list.id)
      const counts = await countSubtasksByTodoIds(
        env.DB,
        todos.map((t) => t.id),
      )
      return c.html(<TodoSections todos={todos} counts={counts} returnTo={returnTo} />)
    }
  }

  const { todos, counts } = await loadTodosForList(Number(user.id), returnTo === '/')
  return c.html(<TodoSections todos={todos} counts={counts} returnTo={returnTo} />)
})

app.get('/lists/new', requireAuth, async (c) => {
  const user = c.get('user')

  await ensureDefaultList(env.DB, Number(user.id))
  const lists = await listListsForUser(env.DB, Number(user.id))
  const archivedLists = await listArchivedListsForUser(env.DB, Number(user.id))

  return c.render(<ListNewPage lists={lists} archivedLists={archivedLists} />)
})

app.post('/lists', requireAuth, async (c) => {
  const user = c.get('user')

  await ensureDefaultList(env.DB, Number(user.id))
  const body = await c.req.parseBody({ all: true })
  const validated = validateListForm(body)
  if ('error' in validated) {
    const lists = await listListsForUser(env.DB, Number(user.id))
    const archivedLists = await listArchivedListsForUser(env.DB, Number(user.id))
    c.status(400)
    return c.render(<ListNewPage lists={lists} archivedLists={archivedLists} error={validated.error} nameValue={validated.nameValue} />)
  }

  const created = await createListForUser(env.DB, Number(user.id), validated.data.name)

  return c.redirect(`/lists/${created.id}`)
})

app.get('/lists/:id', requireAuth, async (c) => {
  const user = c.get('user')

  const listId = parseNumericId(c.req.param('id') ?? '')
  const list = listId === null ? null : await getListForUser(env.DB, listId, Number(user.id))
  if (!list) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  const todos = await listTodos(env.DB, list.id)
  const counts = await countSubtasksByTodoIds(
    env.DB,
    todos.map((todo) => todo.id),
  )
  const lists = await listListsForUser(env.DB, Number(user.id))
  const archivedLists = await listArchivedListsForUser(env.DB, Number(user.id))
  const returnTo = `/lists/${list.id}` as ReturnTo

  return c.render(<TodoPage todos={todos} counts={counts} returnTo={returnTo} lists={lists} archivedLists={archivedLists} currentList={list} />)
})

app.post('/lists/:id/rename', requireAuth, async (c) => {
  const user = c.get('user')

  const listId = parseNumericId(c.req.param('id') ?? '')
  const list = listId === null ? null : await getListForUser(env.DB, listId, Number(user.id))
  if (!list) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  async function renderListDetailWithError(listError: string, listNameValue: string) {
    const todos = await listTodos(env.DB, list!.id)
    const counts = await countSubtasksByTodoIds(
      env.DB,
      todos.map((todo) => todo.id),
    )
    const lists = await listListsForUser(env.DB, Number(user.id))
    const archivedLists = await listArchivedListsForUser(env.DB, Number(user.id))
    const current = lists.find((item) => item.id === list!.id) ?? archivedLists.find((item) => item.id === list!.id) ?? list!
    const returnTo = `/lists/${list!.id}` as ReturnTo
    c.status(400)
    return c.render(
      <TodoPage
        todos={todos}
        counts={counts}
        returnTo={returnTo}
        lists={lists}
        archivedLists={archivedLists}
        currentList={current}
        listError={listError}
        listNameValue={listNameValue}
      />,
    )
  }

  if (list.isDefault) {
    return renderListDetailWithError('デフォルトのリスト名は変更できません', list.name)
  }

  const body = await c.req.parseBody({ all: true })
  const validated = validateListForm(body)
  if ('error' in validated) {
    return renderListDetailWithError(validated.error, validated.nameValue)
  }

  const renamed = await renameListForUser(env.DB, list.id, Number(user.id), validated.data.name)
  if (!renamed) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  return c.redirect(`/lists/${list.id}`)
})

app.post('/lists/:id/delete', requireAuth, async (c) => {
  const user = c.get('user')

  const listId = parseNumericId(c.req.param('id') ?? '')
  const list = listId === null ? null : await getListForUser(env.DB, listId, Number(user.id))
  if (!list) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  if (list.isDefault) {
    const todos = await listTodos(env.DB, list.id)
    const counts = await countSubtasksByTodoIds(
      env.DB,
      todos.map((todo) => todo.id),
    )
    const lists = await listListsForUser(env.DB, Number(user.id))
    const archivedLists = await listArchivedListsForUser(env.DB, Number(user.id))
    const returnTo = `/lists/${list.id}` as ReturnTo
    c.status(400)
    return c.render(
      <TodoPage
        todos={todos}
        counts={counts}
        returnTo={returnTo}
        lists={lists}
        archivedLists={archivedLists}
        currentList={list}
        listError="デフォルトのリストは削除できません"
        listNameValue={list.name}
      />,
    )
  }

  const deleted = await deleteListForUser(env.DB, list.id, Number(user.id))
  if (!deleted) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  return c.redirect('/all')
})

app.post('/lists/:id/archive', requireAuth, async (c) => {
  const user = c.get('user')

  const listId = parseNumericId(c.req.param('id') ?? '')
  const list = listId === null ? null : await getListForUser(env.DB, listId, Number(user.id))
  if (!list) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  if (list.isDefault) {
    const todos = await listTodos(env.DB, list.id)
    const counts = await countSubtasksByTodoIds(
      env.DB,
      todos.map((todo) => todo.id),
    )
    const lists = await listListsForUser(env.DB, Number(user.id))
    const archivedLists = await listArchivedListsForUser(env.DB, Number(user.id))
    const returnTo = `/lists/${list.id}` as ReturnTo
    c.status(400)
    return c.render(
      <TodoPage
        todos={todos}
        counts={counts}
        returnTo={returnTo}
        lists={lists}
        archivedLists={archivedLists}
        currentList={list}
        listError="デフォルトのリストはアーカイブできません"
        listNameValue={list.name}
      />,
    )
  }

  if (list.isArchived) {
    return c.redirect('/all')
  }

  const archived = await archiveListForUser(env.DB, list.id, Number(user.id))
  if (!archived) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  return c.redirect('/all')
})

app.post('/lists/:id/unarchive', requireAuth, async (c) => {
  const user = c.get('user')

  const listId = parseNumericId(c.req.param('id') ?? '')
  const list = listId === null ? null : await getListForUser(env.DB, listId, Number(user.id))
  if (!list) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  if (list.isDefault) {
    const todos = await listTodos(env.DB, list.id)
    const counts = await countSubtasksByTodoIds(
      env.DB,
      todos.map((todo) => todo.id),
    )
    const lists = await listListsForUser(env.DB, Number(user.id))
    const archivedLists = await listArchivedListsForUser(env.DB, Number(user.id))
    const returnTo = `/lists/${list.id}` as ReturnTo
    c.status(400)
    return c.render(
      <TodoPage
        todos={todos}
        counts={counts}
        returnTo={returnTo}
        lists={lists}
        archivedLists={archivedLists}
        currentList={list}
        listError="デフォルトのリストはアーカイブ解除できません"
        listNameValue={list.name}
      />,
    )
  }

  if (!list.isArchived) {
    return c.redirect(`/lists/${list.id}`)
  }

  const unarchived = await unarchiveListForUser(env.DB, list.id, Number(user.id))
  if (!unarchived) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  return c.redirect(`/lists/${list.id}`)
})

app.get('/', requireAuth, async (c) => {
  const user = c.get('user')

  const { todos, counts, lists, archivedLists } = await loadTodosForList(Number(user.id), true)

  return c.render(<TodoPage todos={todos} counts={counts} returnTo="/" lists={lists} archivedLists={archivedLists} />)
})

app.get('/all', requireAuth, async (c) => {
  const user = c.get('user')

  const { todos, counts, lists, archivedLists } = await loadTodosForList(Number(user.id), false)

  return c.render(<TodoPage todos={todos} counts={counts} returnTo="/all" lists={lists} archivedLists={archivedLists} />)
})

app.post('/todos', requireAuth, async (c) => {
  const user = c.get('user')

  const body = await c.req.parseBody({ all: true })
  const returnTo = resolveReturnTo(body['returnTo'])
  const validated = validateTodoForm(body)

  const listId = parseListIdFromReturnTo(returnTo)
  const targetList =
    listId === null ? await ensureDefaultList(env.DB, Number(user.id)) : await getListForUser(env.DB, listId, Number(user.id))
  if (!targetList) {
    c.status(404)
    return c.render(<TodoNotFoundPage />)
  }

  if ('error' in validated) {
    const todos =
      listId === null
        ? await listTodosForUser(
            env.DB,
            Number(user.id),
            returnTo === '/' ? { focusDate: todayDateString(new Date()) } : undefined,
          )
        : await listTodos(env.DB, targetList.id)
    const counts = await countSubtasksByTodoIds(
      env.DB,
      todos.map((todo) => todo.id),
    )
    const lists = await listListsForUser(env.DB, Number(user.id))
    const archivedLists = await listArchivedListsForUser(env.DB, Number(user.id))
    c.status(400)
    return c.render(
      <TodoPage todos={todos} counts={counts} returnTo={returnTo} lists={lists} archivedLists={archivedLists} error={validated.error} titleValue={validated.titleValue} />,
    )
  }

  const focusDate = returnTo === '/' ? todayDateString(new Date()) : null
  await createTodo(env.DB, targetList.id, validated.data.title, focusDate)

  return c.redirect(returnTo)
})

export default app
