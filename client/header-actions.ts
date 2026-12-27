import { ChatHeaderButton } from '#extensions/nocobase-agent-chat/launchers';
import { InboxHeaderButton } from '#components/inbox-header-button';
import {
  defineHeaderActionOverrides,
  defineHeaderActions,
  type AppClientHeaderActionDefinition,
  type AppClientHeaderActionOverride,
} from '@nocobase/app-client/plugins';

/**
 * The application's own buttons in the header, left of the account menu, beside those its plugins register. Each is
 * `{ name, order, component, auth?, badge?, placement?, visibility?, routeId? }`; lower `order` goes further left.
 * Where they appear follows `headerActionsMenu` in `client/config/header-menu.ts`.
 */
export const headerActions: readonly AppClientHeaderActionDefinition[] =
  defineHeaderActions([
    // The app owns chat and inbox, including their counts and direct phone shortcuts.
    { name: 'reachChat', order: 10, component: ChatHeaderButton },
    { name: 'reachInbox', order: 20, component: InboxHeaderButton },
  ]);

/**
 * Hides or replaces a button someone registered, by its name: `{ name: 'inbox', hidden: true }`, or
 * `{ name: 'inbox', component: MyInboxButton }`.
 */
export const headerActionOverrides: readonly AppClientHeaderActionOverride[] =
  defineHeaderActionOverrides([]);
