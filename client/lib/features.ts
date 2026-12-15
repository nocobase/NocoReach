// Content workshop is hidden (2026-12-15 user decision): nobody used it, as asking one's own Agent to write the posts is
// quicker. Its menu entry, its pages and every way into it (Adapt into short posts on an opportunity, Adapt this on a live
// article, the playbooks and built-in Skills that only it starts) are left out while this is false. The code, the data
// and the tasks it already made stay; turning this back on restores all of it.
export const CONTENT_WORKSHOP = false;

// The category of the playbooks only Content workshop starts (shared/playbook-catalog.ts).
export const WORKSHOP_CATEGORY = 'repurpose';

// The built-in Skills only Content workshop's playbooks name (server/nocoreach/skills-builtin.ts WORKSHOP).
export const WORKSHOP_SKILLS: readonly string[] = [
  'xhs-cards',
  'instagram-carousel',
  'linkedin-carousel',
  'x-posts',
  'linkedin-post',
  'community-post',
];
