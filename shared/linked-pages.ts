/** A page a person linked to a task (Related pages), with its title as Website content names it. */
export type LinkedPage = { url: string; title: string };

/** The fields of a task's work that hold its related pages: the list, or the single page a task saved before it. */
export type LinkedPagesWork = {
  linkedPages?: { url?: unknown; title?: unknown }[] | null;
  page?: { url?: unknown; title?: unknown } | null;
};

/**
 * A task's related pages in the order they were linked, at most `MAX_TASK_PAGES` (shared/task-start.ts). A task saved
 * before related pages became a list kept one page, `work.page`: it reads as a list of that page, and becomes one when
 * the task is next saved (`projectWork` in server/nocoreach/execution/model.ts).
 */
export function linkedPagesOf(
  work: LinkedPagesWork | null | undefined,
): LinkedPage[] {
  const list = Array.isArray(work?.linkedPages)
    ? work.linkedPages
    : work?.page
      ? [work.page]
      : [];
  return list.flatMap((p) =>
    p && typeof p.url === 'string' && p.url
      ? [{ url: p.url, title: typeof p.title === 'string' ? p.title : '' }]
      : [],
  );
}
