---
function: Demo management
---

```json
[
  {
    "key": "demoData.manage",
    "title": "Only holders of the settings capability open Demo management",
    "expected": "A holder of the settings capability opens Demo management and sees its settings; a regular member does not see it in Settings and opening its address is refused.",
    "permission": true
  },
  {
    "key": "demoData.configure",
    "title": "Adjust demo settings",
    "expected": "The updated options appear when Demo management reopens."
  },
  {
    "key": "demoData.reset",
    "title": "Reset demo data",
    "expected": "The sample projects return to their initial state."
  }
]
```
