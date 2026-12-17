---
function: Sign-in and access
---

```json
[
  {
    "key": "access.signInRequired",
    "title": "An anonymous visitor is asked to sign in before seeing any NocoReach page",
    "expected": "Opening any NocoReach address (for example Insights, Tasks or Members & roles) while signed out shows the sign-in page; no project name, task, knowledge or data value appears, and after signing in the visitor lands on the page they asked for.",
    "permission": true
  },
  {
    "key": "access.noBusinessRole",
    "title": "A signed-in person without a NocoReach role is kept out of every project",
    "expected": "A person who can sign in but holds no NocoReach role sees a no-access message instead of the NocoReach pages; the project switcher lists no project and no task, knowledge item or data of any project is shown. A NocoReach member signing in at the same time sees their projects as usual.",
    "permission": true
  }
]
```
