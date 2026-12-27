## NocoReach on NocoBase Default Template 3.0.0-beta.15

- Upgrade the application and its plugins while retaining NocoReach pages, demo isolation, mail and editable schedules.
- Migrate page and action permissions. Back up the database before upgrading and restore it with the old application if rolling back.
- Load linked page code on intent, serve compressed bundles and reduce repeated reads across the task list, navigation counts and Results.
- Page through Tasks after filtering and sorting the complete list. Expand long board lanes in batches while preserving their totals.
- Allow production deployments to skip both Solutions sites and the public Docker image.
