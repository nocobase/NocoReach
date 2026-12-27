import { useChatPanel } from '@nocobase/app-plugin-agents/client/chat';
import { lazy, Suspense, useState, type ReactElement } from 'react';

// The panel's conversations, composer and Markdown are about a fifth of the shell's script: they are loaded the first
// time the panel opens (the header button, Cmd/Ctrl+J or a page's launcher), not with every page.
const ChatPanel = lazy(() =>
  import('./chat-panel.js').then((m) => ({ default: m.ChatPanel })),
);

/** The chat panel, once it has been opened in this page load; it stays mounted afterwards, as it did before. */
export function LazyChatPanel(): ReactElement | null {
  const { open } = useChatPanel();
  const [wanted, setWanted] = useState(open);
  if (open && !wanted) setWanted(true);
  return wanted ? (
    <Suspense fallback={null}>
      <ChatPanel />
    </Suspense>
  ) : null;
}
