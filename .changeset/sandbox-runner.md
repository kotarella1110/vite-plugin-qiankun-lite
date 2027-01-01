---
"vite-plugin-qiankun-lite": major
---

feat!: Rebuild the `sandbox` option so that sub apps run in qiankun's JS sandbox, and make it stable. Instead of rewriting references to a list of browser globals with Babel, the plugin now loads the sub app's modules with a small runtime that evaluates them inside `with (proxy)`, as qiankun does for classic scripts. Every global is now isolated, including those written through `globalThis` or `self`, by dependencies or by lazily loaded chunks, HMR keeps working in dev, and Babel is no longer a dependency.

Breaking changes with `sandbox: true`:

- Builds turn `build.modulePreload` off, whatever the Vite config sets.
- The main app's Content Security Policy must allow `'unsafe-eval'`.
- The dev server answers `/@qiankun-lite/sandbox-runner`.
