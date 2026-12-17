---
function: Agent
---

```json
[
  {
    "key": "agents.onlineManage",
    "title": "Create an online agent",
    "expected": "A holder of the agents capability creates an online agent and it appears under Agent; a regular member sees no option to create or edit one, and opening the new-agent address is refused.",
    "permission": true
  },
  {
    "key": "agents.conversationPrivate",
    "title": "An online agent conversation stays private to the person who started it",
    "expected": "A member's conversation with an online agent is listed only for them; another member does not see it in their list, cannot open, continue or cancel it by its address, and the conversation stays unchanged.",
    "permission": true
  },
  {
    "key": "agents.teamSettings",
    "title": "Review the team's model services",
    "expected": "An agent administrator sees the configured services under Models. A regular member cannot open this page.",
    "permission": true
  },
  {
    "key": "agents.runtimeOwnerOnly",
    "title": "An owner-only runtime runs only its owner's tasks",
    "expected": "A runtime set to Owner only runs the tasks of the person who added it; a task another member starts never runs on it, while a runtime shared with the team runs tasks of any member.",
    "permission": true,
    "requires": ["runner"]
  },
  {
    "key": "agents.usage",
    "title": "Inspect team usage",
    "expected": "An agent administrator sees the usage report for the selected period. A regular member cannot open the report.",
    "permission": true
  },
  {
    "key": "agents.edit",
    "title": "Update an online agent's instructions",
    "expected": "Reopening the agent shows the revised instructions."
  },
  {
    "key": "agents.default",
    "title": "Set a default task agent",
    "expected": "The selected agent appears as the project default."
  },
  {
    "key": "agents.model",
    "title": "Choose the model for online AI",
    "expected": "The chosen model remains selected after reload."
  },
  {
    "key": "agents.service",
    "title": "Configure a model service",
    "expected": "The configured service appears in Models."
  },
  {
    "key": "agents.runner",
    "title": "Choose a local agent for work",
    "expected": "The Runner tab lists the selected agent with its runtime.",
    "requires": ["runner"]
  },
  {
    "key": "agents.connect",
    "title": "Connect a team runtime",
    "expected": "The connected runtime appears online in Runtimes.",
    "requires": ["runner"]
  },
  {
    "key": "agents.chat",
    "title": "Ask an online agent a question",
    "expected": "The answer appears in the same conversation."
  },
  {
    "key": "agents.stop",
    "title": "Cancel an ongoing response",
    "expected": "The conversation stops generating text."
  },
  {
    "key": "agents.resume",
    "title": "Continue interrupted work",
    "expected": "The continuation appears in the same thread."
  },
  {
    "key": "agents.task",
    "title": "Create a task from a conversation",
    "expected": "The linked task contains the agreed brief."
  },
  {
    "key": "agents.action",
    "title": "Confirm an action suggested in chat",
    "expected": "The affected project record reflects the confirmed action."
  }
]
```
