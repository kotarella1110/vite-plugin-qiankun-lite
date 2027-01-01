---
"vite-plugin-qiankun-lite": patch
---

fix: Do not replace the imported name of a renamed import specifier (e.g. `import { getComputedStyle as getComputedStyle$1 } from "..."`) when `sandbox` is enabled
