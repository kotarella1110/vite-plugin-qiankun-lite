import { transformAsync } from "@babel/core";
import { type Cheerio, type Element, load } from "cheerio";
import type { PluginOption, ResolvedConfig } from "vite";
import plugin from "./babel-plugin-transform-global-variables";

type Options = {
  name: string;
  sandbox?: boolean;
};

export default function viteQiankun(opts: Options): PluginOption {
  let config: ResolvedConfig;
  const qiankunWindow = `__QIANKUN_WINDOW__["${opts.name}"]`;
  let publicPath = `(${qiankunWindow}.__INJECTED_PUBLIC_PATH_BY_QIANKUN__ || "")`;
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
            // biome-ignore lint/suspicious/noExplicitAny: <explanation>
            res.end = (...args: any[]) => {
              let [htmlStr, ...rest] = args;
              if (typeof htmlStr === "string") {
                const $ = load(htmlStr);
                moduleScriptToGeneralScript(
                  $($(`script[src=${config.base}@vite/client]`).get(0)),
                  publicPath,
                );
                const moduleScripts$ = $("script:not([src])[type=module]");
                moduleScripts$.each((_, moduleScript) => {
                  const moduleScript$ = $(moduleScript);
                  if (
                    moduleScript$
                      .text()
                      .includes(`${config.base}@react-refresh`)
                  ) {
                    reactRefreshModuleScriptToGeneralScript(
                      moduleScript$,
                      `${publicPath} + "${config.base}@react-refresh"`,
                      opts.name,
                    );
                  }
                });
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
      name: "qiankun:support-sandbox",
      enforce: "post",
      async transform(code, id) {
        const [filepath] = id.split("?");
        const jsExts = [/\.[jt]sx?$/, /\.(c|m)?js?$/, /\.vue$/, /\.svelte$/];
        // Vite < 5 names its helper modules without the .js extension.
        const isVite4HelperModule =
          /^\0vite\/(preload-helper|modulepreload-polyfill)$/.test(filepath);
        if (!isVite4HelperModule && !jsExts.some((reg) => reg.test(filepath)))
          return;

        const baseTransformOptions = {
          root: process.cwd(),
          filename: id,
          sourceFileName: filepath,
          sourceMaps: true,
        };

        if (!opts.sandbox) {
          const qiankunGlobalVariables = [
            "window.__INJECTED_PUBLIC_PATH_BY_QIANKUN__",
            "window.__POWERED_BY_QIANKUN__",
          ];
          if (
            !qiankunGlobalVariables.some((qiankunGlobalVariable) =>
              code.includes(qiankunGlobalVariable),
            )
          )
            return;

          const result = await transformAsync(code, {
            ...baseTransformOptions,
            plugins: [
              [
                plugin,
                {
                  replace: {
                    ...qiankunGlobalVariables.reduce(
                      (acc, qiankunGlobalVariable) => {
                        acc[qiankunGlobalVariable] =
                          qiankunGlobalVariable.replace(
                            "window",
                            qiankunWindow,
                          );
                        return acc;
                      },
                      {} as Record<string, string>,
                    ),
                  },
                },
              ],
            ],
          });

          if (result?.code) {
            return {
              code: result.code,
              map: result.map,
            };
          }

          return;
        }

        if (!/(document|window|globalThis|self)/g.test(code)) return;

        const sandboxedCode = isViteClient(filepath)
          ? patchViteClientStyleInsertion(code)
          : code;
        const result = await transformAsync(sandboxedCode, {
          ...baseTransformOptions,
          plugins: [
            [
              plugin,
              {
                replace: {
                  ...Object.keys(config.define ?? []).reduce(
                    (acc, key) => {
                      acc[key] = `${qiankunWindow}.${key}`;
                      return acc;
                    },
                    {} as Record<string, string>,
                  ),
                  window: qiankunWindow,
                },
                addWindowPrefix: true,
              },
            ],
          ],
        });

        if (result?.code) {
          return {
            code: result.code,
            map: result.map,
          };
        }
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
  } catch (error) {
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
