## Quality test data: a manifest Studio's permission scan reads as generated

- Every identity in `quality/manifest.json` gives the `username` the described sign-in sends, so the scan signs them in instead of stopping at the API document.
- Each task and knowledge item has one protected entry, so the scan no longer crashes on them and searches responses for their markers.
- Grants use the scan's format, `<action>.member` for a role on its holder's projects instead of `<action>@<project>`, and list the framework actions the API document declares that each identity holds, such as the administrator's mail, page and settings actions.
- The manifest binds the generic NocoReach route and the member and role routes, and records the Runner registration condition and the generic route's declaration mismatch.
