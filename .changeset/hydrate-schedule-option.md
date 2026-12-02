---
"@solidjs/web": minor
"solid-js": minor
---

Add an experimental `schedule` option to `hydrate()` and `yieldingHydration()`. With the option, `<Loading>` boundaries the server already rendered hydrate after the root pass, when the schedule runs them; `yieldingHydration()` runs them in short main-thread tasks. Until a boundary's turn comes its server-rendered content stays in place, including when a sibling in the same fragment updates. The schedule belongs to the `hydrate()` call that passed it: other roots on the page keep their own. Without the option `hydrate()` is unchanged.
