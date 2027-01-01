import "./sandbox-probe-lazy.css";

window.__SANDBOX_PROBE_LAZY_CHUNK__ = "written by a lazy chunk";

export function readLazyChunkGlobal() {
  return window.__SANDBOX_PROBE_LAZY_CHUNK__;
}

// Checked in the sub app's container, where qiankun's style isolation
// applies the sub app's styles.
export function isLazyChunkCssApplied(container: ParentNode) {
  const element = document.createElement("div");
  element.className = "sandbox-probe-lazy-css";
  container.append(element);
  const applied = getComputedStyle(element).order === "7";
  element.remove();
  return applied;
}
