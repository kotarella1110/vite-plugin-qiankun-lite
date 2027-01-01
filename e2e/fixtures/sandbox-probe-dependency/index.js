window.__SANDBOX_PROBE_DEPENDENCY__ = "written by a dependency";

export function readDependencyGlobal() {
  return window.__SANDBOX_PROBE_DEPENDENCY__;
}
