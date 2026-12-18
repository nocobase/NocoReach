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
  },
  {
    "key": "access.signUp",
    "title": "Register when sign-up is enabled",
    "expected": "The new account can sign in without receiving a project role automatically."
  },
  {
    "key": "access.signUpRequired",
    "title": "A visitor sees which sign-up fields are required and cannot skip Name",
    "expected": "On Create an account, Name, Username, Email, Password and Confirm password each show an asterisk after their label; with Name left empty, Create account does not submit, the browser points at Name and no account is created."
  },
  {
    "key": "access.signUpError",
    "title": "A visitor reads why sign-up failed",
    "expected": "When the server fails to create the account, the form keeps what was typed and shows a red error message above the Create account button that stays clearly readable against its tinted background in both light and dark mode."
  },
  {
    "key": "access.password",
    "title": "Change the account password",
    "expected": "The replacement password opens the same account."
  },
  {
    "key": "access.logout",
    "title": "Sign out on a shared computer",
    "expected": "Returning to Tasks requires signing in again."
  },
  {
    "key": "access.registration",
    "title": "Open registration when sign-up is closed",
    "expected": "The sign-in form replaces registration."
  },
  {
    "key": "access.forgot",
    "title": "Request a password reset",
    "expected": "The account receives a reset link.",
    "requires": ["mail"]
  },
  {
    "key": "access.reset",
    "title": "Recover access with the emailed link",
    "expected": "The new password opens the account and the old one no longer works.",
    "requires": ["mail"]
  },
  {
    "key": "access.device",
    "title": "Authorize the CLI from the device page",
    "expected": "The requesting CLI shows the signed-in account."
  },
  {
    "key": "access.language",
    "title": "Change the interface language",
    "expected": "After reloading, the navigation and page labels use the selected language."
  }
]
```
