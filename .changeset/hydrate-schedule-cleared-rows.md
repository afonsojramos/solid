---
"solid-js": patch
---

With hydrate()'s `schedule`, clearing a `<For>` or removing its waiting rows releases them at once, so hydration ends without waiting for the schedule to run the list
