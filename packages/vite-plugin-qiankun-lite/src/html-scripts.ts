// The scripts the plugin writes into the sub app's HTML, which qiankun runs
// inside its sandbox like any other inline script.

export const reactRefreshPreamblesKey =
  "__QIANKUN_LITE_REACT_REFRESH_PREAMBLES__";
export const sandboxRunnerKey = "__QIANKUN_LITE_SANDBOX_RUNNER__";

export function loadInSandbox(urlExpression: string, sandboxRunner: string) {
  return `${sandboxRunner}.enqueue(function () { return ${sandboxRunner}.load(${urlExpression}); })`;
}

export function installReactRefreshInSandbox(
  reactRefreshUrlExpression: string,
  sandboxRunner: string,
) {
  return `
      ${sandboxRunner}.enqueue(function () {
        return ${sandboxRunner}.load(${reactRefreshUrlExpression}).then(function (module) {
          module.default.injectIntoGlobalHook(window);
          window.$RefreshReg$ = function () {};
          window.$RefreshSig$ = function () { return function (type) { return type; }; };
          window.__vite_plugin_react_preamble_installed__ = true;
        });
      });
  `;
}

export function toScriptUrlExpression(scriptSrc: string, publicPath: string) {
  // If scriptSrc is already a full URL (not just a path), don't add a prefix; otherwise add the prefix.
  let prefix = `""`;
  try {
    const url = new URL(scriptSrc.replace(/^\/\//, "http://"));
    if (!url.protocol || !url.host) {
      throw new Error("");
    }
  } catch {
    prefix = publicPath;
  }
  return `${prefix} + ${JSON.stringify(scriptSrc)}`;
}

export function exposeLifecycles(importExpression: string, appName: string) {
  return `
      (function () {
        var lifecycleNames = ["bootstrap", "mount", "unmount", "update"];
        var resolveLifecycleHooks = {};
        var rejectLifecycleHooks = {};
        window["${appName}"] = {};
        lifecycleNames.forEach(function (lifecycleName) {
          var lifecycleHookPromise = new Promise(function (resolve, reject) {
            resolveLifecycleHooks[lifecycleName] = resolve;
            rejectLifecycleHooks[lifecycleName] = reject;
          });
          // Reported once, by the lifecycle qiankun calls, instead of once
          // for each lifecycle.
          lifecycleHookPromise.catch(function () {});
          window["${appName}"][lifecycleName] = function () {
            var args = arguments;
            return lifecycleHookPromise.then(function (lifecycleHook) {
              return lifecycleHook.apply(null, args);
            });
          };
        });
        ${importExpression}.then(
          function (lifecycleHooks) {
            lifecycleNames.forEach(function (lifecycleName) {
              resolveLifecycleHooks[lifecycleName](lifecycleHooks[lifecycleName]);
            });
          },
          // qiankun then reports the error when it calls a lifecycle, instead
          // of waiting for it forever.
          function (error) {
            lifecycleNames.forEach(function (lifecycleName) {
              rejectLifecycleHooks[lifecycleName](error);
            });
          }
        );
      })();
    `;
}

export function installReactRefresh(
  reactRefreshImportPath: string,
  appName: string,
) {
  return `
      ((window) => {
        window.${reactRefreshPreamblesKey} = window.${reactRefreshPreamblesKey} || {};
        window.${reactRefreshPreamblesKey}["${appName}"] = import(${reactRefreshImportPath}).then(({ default: RefreshRuntime }) => {
          RefreshRuntime.injectIntoGlobalHook(window);
          window.$RefreshReg$ = () => {};
          window.$RefreshSig$ = () => (type) => type;
          window.__vite_plugin_react_preamble_installed__ = true;
        });
      })(new Function("return this")());
  `;
}
