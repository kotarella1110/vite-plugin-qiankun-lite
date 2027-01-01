---
"vite-plugin-qiankun-lite": patch
---

fix: Keep the rewritten entry scripts as module scripts, so that qiankun skips them in browsers without module support, and take the lifecycles from `@vitejs/plugin-legacy`'s legacy entry in those browsers. Reject the lifecycles when the entry cannot be loaded instead of leaving qiankun waiting forever, and leave classic scripts in the head, such as ones from a CDN, as they are.
