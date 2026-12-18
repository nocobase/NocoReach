## Analysis rules: New scheme survives a refresh and asks before throwing away a name

- New scheme opens on its own address beside the page's other parameters, so a refresh or a shared link reopens it over the same page; closing it goes back to the page.
- Cancel, the close button, Escape and browser Back ask before throwing away a changed name, and Cancel keeps editing with the name as typed; leaving the page altogether asks the browser's own question. An unchanged name, one typed back to how it started, or a saved scheme closes at once. Copy and Rename share the question.
- Back waits while a new scheme is being saved, and the dialog closes once when the save succeeds. Returning to New scheme's address after Edit parameters was clicked keeps the editor: while the parameters load the dialog waits, once the editor opens it is dropped, and if loading fails it opens as usual.
