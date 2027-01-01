# vite-plugin-qiankun-lite

A simple Vite plugin for efficiently running MicroFrontend applications using [qiankun](https://github.com/umijs/qiankun).

## Features

- Offers the simplest method for integrating qiankun with Vite.
- Preserves Vite's benefits in constructing ES modules.
- Allows for one-click configuration without disrupting existing Vite setups.
- Runs sub applications, dependencies included, in qiankun's JS sandbox, both in dev and in builds.
- Supports HMR (Hot Module Replacement), including React Fast Refresh, with or without the sandbox.

## Requirements

- Vite 8 (including Vite+)
- Node.js 20.19+ or 22.12+
- qiankun 2 for the main application. qiankun 3 runs Vite sub applications natively, so use its official [`@qiankunjs/bundler-plugin`](https://www.npmjs.com/package/@qiankunjs/bundler-plugin) instead.

The plugin is published as an ES module only. A Vite config that is loaded as CommonJS can still `require()` it, because the supported Node.js versions can load ES modules with `require()`.

## Installation

```bash
npm install -D vite-plugin-qiankun-lite
```

## Getting Started

You can start working with just a few simple steps. Add the qiankun plugin to your sub application's Vite configuration like so:

```javascript
// vite.config.js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import qiankun from "vite-plugin-qiankun-lite";

export default defineConfig({
  plugins: [react(), qiankun({ name: "sub-app", sandbox: true })],
});
```

## Options

| Option    | Type      | Default  | Description                                                              |
| --------- | --------- | -------- | ------------------------------------------------------------------------ |
| `name`    | `string`  | required | The name the sub application is registered with in the main application. |
| `sandbox` | `boolean` | `false`  | Runs the sub application's modules in qiankun's JS sandbox. See below.   |

## JS Sandbox

qiankun 2 isolates a sub application by evaluating its scripts inside `with (proxy)`, where `proxy` stands in for `window`. ES modules are loaded by the browser instead, so they run against the real `window` and escape the sandbox.

With `sandbox: true`, the plugin loads the sub application's modules with a small runtime that fetches each module and evaluates it the same way qiankun evaluates classic scripts. Every global the modules read or write, through `window`, `self`, `globalThis` or a bare name, goes to qiankun's sandbox, whether it comes from the application, a dependency or a lazily loaded chunk. Sub applications are isolated as much as sub applications built with webpack are.

- In dev, the modules are served through the `/@qiankun-lite/sandbox-runner` endpoint of the dev server, and HMR keeps working. The endpoint only answers the runtime's `fetch` requests, under the same CORS, host and file access rules as the rest of the dev server.
- In builds, the chunks are emitted in the format of Vite's module runner. `build.modulePreload` is turned off, because the runtime fetches the chunks itself; it fetches the static imports of a module as soon as it has the module.

The sandbox shares these limits with qiankun's sandbox for classic scripts:

- Code evaluated with `new Function` or indirect `eval` runs against the real `window`.
- The real `window` can still be reached through the DOM, for example `document.defaultView`, and the prototypes of built-in objects are shared.
- Modules served from another origin than the sub application's entry, and web workers, are loaded by the browser and run outside the sandbox.
- It isolates globals, and is not a security boundary.

The styles the sub application adds, including the ones the Vite client adds in dev and the CSS of lazily loaded chunks, go through qiankun's sandbox too. They are removed on unmount and added again on remount, and qiankun's `strictStyleIsolation` and `experimentalStyleIsolation` apply to them. Without the sandbox, these styles are added to the main application's `document.head`, outside qiankun's reach.

In dev, each sub application instance runs its own Vite client. An app started again and again with `loadMicroApp` therefore opens a new HMR connection each time; apps registered with `registerMicroApps` are loaded once.

With [`@vitejs/plugin-legacy`](https://www.npmjs.com/package/@vitejs/plugin-legacy), browsers without module support skip the modern chunks and take the lifecycles from the legacy entry, whose SystemJS chunks qiankun already runs in its sandbox.

The main application must keep qiankun's `sandbox` option enabled, which is the default. The modules are evaluated with `eval`, so a Content Security Policy must allow `'unsafe-eval'`, as qiankun already requires for classic scripts.

## Comparison with vite-plugin-qiankun

This plugin is primarily inspired by [vite-plugin-qiankun](https://github.com/tengmaoqing/vite-plugin-qiankun) but differs in the following ways:

- You can get started with just adding the plugin.
- This means you don't need to use functions like `exportLifeCycleHooks` to export qiankun's lifecycle or constants like `qiankunWindow` to access the proxy window provided by qiankun.
- Runs ES modules in qiankun's JS sandbox instead of rewriting references to `window`.

## Inspiration

In the development of this plugin, I drew significant inspiration from the following projects and communities. I express my heartfelt gratitude.

- [vite-plugin-qiankun](https://github.com/tengmaoqing/vite-plugin-qiankun)
- [@sh-winter/vite-plugin-qiankun](https://github.com/sh-winter/vite-plugin-qiankun)
- [vite-plugin-legacy-qiankun](https://github.com/lishaobos/vite-plugin-legacy-qiankun)
