// The strategy projection must never populate the full list used for task actions and page details.
export const taskListKey = (projectId: number) => `tasks:${projectId}`;
export const strategyTasksKey = (projectId: number) =>
  `strategy-tasks:${projectId}`;
