---
"solid-js": patch
"@solidjs/web": patch
---

With hydrate()'s `schedule`, a `<For>` row whose callback reads pending async data stays queued and hydrates when the data arrives, and hydration ends after it. A schedule can now receive the same list more than once
