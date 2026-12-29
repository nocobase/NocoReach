# Default Template 3.0.0-beta.15

The public npm registry (`https://registry.npmjs.org/`) resolved both `latest` and `beta` to the same prerelease. This is a three-way application upgrade from the last full source baseline. NocoReach had already adopted selected changes and the dependency set of 2.0.0-beta.3. The NocoReach release version remains independent.

| Published archive                              | Integrity                                                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `@nocobase/app-template-default@1.0.0-beta.68` | `sha512-G3qBYWiWI5p7Vjo9Rg0saTY7YpkZTBlZPS87xCIXksx0kSlehs+CLF34QlGttf6I9CZNHMctCMHgdQSMYL9GbA==` |
| `@nocobase/app-template-default@3.0.0-beta.15` | `sha512-rjQTWqhQ2abQutr/YHOw3pRSomPRjSSC5UzXwT9RQFUIwvdjpFMiFh5pCO3MwaL9yQD9HLfsCESGiYUkcjNxyQ==` |
| `@nocobase/app-skills@3.0.0-beta.6`            | `sha512-fHOE42fKbdg0qVdT5oWcmPSWxCUCERBOlymxTzxDDJTjKsP1FzOyI6EsfF7jEDThQgZl2yT0D7tkgIV+E0Tw/w==` |

## Settings navigation follow-up

The first beta.15 merge kept the former route exclusions. The follow-up merges the beta.15 shell, settings menus, permission catalog, account preferences and navigation guards. The application still owns the project switcher, invitations, CLI sign-in, guest theme picker, project badges and source visibility. Settings editors retain drafts during permission checks. Project pages continue to unmount during access checks so the existing cache can reuse reads and clear data when permissions change.

Verify that an administrator reaches Users first from the sidebar and can open Roles and permissions. Check the searchable directory on phones and the return link to the originating page. A member without global page grants must see no system entry, must be denied on a direct Users link, and must still reach their own preferences. Run the settings navigation and route leave tests with the installed plugins.

## Application choices

- Keep NocoReach navigation, branding, business pages, Members, the Agent and inbox surfaces, demo and simulated providers. Mount the template's System settings and Personal settings alongside the project menu. Database Explorer uses its existing page grant. The project URLs and grants are unchanged, so no redirects or data conversions are needed for this navigation update. Department remains unregistered.
- Adopt the new providers, submission receipts, authentication forms, file components, permission checks, mobile keyboard handling, scoped preferences and feedback components. Forms with their own discard confirmation retain it. Keep the application sign-up policy and CLI sign-in. Keep the project-specific CLI name and distribution directory.
- Retain the enabled external CLI for NocoReach clients. Keep the existing app-level checks around personal and settings Agent endpoints. Preserve session separation and revalidate permissions on reconnect. Preserve the mail configuration and mock network restrictions, including personal mail routes. The inbox remains application-owned.
- Keep schedule times, time zones, pause state, run identity and shutdown draining. Only business schedules appear on Automatic runs. The demo permission definitions remain registered when demo mode is disabled so persisted grants can be validated on restart. This does not enable demo mode.
- The pinned CLI build patch carries the project's disabled OCR install script into production dependency installation. Type checking uses TypeScript 7. The existing ESLint integration and source-analysis tests use the TypeScript 6 compiler API. Keep the application Docker image, release workflows and collector deployment separate from template packaging.

## Retained databases

1. Stop all old writers and save the matching source, configuration, secrets and entire storage directory. For SQLite, also create a consistent online backup and verify it. Use a copy to rehearse the entire cutover.
2. Review `pnpm nocobase db apply --dry-run --json` and `pnpm nocobase db repair --dry-run --json`. The local installation had one checksum change for `202608220003_authentication_create_default_admin_user`. The new password validation runs only for creation. An existing administrator is left intact. Only reconcile this reviewed checksum if the plan contains no other drift. Never rerun the seed.
3. Apply the migrations with `pnpm nocobase db apply`. The framework splits page and action grants for roles, keys and agents. The application migration mirrors the three Agents pages for the existing tabs. Inspect grants and assignments, including any removed key scopes. The local database had no API keys or registered agents. On this SQLite instance the conditional migration `202610260001_ag_drop_directory_index` stays in the plan because the obsolete index is already absent.
4. Check integrity, migration and seed history, permission assignments, business records, schedule definitions and occurrences. Run the authorization and plugin override checks, the affected Vitest suites in UTC, type checking and the production build. Verify login, session, roles, CLI manifest and business schedules through the mounted application.

## Recovery

Stop the upgraded processes. Preserve any new work separately. Restore the pre-upgrade source and dependencies together with the matching configuration and complete storage snapshot, then restart on the original ports. The old runtime cannot use the converted database. Restoring the snapshot discards later writes unless reconciled separately.
