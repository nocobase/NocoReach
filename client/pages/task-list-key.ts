/**
 * The project's task list in the workspace cache, as Tasks › Board and By Agent read it: the view opened again shows
 * the list it read last while it reads it again.
 */
export const taskListKey = (projectId: number) => `tasks:${projectId}`;
/**
 * Every task as Insights, Opportunities and Pages read it (reach-data.tsx `taskBriefs`), shared by the three the same
 * way; they are not the Board's rows, so they keep a key of their own.
 */
export const taskBriefKey = (projectId: number) => `task-briefs:${projectId}`;
