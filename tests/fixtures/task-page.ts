import {
  taskListPage,
  type AgentStatus,
  type ListTask,
  type TaskListQuery,
} from '../../shared/task-list';

// Tasks › List reads a page from `nrTaskWork:list` with `paged` (client/pages/reach-data.tsx `taskPage`). Page tests
// that mock the whole list answer the page from it the way the server does (server/nocoreach/execution/service.ts
// `taskPage`), so a test's tasks reach the List as they reach the Board.
export function pageOf<T extends ListTask>(
  records: (projectId: number) => Promise<T[]>,
  {
    mine = () => true,
    agents,
  }: {
    mine?: (ownerId: string | null) => boolean;
    agents?: () => AgentStatus | undefined;
  } = {},
) {
  return async (projectId: number, query: TaskListQuery) =>
    taskListPage(await records(projectId), query, {
      mine,
      agents: agents?.(),
    });
}
