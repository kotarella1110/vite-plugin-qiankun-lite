// Writes globals the way apps and their dependencies do, so that the e2e
// tests can check that none of them reach the main app's window.
import { readDependencyGlobal } from "sandbox-probe-dependency";

window.__SANDBOX_PROBE_WINDOW__ = "written through window";
globalThis.__SANDBOX_PROBE_GLOBAL_THIS__ = "written through globalThis";
self.__SANDBOX_PROBE_SELF__ = "written through self";
Object.defineProperty(window, "__SANDBOX_PROBE_DEFINE_PROPERTY__", {
  value: "defined on window",
  configurable: true,
});

export async function runSandboxProbe(container: ParentNode) {
  const { readLazyChunkGlobal, isLazyChunkCssApplied } =
    await import("./sandbox-probe-lazy.ts");
  return {
    window: window.__SANDBOX_PROBE_WINDOW__,
    globalThis: globalThis.__SANDBOX_PROBE_GLOBAL_THIS__,
    self: self.__SANDBOX_PROBE_SELF__,
    defineProperty: window.__SANDBOX_PROBE_DEFINE_PROPERTY__,
    dependency: readDependencyGlobal(),
    lazyChunk: readLazyChunkGlobal(),
    lazyChunkCss: isLazyChunkCssApplied(container),
  };
}
