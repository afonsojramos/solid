---
"@solidjs/web": minor
"solid-js": minor
---

With `hydrate()`'s experimental `schedule` option, a `<For>` hydrates its first 16 rows in the pass that creates it and hands the rest to the schedule. `yieldingHydration()` hydrates them in short main-thread tasks, the row the user has interacted with first. A row that waits keeps its server-rendered nodes, and a list change removes or moves them with the row. A schedule's `resume` now takes `(expired, key)` and returns true while a list has rows left. Without the option `hydrate()` and `<For>` are unchanged.
