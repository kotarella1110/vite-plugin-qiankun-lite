# vite-plugin-qiankun-lite

## 2.0.0

### Major Changes

- [#57](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/57) [`91f19fa`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/91f19fad26c630c4e04e759a0890e6d468e63353) Thanks [@kotarella1110](https://github.com/kotarella1110)! - feat!: Require Vite 8 and Node.js 20.19+ or 22.12+, and publish the plugin as an ES module only. Vite 4 to 7 are no longer supported; stay on v1 for them. CommonJS configs can still load the plugin with `require()`, which these Node.js versions support for ES modules.

- [#59](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/59) [`5ad2d8b`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/5ad2d8b906140393a7101193d6cafb104e2ddd65) Thanks [@kotarella1110](https://github.com/kotarella1110)! - feat!: Rebuild the `sandbox` option so that sub apps run in qiankun's JS sandbox, and make it stable. Instead of rewriting references to a list of browser globals with Babel, the plugin now loads the sub app's modules with a small runtime that evaluates them inside `with (proxy)`, as qiankun does for classic scripts. Every global is now isolated, including those written through `globalThis` or `self`, by dependencies or by lazily loaded chunks, HMR keeps working in dev, and Babel is no longer a dependency.
  
  Breaking changes with `sandbox: true`:
  
  - Builds turn `build.modulePreload` off, whatever the Vite config sets.
  - The main app's Content Security Policy must allow `'unsafe-eval'`.
  - The dev server answers `/@qiankun-lite/sandbox-runner`.

### Patch Changes

- [#60](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/60) [`720ca3f`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/720ca3fc673fdfbf9a464838193c379cfbf82eb9) Thanks [@kotarella1110](https://github.com/kotarella1110)! - Rewrite only the script elements of the sub app's HTML, and keep the rest of it as it is. The plugin now depends on parse5 instead of cheerio, which brought in seven packages.

- [#61](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/61) [`d8c32a5`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/d8c32a500414e2626a5d313d05241d1566ef0384) Thanks [@kotarella1110](https://github.com/kotarella1110)! - fix: Keep the rewritten entry scripts as module scripts, so that qiankun skips them in browsers without module support, and take the lifecycles from `@vitejs/plugin-legacy`'s legacy entry in those browsers. Reject the lifecycles when the entry cannot be loaded instead of leaving qiankun waiting forever, and leave classic scripts in the head, such as ones from a CDN, as they are.

## 1.5.2

### Patch Changes

- [#55](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/55) [`1481b48`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/1481b48fd7791d91cf1cf84470c05c608321d644) Thanks [@kotarella1110](https://github.com/kotarella1110)! - chore: Ship separate type declarations for ESM (`dist/index.d.mts`) and CommonJS (`dist/index.d.cts`), declared with `types` conditions in `exports`; `dist/index.d.ts` is no longer included

## 1.5.1

### Patch Changes

- [#53](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/53) [`33f09bf`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/33f09bf26ba8466647f0838110c94a5eda5eb4ea) Thanks [@kotarella1110](https://github.com/kotarella1110)! - fix: Keep styles injected by the Vite client in dev when a sub app is remounted with `sandbox` enabled on Vite+

## 1.5.0

### Minor Changes

- [#47](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/47) [`1b59b26`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/1b59b262b3b593c79427d2370f27658b60bd97ea) Thanks [@kotarella1110](https://github.com/kotarella1110)! - feat: Support Vite 8, and fix the dev error "@vitejs/plugin-react can't detect preamble" thrown when a React app's components load before the React Refresh preamble

## 1.4.0

### Minor Changes

- [#46](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/46) [`6564055`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/656405520df0b7cb84423d0337a901cb32945279) Thanks [@kotarella1110](https://github.com/kotarella1110)! - feat: Support `@vitejs/plugin-legacy` with `renderModernChunks: false` by exposing the qiankun lifecycles from the legacy entry

## 1.3.4

### Patch Changes

- [#45](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/45) [`a1758f2`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/a1758f2d4275a12a1fcd52889f6fb386114cf8f9) Thanks [@kotarella1110](https://github.com/kotarella1110)! - fix: Keep styles injected by the Vite client in dev when a sub app is remounted with `sandbox` enabled

## 1.3.3

### Patch Changes

- [#44](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/44) [`7597ba0`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/7597ba02d03065e0b17283411e030b644f9354c9) Thanks [@kotarella1110](https://github.com/kotarella1110)! - fix: Apply the sandbox transform to Vite 4's preload helper and modulepreload polyfill so that they use the sandboxed document

## 1.3.2

### Patch Changes

- [#43](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/43) [`67d0783`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/67d0783f5d3f783701218a75fccbf6148f499281) Thanks [@kotarella1110](https://github.com/kotarella1110)! - fix: Do not replace the imported name of a renamed import specifier (e.g. `import { getComputedStyle as getComputedStyle$1 } from "..."`) when `sandbox` is enabled

## 1.3.1

### Patch Changes

- [#35](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/35) [`fc2aaa9`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/fc2aaa995bde14ec0d750c64f2268478bcde394a) Thanks [@grtan](https://github.com/grtan)! - Fix the issue that script src may be wrong

## 1.3.0

### Minor Changes

- [#32](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/32) [`cae725e`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/cae725ec363d973d2b3069bbdaa4e3faee43701d) Thanks [@liujiayii](https://github.com/liujiayii)! - feat: Vite7 support

## 1.2.0

### Minor Changes

- [#28](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/28) [`5b97721`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/5b97721e5699075a6dcf7356b43be9cfd0af10b3) Thanks [@kotarella1110](https://github.com/kotarella1110)! - feat: Vite v6 support

## 1.1.2

### Patch Changes

- [#23](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/23) [`49f11e5`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/49f11e55b780a356048bb08f074aab5479aa3269) Thanks [@kotarella1110](https://github.com/kotarella1110)! - fix: fix remain-exports plugin to support vite v4

## 1.1.1

### Patch Changes

- [#18](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/18) [`3481043`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/34810439baff9cc76684effb20a6b6ee860e6bba) Thanks [@kotarella1110](https://github.com/kotarella1110)! - feat: improve sandbox performance

## 1.1.0

### Minor Changes

- [#16](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/16) [`4f119ec`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/4f119ec32653eddcb6e6c2ed1e240206b288d656) Thanks [@kotarella1110](https://github.com/kotarella1110)! - feat: add sandbox option

### Patch Changes

- [#12](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/12) [`23f1742`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/23f1742d15ee46aef0f62d0946a2632e35716e42) Thanks [@kotarella1110](https://github.com/kotarella1110)! - feat: support babel plugin's sourcemap

## 1.0.3

### Patch Changes

- [#9](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/9) [`7f1899d`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/7f1899db730bfc74d55473df8d97d0277502e4b9) Thanks [@kotarella1110](https://github.com/kotarella1110)! - feat: automatically prefix global browser variables

## 1.0.2

### Patch Changes

- [#7](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/7) [`9bcb505`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/9bcb505b8083879b6e7544ba0f1a1b37c92a5233) Thanks [@kotarella1110](https://github.com/kotarella1110)! - feat: enhance sandbox mode

## 1.0.1

### Patch Changes

- [#5](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/5) [`e3feb18`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/e3feb1897ef596bd9c784386477479eb09dbd06d) Thanks [@kotarella1110](https://github.com/kotarella1110)! - fix: fix sandbox mode

## 1.0.0

### Major Changes

- [#1](https://github.com/kotarella1110/vite-plugin-qiankun-lite/pull/1) [`e151295`](https://github.com/kotarella1110/vite-plugin-qiankun-lite/commit/e151295cc9c80e44cf79ac1387f5d17caf3bee1c) Thanks [@kotarella1110](https://github.com/kotarella1110)! - feat: init
