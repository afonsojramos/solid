---
"solid-js": patch
"@solidjs/web": patch
---

With hydrate()'s `schedule`, a `<For>` row whose server output has text at either end, or no element at all, hydrates in the pass that creates the list, so a list change before the later rows hydrate keeps its text
