---
function: Agent
---

```json
[
  {
    "key": "agents.onlineManage",
    "title": "Only holders of the agents capability create or edit an online agent",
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
    "title": "Only holders of the agents capability open the team's models and usage",
    "expected": "A holder of the agents capability opens Models and Usage under Agent; a regular member does not see them in Agent and opening their addresses is refused.",
    "permission": true
  },
  {
    "key": "agents.runtimeOwnerOnly",
    "title": "An owner-only runtime runs only its owner's tasks",
    "expected": "A runtime set to Owner only runs the tasks of the person who added it; a task another member starts never runs on it, while a runtime shared with the team runs tasks of any member.",
    "permission": true,
    "requires": ["runner"]
  }
]
```
