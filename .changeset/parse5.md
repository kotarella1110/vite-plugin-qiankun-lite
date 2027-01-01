---
"vite-plugin-qiankun-lite": patch
---

Rewrite only the script elements of the sub app's HTML, and keep the rest of it as it is. The plugin now depends on parse5 instead of cheerio, which brought in seven packages.
