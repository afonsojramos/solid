---
"@solidjs/web": minor
"solid-js": minor
---

Add an experimental `schedule` option to `hydrate()` and `yieldingHydration()`. With the option, `<Loading>` boundaries the server already rendered hydrate after the root pass, when the schedule runs them; `yieldingHydration()` runs them in short main-thread tasks. Without the option `hydrate()` is unchanged.
