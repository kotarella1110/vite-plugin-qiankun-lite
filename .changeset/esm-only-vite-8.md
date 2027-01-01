---
"vite-plugin-qiankun-lite": major
---

feat!: Require Vite 8 and Node.js 20.19+ or 22.12+, and publish the plugin as an ES module only. Vite 4 to 7 are no longer supported; stay on v1 for them. CommonJS configs can still load the plugin with `require()`, which these Node.js versions support for ES modules.
