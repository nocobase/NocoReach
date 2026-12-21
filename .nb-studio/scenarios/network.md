---
function: Network
---

```json
[
  {
    "key": "network.manage",
    "title": "Only holders of the settings capability change Settings › Network",
    "expected": "A holder of the settings capability saves a proxy profile and it appears in Network; a regular member does not see Network in Settings and opening its address or saving a profile is refused.",
    "permission": true
  },
  {
    "key": "network.edit",
    "title": "Edit a proxy profile",
    "expected": "Reopening the profile shows the new destination."
  },
  {
    "key": "network.discard",
    "title": "Keep or discard unsaved proxy changes",
    "expected": "Leaving the proxy form with unsaved changes asks first; Cancel keeps the typed address in the form, and Discard closes it with the saved proxy unchanged."
  },
  {
    "key": "network.profile-discard",
    "title": "Leave a proxy profile with unsaved edits",
    "expected": "Cancel, the close button or browser back asks whether to discard the changes; Cancel keeps the form with what was typed, and Discard returns to Network with the profile unchanged."
  },
  {
    "key": "network.test",
    "title": "Check proxy connectivity",
    "expected": "The selected proxy shows a connection result."
  },
  {
    "key": "network.remove",
    "title": "Delete an unused proxy profile",
    "expected": "The deleted profile disappears from network choices."
  },
  {
    "key": "network.default",
    "title": "Change the default network route",
    "expected": "The network settings show the chosen route after reload."
  },
  {
    "key": "network.select",
    "title": "Choose a proxy for one source",
    "expected": "The selected source shows its own network route."
  },
  {
    "key": "network.all",
    "title": "Apply a route to all supported sources",
    "expected": "The source list shows the new shared selection."
  }
]
```
