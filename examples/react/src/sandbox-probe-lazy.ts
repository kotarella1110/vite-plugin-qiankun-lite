import "./sandbox-probe-lazy.css";

window.__SANDBOX_PROBE_LAZY_CHUNK__ = "written by a lazy chunk";

export function readLazyChunkGlobal() {
  return window.__SANDBOX_PROBE_LAZY_CHUNK__;
}

export function isLazyChunkCssApplied() {
  const element = document.createElement("div");
  element.className = "sandbox-probe-lazy-css";
  document.body.append(element);
  const applied = getComputedStyle(element).order === "7";
  element.remove();
  return applied;
}
