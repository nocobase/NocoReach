## Tasks: New task only for members who may create tasks

- Tasks shows New task, in its header and on an empty list, only to members whose role has the tasks capability in the project; a view-only member no longer fills in a form that is refused on Create.
- Opening the New task address without that capability returns to Tasks instead of showing the form. Roles and the server's check are unchanged.
- Project actions on every page now show to members whose role reaches only their own projects (such as the built-in NocoReach member), in the projects they belong to; the browser had ignored such grants, so these members missed project buttons that the server accepts from them. In a project a person only sees through a role on every project, those grants still do not count.
