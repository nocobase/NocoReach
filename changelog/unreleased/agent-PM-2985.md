## Performance: Tasks reads a page at a time, and the chat panel and article editor load when used

- Tasks › List reads 50 tasks at a time from the server, which applies the scope, search, filters and column sort to every task and sends each scope's count with the page; a page footer moves between pages. With 501 tasks the list's response went from 614 KB to 61 KB and the page lays out 50 rows instead of 478. Board and By Agent still show every task.
- Current step sorts by who has to act on the step (a person, a failure, work in progress, then impact tracking) rather than alphabetically by its words.
- The chat panel loads the first time it opens, the article body editor when an article is edited, and Snooze's calendar when Pick a date is chosen, so the first page load carries less script (about 0.4 MB less on every page, 0.8 MB less on a task page).
