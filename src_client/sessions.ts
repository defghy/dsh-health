import { bindingStore } from './store/github'

/** The Session-list fields the panel reads; the store carries more. */
export interface SessionRow {
  id: string
  cwd?: string
  retainedBy?: { mainView?: number }
}

/** Client Session list snapshot written by the Session Controller. */
export interface SessionListState {
  ids: string[]
  byId: Record<string, SessionRow>
  [key: string]: unknown
}

/** Snapshot store the Session Controller exposes as `sessions.list`. */
export interface SessionListStore {
  getSnapshot(): SessionListState
  subscribe(listener: () => void): () => void
  set(state: SessionListState): void
}

export interface SessionService {
  list: SessionListStore
  refresh?: () => Promise<void>
}

export interface WorkspaceService {
  list: { getSnapshot(): { items: readonly { sessionIds: readonly string[] }[] } }
}

export interface ParseSessionFilter {
  /** Mark one parse Session so it stays listed after the user opens it. */
  reveal(sessionId: string): void
  /** Whether the Session is still part of the Client catalog. */
  has(sessionId: string): boolean
  /** Restore the Session Controller's own list writer. */
  dispose(): void
}

/**
 * 隐藏健康仓库里尚未打开过的解析会话。
 *
 * 解析会话以仓库目录为 cwd 创建，但从不加入工作区，因此会落进“未分组”。
 * DSH 默认折叠“未分组”，可一旦用户从面板打开过一个解析会话，该分组会被
 * 自动展开并持久化，之后每个新解析会话都会出现在侧栏。这里在客户端列表
 * 快照里保留行数据、只把它们从 `ids` 中移除，直到用户点击“打开会话”；
 * `byId` 仍保留，因而 `publishRetention` 与打开会话都不受影响。
 */
export function installParseSessionFilter(
  sessions: SessionService,
  workspaces: WorkspaceService,
): ParseSessionFilter {
  const store = sessions.list
  const originalSet = store.set
  const revealed = new Set<string>()
  let lastState: SessionListState | undefined

  const repositoryPath = () => bindingStore.getState().binding?.repository?.localProjectPath

  function attachedToWorkspace(sessionId: string) {
    return workspaces.list.getSnapshot().items.some(workspace => workspace.sessionIds.includes(sessionId))
  }

  function hidden(row: SessionRow) {
    const path = repositoryPath()
    if (!path || row.cwd !== path) return false
    if ((row.retainedBy?.mainView ?? 0) > 0) return false
    if (revealed.has(row.id)) return false
    return !attachedToWorkspace(row.id)
  }

  function apply(state: SessionListState) {
    lastState = state
    const ids = state.ids.filter((id) => {
      const row = state.byId[id]
      return row === undefined || !hidden(row)
    })
    for (const id of revealed) {
      const row = state.byId[id]
      if (row !== undefined && !ids.includes(id) && !hidden(row)) ids.push(id)
    }
    originalSet({ ...state, ids })
  }

  store.set = apply
  apply(store.getSnapshot())

  let path = repositoryPath()
  const unsubscribe = bindingStore.subscribe((state) => {
    const next = state.binding?.repository?.localProjectPath
    if (next === path) return
    path = next
    void sessions.refresh?.().catch(() => {})
  })
  // The panel may never mount, so resolve the bound repository here as well.
  if (path === undefined) void bindingStore.getState().readBinding().catch(() => {})

  return {
    reveal(sessionId) {
      revealed.add(sessionId)
      apply(store.getSnapshot())
    },
    has(sessionId) {
      return lastState?.byId[sessionId] !== undefined
    },
    dispose() {
      store.set = originalSet
      unsubscribe()
    },
  }
}
