---
function: API keys
---

```json
[
  {
    "key": "apiKeys.personalReadOnly",
    "title": "A member creates a read-only personal API key",
    "expected": "Under Personal keys the member creates a key scoped to reading and sees its secret once. Requests with the key read the member's project data, while write requests and requests to projects the member does not belong to are refused.",
    "permission": true
  },
  {
    "key": "apiKeys.scopeCeiling",
    "title": "A member cannot give a key more than they hold",
    "expected": "Choosing a key scope beyond the member's own permissions shows an error that the scope exceeds current permissions, and no key is created.",
    "permission": true
  },
  {
    "key": "apiKeys.personalIsolation",
    "title": "Members see only their own personal keys",
    "expected": "A second member's Personal keys list shows only their own keys; they cannot read the history of, rotate or revoke the first member's key, and that key keeps working.",
    "permission": true
  },
  {
    "key": "apiKeys.organization",
    "title": "An administrator creates an organization API key with a business role",
    "expected": "The administrator creates a key under Organization keys with a NocoReach role; it is listed there and its requests are limited to that role. A member without API key management sees no Organization keys tab and cannot create one.",
    "permission": true
  },
  {
    "key": "apiKeys.rotate",
    "title": "Replace a personal key",
    "expected": "The new secret works in place of the old one."
  },
  {
    "key": "apiKeys.revoke",
    "title": "Retire a key",
    "expected": "The revoked key can no longer read project data."
  },
  {
    "key": "apiKeys.history",
    "title": "Inspect a key's activity",
    "expected": "The key detail identifies activity for the selected key."
  }
]
```
