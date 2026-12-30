# Todoist: API Reference

> Direct access via REST. No MCP. Use `curl` or Python `urllib`.

## Auth

```
Authorization: Bearer {TODOIST_API_KEY}
Content-Type: application/json
```

Key in `.env`: `TODOIST_API_KEY`.

## Base URL

```
https://api.todoist.com/api/v1/
```

⚠️ `/rest/v2/` is deprecated: use `/api/v1/` only.

---

## Create a task: POST /api/v1/tasks

### Required field

| Field | Type | Description |
|-------|------|-------------|
| `content` | String | **Title** of the task. Markdown supported. |

### Important fields

| Field | Type | Notes |
|-------|------|-------|
| `description` | String | Body/details. **Markdown supported** (bold, lists, links) |
| `due_datetime` | String | Date + time in RFC3339 UTC: `"2026-03-11T09:00:00Z"` |
| `due_date` | String | Date only: `"2026-03-11"` (no time) |
| `due_string` | String | Natural language: `"today at 10:00"`, `"March 11 at 14:00"` |
| `due_lang` | String | Language of due_string: `"fr"` or `"en"` |
| `priority` | Integer | `1`=normal, `2`=medium, `3`=high, `4`=urgent (red) |
| `project_id` | String | Default: Inbox |
| `labels` | Array[String] | `["label1", "label2"]` |

⚠️ `due_string`, `due_date`, `due_datetime` are **mutually exclusive**: use only one of them.

### Timezone (IMPORTANT)

Check `config/preferences.yaml` for the user's timezone. For `due_datetime`, convert to UTC:
- Example CET (UTC+1): 10:00 local → `"2026-03-11T09:00:00Z"`
- Example CEST (UTC+2): 10:00 local → `"2026-03-11T08:00:00Z"`

Simple alternative: use `due_string` with `due_lang: "en"`; Todoist handles the timezone.

### Priorities

| API value | Todoist display | Usage |
|-----------|-------------------|-------|
| `4` | p1 🔴 | Critical / urgent |
| `3` | p2 🟠 | Important |
| `2` | p3 🔵 | Normal |
| `1` | p4 (default) | Low |

---

## Complete examples

### Create a task with date + time + description

```bash
curl -s -X POST "https://api.todoist.com/api/v1/tasks" \
  -H "Authorization: Bearer $TODOIST_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "content": "🎯 Client call",
    "description": "Prepare the slides before the call.\n\n**Points to cover:**\n- Budget\n- Timeline\n- Next steps",
    "due_datetime": "2026-03-11T09:00:00Z",
    "priority": 3
  }'
```

### Create with due_string (simpler)

```bash
curl -s -X POST "https://api.todoist.com/api/v1/tasks" \
  -H "Authorization: Bearer $TODOIST_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "content": "🎯 Client call",
    "description": "Context and details here.",
    "due_string": "March 11 at 10:00",
    "due_lang": "en",
    "priority": 3
  }'
```

### List today's tasks

```bash
curl -s "https://api.todoist.com/api/v1/tasks?filter=today" \
  -H "Authorization: Bearer $TODOIST_API_KEY"
```
Returns `{"results": [...], "next_cursor": null}`.

### Complete a task

```bash
curl -s -X POST "https://api.todoist.com/api/v1/tasks/{id}/close" \
  -H "Authorization: Bearer $TODOIST_API_KEY"
```
Returns `204 No Content`.

### Update a task

```bash
curl -s -X POST "https://api.todoist.com/api/v1/tasks/{id}" \
  -H "Authorization: Bearer $TODOIST_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"due_string": "tomorrow at 14:00", "priority": 4}'
```

### Delete a task

```bash
curl -s -X DELETE "https://api.todoist.com/api/v1/tasks/{id}" \
  -H "Authorization: Bearer $TODOIST_API_KEY"
```

---

## Python helper

```python
import os, json, urllib.request
from datetime import datetime, timezone, timedelta

TODOIST_API_KEY = os.environ["TODOIST_API_KEY"]
BASE = "https://api.todoist.com/api/v1"

def todoist(method, path, data=None):
    url = BASE + path
    payload = json.dumps(data).encode() if data else None
    req = urllib.request.Request(url, data=payload, method=method,
        headers={"Authorization": f"Bearer {TODOIST_API_KEY}",
                 "Content-Type": "application/json"})
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read()) if r.status != 204 else None

# Convert Paris time to UTC (winter +1h, summer +2h)
def paris_to_utc(dt_str: str) -> str:
    """'2026-03-11T10:00:00' → '2026-03-11T09:00:00Z' (winter CET)"""
    dt = datetime.fromisoformat(dt_str)
    # Detect winter/summer manually or use due_string instead
    utc = dt - timedelta(hours=1)  # winter CET
    return utc.strftime("%Y-%m-%dT%H:%M:%SZ")

# Create a complete task
todoist("POST", "/tasks", {
    "content": "🎯 Task title",
    "description": "**Context**: details here.\n\n- Point 1\n- Point 2",
    "due_string": "today at 10:00",
    "due_lang": "en",
    "priority": 3
})

# List today's tasks
data = todoist("GET", "/tasks?filter=today")
tasks = data.get("results", [])
```

---

## Useful filters (`filter` parameter)

| Filter | Meaning |
|--------|---------------|
| `today` | Tasks due today |
| `overdue` | Overdue tasks |
| `today \| overdue` | Today + overdue |
| `p1` | Urgent priority |
| `p1 & today` | Urgent AND today |
| `no date` | No date |
| `#ProjectName` | By project |
| `@labelName` | By label |

---

## Returned task object (key fields)

```json
{
  "id": "6g8HMxjg9w9JrXF3",
  "content": "🎯 Title",
  "description": "Markdown body",
  "due": {
    "date": "2026-03-11",
    "datetime": "2026-03-11T09:00:00.000000Z",
    "string": "March 11 at 10:00",
    "timezone": "USER_TIMEZONE",
    "is_recurring": false
  },
  "priority": 3,
  "checked": false,
  "project_id": "...",
  "labels": []
}
```
