---
function: Task execution and review
---

```json
[
  {
    "key": "execution.choose",
    "title": "Select a playbook",
    "expected": "The task lists the selected playbook's steps."
  },
  {
    "key": "execution.start",
    "title": "Start an agent task",
    "expected": "The first automatic step shows a running attempt.",
    "requires": ["runner"]
  },
  {
    "key": "execution.restart",
    "title": "Restart with another playbook",
    "expected": "The new run follows the replacement steps.",
    "requires": ["runner"]
  },
  {
    "key": "execution.stop",
    "title": "Stop an active run",
    "expected": "The attempt stops and cannot advance the task.",
    "requires": ["runner"]
  },
  {
    "key": "execution.retry",
    "title": "Retry a failed step",
    "expected": "A new attempt appears on that step.",
    "requires": ["runner"]
  },
  {
    "key": "execution.recover",
    "title": "Recover a result after an interruption",
    "expected": "The recovered output is available for review.",
    "requires": ["runner"]
  },
  {
    "key": "execution.record",
    "title": "Record a manual step",
    "expected": "The task history shows the submitted result."
  },
  {
    "key": "execution.edit",
    "title": "Correct step output",
    "expected": "Reopening the step shows the edited text."
  },
  {
    "key": "execution.primary",
    "title": "Choose the primary output",
    "expected": "The chosen alternative is identified as primary."
  },
  {
    "key": "execution.revise",
    "title": "Return a step for changes",
    "expected": "The revision request appears with the reviewer's instructions."
  },
  {
    "key": "execution.approve",
    "title": "Approve a completed step",
    "expected": "The workflow advances past the approved step."
  },
  {
    "key": "execution.merge",
    "title": "Retry a failed merge",
    "expected": "The change moves out of merge failure when the host merges it.",
    "requires": ["gitHost"]
  },
  {
    "key": "execution.merged",
    "title": "Record an external merge",
    "expected": "The release shows the merged change awaiting deployment.",
    "requires": ["gitHost"]
  },
  {
    "key": "execution.wait",
    "title": "Extend deployment monitoring",
    "expected": "The release resumes waiting for the live change.",
    "requires": ["gitHost"]
  },
  {
    "key": "execution.live",
    "title": "Confirm that a change is live",
    "expected": "The task records the release as live."
  },
  {
    "key": "execution.revert",
    "title": "Revert a released change",
    "expected": "The linked repository shows the reversal.",
    "requires": ["gitHost"]
  }
]
```
