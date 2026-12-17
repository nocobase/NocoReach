---
function: Data sources
---

```json
[
  {
    "key": "dataSources.configure",
    "title": "Only holders of the configure data sources capability connect or disconnect a source",
    "expected": "A holder of the configure capability connects or disconnects a source on Data sources and its status changes; a regular member sees the sources and their status but cannot connect, disconnect or change them, and the source stays as it was.",
    "permission": true
  },
  {
    "key": "dataSources.useRequired",
    "title": "A role without a source's use capability cannot open its data",
    "expected": "A view-only member opening a source's data page, such as GitHub or Keywords, sees no data of that source and its sync is refused, while a regular member of the same project sees the data.",
    "permission": true
  }
]
```
