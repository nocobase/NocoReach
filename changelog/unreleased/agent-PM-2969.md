## Tasks: view-only members read Activity without a message box

- A member whose role may not change tasks, such as a view-only role, no longer sees the Activity message box or Send on a task page, and the review card says who reviews the task without inviting a comment. They still read the task and its activity.
- Members who may work on tasks keep the message box, including on tasks someone else owns.
- Buttons that check a project permission in the browser now recognize roles limited to their holder's projects, only in the projects the person belongs to, so ordinary members see the actions their role allows, such as syncing Hacker News or checking Reddit, and a person who only views a project through another role does not.
- The current member's project list is returned only to browser sessions, so a personal API key limited to some projects does not learn the others.
