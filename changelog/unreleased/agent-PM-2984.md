## Insights: no retry for members who cannot run the analysis

- When today's analysis failed, members who may only view the project still read the failure on Insights but no longer get Run analysis again, which the server refused anyway; members allowed to run the analysis keep the button.
- Project actions shown by permission now appear for members whose role covers only the projects they joined, in those projects only; they were treated as lacking every project permission in the interface.
