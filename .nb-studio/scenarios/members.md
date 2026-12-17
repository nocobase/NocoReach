---
function: Members & roles
---

```json
[
  {
    "key": "members.invite",
    "title": "An administrator invites a person with a role and projects",
    "expected": "The administrator uses Invite member to choose a role and projects; the invitation appears in the pending list, and once accepted the new member sees only the chosen projects. A member without the members capability can open Members & roles but sees no Invite member or role editing, and an attempt is refused.",
    "permission": true
  },
  {
    "key": "members.changeRole",
    "title": "An administrator changes a member's role",
    "expected": "After the administrator assigns a different role, the member's menu, pages and actions follow the new role on their next load (for example a view-only role loses New task). A member without the members capability cannot change anyone's role, including their own.",
    "permission": true
  },
  {
    "key": "members.customRole",
    "title": "An administrator creates a custom role with chosen capabilities",
    "expected": "The new role appears in Roles with its capabilities and project scope; a person given only that role sees the pages and actions of those capabilities and is refused the others, and a member-scoped role reaches only the projects the holder joined.",
    "permission": true
  },
  {
    "key": "members.grantCeiling",
    "title": "A role manager cannot grant more than they hold",
    "expected": "A person who may manage members but is not a system administrator cannot invite someone with, or assign, a role that reaches beyond their own permissions; they see an error and the member's roles stay unchanged.",
    "permission": true
  }
]
```
