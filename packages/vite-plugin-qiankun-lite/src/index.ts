import {
  moduleRunnerTransform,
  type PluginOption,
  type ResolvedConfig,
  transformWithOxc,
} from "vite";
import {
  applyEdits,
  findElements,
  headContentStart,
  type HtmlEdit,
  replaceElement,
  withoutAttrs,
} from "./html";
import { createSandboxRunner } from "./sandbox-runner";
import {
  createSandboxRunnerMiddleware,
  sandboxRunnerEndpoint,
} from "./sandbox-runner-middleware";

type Options = {
  name: string;
  sandbox?: boolean;
};

const qiankunGlobalVariables = [
  "__INJECTED_PUBLIC_PATH_BY_QIANKUN__",
  "__POWERED_BY_QIANKUN__",
];

export default function viteQiankun(opts: Options): PluginOption {
  let config: ResolvedConfig;
  const qiankunWindow = `__QIANKUN_WINDOW__["${opts.name}"]`;
  let publicPath = `(${qiankunWindow}.__INJECTED_PUBLIC_PATH_BY_QIANKUN__ || "")`;
  const sandboxRunner = `window.${sandboxRunnerKey}`;
  return [
    {
      name: "qiankun:remain-exports",
      enforce: "post",
      apply: "build",
      options(options) {
        return {
          ...options,
          preserveEntrySignatures: "strict",
        };
      },
      transform(code, id) {
        if (id.endsWith("html") && this.getModuleInfo(id)?.isEntry) {
          return code.replace(
            /import\s+(['"])([^'"]+\.(m?js|[jt]sx?))\1/g,
            "export * from $1$2$1",
          );
        }
        return null;
      },
    },
    {
      name: "qiankun:vite-module-script-transform",
      enforce: "post",
      apply: "serve",
      configureServer(server) {
        return () => {
          server.middlewares.use((_, res, next) => {
            if (config.isProduction) return next();

            const end = res.end.bind(res);
            res.end = (...args: any[]) => {
              let [htmlStr, ...rest] = args;
              if (typeof htmlStr === "string") {
                const scripts = findElements(htmlStr, "script");
                const viteClient = scripts.find(
                  (script) => script.attrs.src === `${config.base}@vite/client`,
                );
                const reactRefreshPreambles = scripts.filter(
                  (script) =>
                    script.attrs.src === undefined &&
                    script.attrs.type === "module" &&
                    script.text.includes(`${config.base}@react-refresh`),
                );
                const viteClientUrl = `${publicPath} + "${config.base}@vite/client"`;
                const reactRefreshUrl = `${publicPath} + "${config.base}@react-refresh"`;
                const edits: HtmlEdit[] = [];
                if (viteClient) {
                  edits.push(
                    replaceElement(
                      viteClient,
                      withoutAttrs(viteClient.attrs, "src", "type"),
                      opts.sandbox
                        ? `${loadInSandbox(viteClientUrl, sandboxRunner)};`
                        : `import(${viteClientUrl})`,
                    ),
                  );
                }
                for (const preamble of reactRefreshPreambles) {
                  edits.push(
                    replaceElement(
                      preamble,
                      withoutAttrs(preamble.attrs, "type"),
                      opts.sandbox
                        ? installReactRefreshInSandbox(
                            reactRefreshUrl,
                            sandboxRunner,
                          )
                        : installReactRefresh(reactRefreshUrl, opts.name),
                    ),
                  );
                }
                htmlStr = applyEdits(htmlStr, edits);
              }
              return end(htmlStr, ...rest);
            };
            next();
          });
        };
      },
    },
    {
      name: "qiankun:expose-qiankun-globals",
      enforce: "post",
      async transform(code, id) {
        // With the sandbox, modules run with qiankun's proxy as their window,
        // so they already see the values qiankun sets on it.
        if (opts.sandbox) return;
        const [filepath] = id.split("?");
        if (!isJavaScriptModule(filepath)) return;
        if (!qiankunGlobalVariables.some((name) => code.includes(name))) {
          return;
        }
        // Vite's own define is not applied to modules served in dev.
        const result = await transformWithOxc(code, id, {
          lang: "js",
          define: Object.fromEntries(
            qiankunGlobalVariables.map((name) => [
              `window.${name}`,
              `${qiankunWindow}.${name}`,
            ]),
          ),
        });
        return { code: result.code, map: result.map };
      },
    },
    {
      name: "qiankun:sandbox-vite-client",
      enforce: "post",
      apply: "serve",
      transform(code, id) {
        if (!opts.sandbox) return;
        const [filepath] = id.split("?");
        if (!isViteClient(filepath)) return;
        return { code: patchViteClientStyleInsertion(code), map: null };
      },
    },
    {
      name: "qiankun:sandbox-runner-server",
      apply: "serve",
      configureServer(server) {
        if (!opts.sandbox) return;
        // Added before Vite's own middlewares, because its SPA fallback would
        // answer the runner's requests with index.html. Vite has already
        // applied its CORS and host checks at this point, and transformRequest
        // applies its file access checks.
        server.middlewares.use(createSandboxRunnerMiddleware(server));
      },
    },
    {
      name: "qiankun:sandbox-runner-build",
      enforce: "post",
      apply: "build",
      config() {
        if (!opts.sandbox) return;
        // The browser would preload the chunks as native modules, which the
        // runner never uses, because it fetches them as text to run them in
        // the sandbox.
        return { build: { modulePreload: false } };
      },
      // After Vite's import analysis, which finds the dynamic imports to add
      // the CSS of lazily loaded chunks, and would find none once converted.
      generateBundle: {
        order: "post",
        async handler(outputOptions, bundle) {
          // @vitejs/plugin-legacy's SystemJS chunks are loaded with script
          // elements, which qiankun already runs in the sandbox.
          if (!opts.sandbox || outputOptions.format !== "es") return;
          for (const chunk of Object.values(bundle)) {
            if (chunk.type !== "chunk") continue;
            const result = await moduleRunnerTransform(
              chunk.code,
              chunk.map as Parameters<typeof moduleRunnerTransform>[1],
              chunk.fileName,
              chunk.code,
            );
            if (!result) continue;
            chunk.code = result.code;
            if (chunk.map && result.map) {
              chunk.map = Object.assign(chunk.map, result.map);
            }
          }
        },
      },
    },
    {
      name: "qiankun:html-transform",
      enforce: "post",
      configResolved(resolvedConfig) {
        config = resolvedConfig;
        if (config.base) {
          publicPath = `${publicPath}.replace(${new RegExp(
            `${config.base}$`,
          )}, "")`;
        }
      },
      transformIndexHtml: {
        // @vitejs/plugin-legacy removes the module script when
        // renderModernChunks is false, which it cannot do once the script
        // has been rewritten, so this must run after it whatever the plugin
        // order is.
        order: "post",
        handler(html: string) {
          // Written in ES5 because a legacy-only build must run in browsers
          // that only support ES5.
          let headPrefix = `
    <script>
      (function () {
        var nativeGlobal = Function("return this")();
        nativeGlobal.__QIANKUN_WINDOW__ = nativeGlobal.__QIANKUN_WINDOW__ || {};
        nativeGlobal.__QIANKUN_WINDOW__["${opts.name}"] = nativeGlobal.proxy || nativeGlobal;
      })();
    </script>
        `;
          const scripts = findElements(html, "script");
          const edits: HtmlEdit[] = [];
          const moduleTags = scripts.filter(
            (script) =>
              script.attrs.src !== undefined &&
              ((script.ancestorTagNames.includes("body") &&
                script.attrs.type === "module") ||
                (script.ancestorTagNames.includes("head") &&
                  script.attrs.crossorigin === "")),
          );
          const urlExpressions = moduleTags.map((script) =>
            toScriptUrlExpression(script.attrs.src!, publicPath),
          );
          const entryUrl = urlExpressions.at(-1);

          if (entryUrl !== undefined && opts.sandbox) {
            const runnerOptions = `{ sandbox: window, entryUrl: ${entryUrl}, devServerEndpoint: ${
              config.command === "serve"
                ? JSON.stringify(`${config.base}${sandboxRunnerEndpoint}`)
                : "null"
            } }`;
            // Run by qiankun like any other inline script, so `window` is the
            // sandbox's proxy here.
            headPrefix += `
    <script>
      window.${sandboxRunnerKey} = (${createSandboxRunner.toString()})(${runnerOptions});
    </script>
        `;
            moduleTags.forEach((script, index) => {
              const load = loadInSandbox(urlExpressions[index], sandboxRunner);
              edits.push(
                replaceElement(
                  script,
                  withoutAttrs(script.attrs, "src", "type"),
                  index < moduleTags.length - 1
                    ? `${load};`
                    : exposeLifecycles(load, opts.name),
                ),
              );
            });
          } else if (entryUrl !== undefined) {
            // The React refresh preamble is loaded with a dynamic import in
            // dev, so it is asynchronous unlike the module script it
            // replaces, and @vitejs/plugin-react throws when a component is
            // evaluated before it.
            const reactRefreshPreamble = `(Function("return this")().${reactRefreshPreamblesKey} || {})["${opts.name}"]`;
            const entryImport = `import(${entryUrl})`;
            moduleTags.forEach((script, index) => {
              edits.push(
                replaceElement(
                  script,
                  withoutAttrs(script.attrs, "src", "type"),
                  index < moduleTags.length - 1
                    ? `import(${urlExpressions[index]})`
                    : exposeLifecycles(
                        config.command === "serve"
                          ? `Promise.resolve(${reactRefreshPreamble}).then(function () { return ${entryImport}; })`
                          : entryImport,
                        opts.name,
                      ),
                ),
              );
            });
          } else {
            // @vitejs/plugin-legacy with renderModernChunks: false emits no
            // module script, so the lifecycles are taken from the SystemJS
            // entry instead.
            const legacyEntry = scripts.find(
              (script) =>
                script.attrs.id === "vite-legacy-entry" &&
                script.attrs["data-src"] !== undefined,
            );
            if (!legacyEntry) return;
            edits.push(
              replaceElement(
                legacyEntry,
                legacyEntry.attrs,
                exposeLifecycles(
                  `System.import(${toScriptUrlExpression(
                    legacyEntry.attrs["data-src"],
                    publicPath,
                  )})`,
                  opts.name,
                ),
              ),
            );
          }

          const headStart = headContentStart(html);
          edits.push({ start: headStart, end: headStart, text: headPrefix });
          return applyEdits(html, edits);
        },
      },
    },
  ];
}

function loadInSandbox(urlExpression: string, sandboxRunner: string) {
  return `${sandboxRunner}.enqueue(function () { return ${sandboxRunner}.load(${urlExpression}); })`;
}

function installReactRefreshInSandbox(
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

function toScriptUrlExpression(scriptSrc: string, publicPath: string) {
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

function exposeLifecycles(importExpression: string, appName: string) {
  return `
      (function () {
        var lifecycleNames = ["bootstrap", "mount", "unmount", "update"];
        var resolveLifecycleHooks = {};
        window["${appName}"] = {};
        lifecycleNames.forEach(function (lifecycleName) {
          var lifecycleHookPromise = new Promise(function (resolve) {
            resolveLifecycleHooks[lifecycleName] = resolve;
          });
          window["${appName}"][lifecycleName] = function () {
            var args = arguments;
            return lifecycleHookPromise.then(function (lifecycleHook) {
              return lifecycleHook.apply(null, args);
            });
          };
        });
        ${importExpression}.then(function (lifecycleHooks) {
          lifecycleNames.forEach(function (lifecycleName) {
            resolveLifecycleHooks[lifecycleName](lifecycleHooks[lifecycleName]);
          });
        });
      })();
    `;
}

function installReactRefresh(reactRefreshImportPath: string, appName: string) {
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

function isJavaScriptModule(filepath: string) {
  return [/\.[jt]sx?$/, /\.(c|m)?js?$/, /\.vue$/, /\.svelte$/].some((re) =>
    re.test(filepath),
  );
}

function isViteClient(filepath: string) {
  // Vite+ ships the Vite client under dist/vite/client instead.
  return /\/dist\/(vite\/)?client\/client\.mjs$/.test(filepath);
}

// qiankun records only the styles added through the patched appendChild /
// insertBefore and re-adds only those on remount, so styles the Vite client adds
// with insertAdjacentElement would be lost after switching apps.
function patchViteClientStyleInsertion(code: string) {
  return code.replace(
    /lastInsertedStyle\.insertAdjacentElement\((['"])afterend\1,\s*style\)/g,
    "document.head.insertBefore(style, lastInsertedStyle.nextSibling)",
  );
}

const reactRefreshPreamblesKey = "__QIANKUN_LITE_REACT_REFRESH_PREAMBLES__";
const sandboxRunnerKey = "__QIANKUN_LITE_SANDBOX_RUNNER__";
