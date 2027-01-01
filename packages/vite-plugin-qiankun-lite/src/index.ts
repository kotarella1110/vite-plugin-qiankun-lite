import { type Cheerio, type Element, load } from "cheerio";
import {
  moduleRunnerTransform,
  type PluginOption,
  type ResolvedConfig,
  transformWithOxc,
} from "vite";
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
                const $ = load(htmlStr);
                const viteClient$ = $(
                  $(`script[src=${config.base}@vite/client]`).get(0),
                );
                const reactRefreshModuleScripts$ = $(
                  "script:not([src])[type=module]",
                ).filter((_, moduleScript) =>
                  $(moduleScript)
                    .text()
                    .includes(`${config.base}@react-refresh`),
                );
                if (opts.sandbox) {
                  viteClient$.each((_, script) => {
                    loadInSandbox(
                      $(script),
                      `${publicPath} + "${config.base}@vite/client"`,
                      sandboxRunner,
                    );
                  });
                  reactRefreshModuleScripts$.each((_, script) => {
                    installReactRefreshInSandbox(
                      $(script),
                      `${publicPath} + "${config.base}@react-refresh"`,
                      sandboxRunner,
                    );
                  });
                } else {
                  moduleScriptToGeneralScript(viteClient$, publicPath);
                  reactRefreshModuleScripts$.each((_, script) => {
                    reactRefreshModuleScriptToGeneralScript(
                      $(script),
                      `${publicPath} + "${config.base}@react-refresh"`,
                      opts.name,
                    );
                  });
                }
                htmlStr = $.html();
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
          const $ = load(html);

          // Written in ES5 because a legacy-only build must run in browsers
          // that only support ES5.
          $("head").prepend(`
    <script>
      (function () {
        var nativeGlobal = Function("return this")();
        nativeGlobal.__QIANKUN_WINDOW__ = nativeGlobal.__QIANKUN_WINDOW__ || {};
        nativeGlobal.__QIANKUN_WINDOW__["${opts.name}"] = nativeGlobal.proxy || nativeGlobal;
      })();
    </script>
        `);

          const moduleTags = $(
            'body script[src][type=module], head script[src][crossorigin=""]',
          );
          if (moduleTags.length) {
            if (opts.sandbox) {
              // Run by qiankun like any other inline script, so `window` is
              // the sandbox's proxy here.
              const urlExpressions = moduleTags
                .map((_, moduleTag) =>
                  toScriptUrlExpression($(moduleTag).attr("src")!, publicPath),
                )
                .get();
              const runnerOptions = `{ sandbox: window, entryUrl: ${urlExpressions.at(-1)}, devServerEndpoint: ${
                config.command === "serve"
                  ? JSON.stringify(`${config.base}${sandboxRunnerEndpoint}`)
                  : "null"
              } }`;
              // Run by qiankun like any other inline script, so `window` is
              // the sandbox's proxy here. It follows the script that sets up
              // __QIANKUN_WINDOW__, which the entry URL is read from.
              $("head > script").first().after(`
    <script>
      window.${sandboxRunnerKey} = (${createSandboxRunner.toString()})(${runnerOptions});
    </script>
        `);
              moduleTags.each((index, moduleTag) => {
                const moduleTag$ = $(moduleTag);
                if (index < moduleTags.length - 1) {
                  loadInSandbox(
                    moduleTag$,
                    urlExpressions[index],
                    sandboxRunner,
                  );
                  return;
                }
                moduleTag$.removeAttr("src").removeAttr("type");
                exposeLifecycles(
                  moduleTag$,
                  loadInSandboxExpression(urlExpressions[index], sandboxRunner),
                  opts.name,
                );
              });
              return $.html();
            }

            moduleTags.each(
              (_, moduleTag) =>
                void moduleScriptToGeneralScript($(moduleTag), publicPath),
            );
            const script$ = moduleTags.last();
            const entryImport = script$.html() ?? "";
            // The React refresh preamble is loaded with a dynamic import in dev,
            // so it is asynchronous unlike the module script it replaces, and
            // @vitejs/plugin-react throws when a component is evaluated before it.
            const reactRefreshPreamble = `(Function("return this")().${reactRefreshPreamblesKey} || {})["${opts.name}"]`;
            exposeLifecycles(
              script$,
              config.command === "serve"
                ? `Promise.resolve(${reactRefreshPreamble}).then(function () { return ${entryImport}; })`
                : entryImport,
              opts.name,
            );
            return $.html();
          }

          // @vitejs/plugin-legacy with renderModernChunks: false emits no module
          // script, so the lifecycles are taken from the SystemJS entry instead.
          const legacyEntry$ = $("script#vite-legacy-entry[data-src]");
          const legacyEntrySrc = legacyEntry$.attr("data-src");
          if (!legacyEntrySrc) {
            return;
          }
          exposeLifecycles(
            legacyEntry$,
            `System.import(${toScriptUrlExpression(
              legacyEntrySrc,
              publicPath,
            )})`,
            opts.name,
          );
          return $.html();
        },
      },
    },
  ];
}

function loadInSandbox(
  script$: Cheerio<Element>,
  urlExpression: string,
  sandboxRunner: string,
) {
  script$
    .removeAttr("src")
    .removeAttr("type")
    .html(`${loadInSandboxExpression(urlExpression, sandboxRunner)};`);
  return script$;
}

function loadInSandboxExpression(urlExpression: string, sandboxRunner: string) {
  return `${sandboxRunner}.enqueue(function () { return ${sandboxRunner}.load(${urlExpression}); })`;
}

function installReactRefreshInSandbox(
  script$: Cheerio<Element>,
  reactRefreshUrlExpression: string,
  sandboxRunner: string,
) {
  script$.removeAttr("type").html(`
      ${sandboxRunner}.enqueue(function () {
        return ${sandboxRunner}.load(${reactRefreshUrlExpression}).then(function (module) {
          module.default.injectIntoGlobalHook(window);
          window.$RefreshReg$ = function () {};
          window.$RefreshSig$ = function () { return function (type) { return type; }; };
          window.__vite_plugin_react_preamble_installed__ = true;
        });
      });
  `);
  return script$;
}

function moduleScriptToGeneralScript(
  script$: Cheerio<Element>,
  publicPath: string,
) {
  const scriptSrc = script$.attr("src");
  if (!scriptSrc) return;
  script$
    .removeAttr("src")
    .removeAttr("type")
    .html(`import(${toScriptUrlExpression(scriptSrc, publicPath)})`);
  return script$;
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

function exposeLifecycles(
  script$: Cheerio<Element>,
  importExpression: string,
  appName: string,
) {
  script$.html(`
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
    `);
}

function reactRefreshModuleScriptToGeneralScript(
  script$: Cheerio<Element>,
  reactRefreshImportPath: string,
  appName: string,
) {
  script$.removeAttr("type").html(`
      ((window) => {
        window.${reactRefreshPreamblesKey} = window.${reactRefreshPreamblesKey} || {};
        window.${reactRefreshPreamblesKey}["${appName}"] = import(${reactRefreshImportPath}).then(({ default: RefreshRuntime }) => {
          RefreshRuntime.injectIntoGlobalHook(window);
          window.$RefreshReg$ = () => {};
          window.$RefreshSig$ = () => (type) => type;
          window.__vite_plugin_react_preamble_installed__ = true;
        });
      })(new Function("return this")());
  `);
  return script$;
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
