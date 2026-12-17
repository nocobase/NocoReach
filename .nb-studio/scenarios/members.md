---
function: Members & roles
---

```json
[
  {
    "key": "members.invite",
    "title": "Invite a teammate to selected projects",
    "expected": "A member manager sees the invitation pending for the chosen role and projects. A regular member cannot issue an invitation.",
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
  },
  {
    "key": "members.accept",
    "title": "Join the invited projects",
    "expected": "The intended recipient accepts the pending invitation from My invitations and sees only the assigned projects.",
    "permission": true
  },
  {
    "key": "members.resend",
    "title": "Renew a pending invitation",
    "expected": "The recipient receives the invitation again.",
    "requires": ["mail"]
  },
  {
    "key": "members.revoke",
    "title": "Withdraw an invitation before acceptance",
    "expected": "The invitation no longer grants membership."
  },
  {
    "key": "members.password",
    "title": "Reset a member's password",
    "expected": "The member can sign in with the replacement password."
  },
  {
    "key": "members.remove",
    "title": "Remove a member from the team",
    "expected": "The person disappears from the active members list."
  },
  {
    "key": "members.editRole",
    "title": "Change a custom role's scope",
    "expected": "Reopening the role shows the selected project scope."
  },
  {
    "key": "members.deleteRole",
    "title": "Delete an unused role",
    "expected": "The deleted role no longer appears in role choices."
  }
]
```
