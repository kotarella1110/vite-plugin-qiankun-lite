import { createContext, runInContext, runInNewContext } from "node:vm";
import { parse } from "acorn";
import { moduleRunnerTransform, type Plugin, type ResolvedConfig } from "vite";
import { describe, expect, it, vi } from "vite-plus/test";
import viteQiankun from ".";
import { findElements } from "./html";

const transformIndexHtml = (
  html: string,
  {
    sandbox = false,
    command = "build",
  }: { sandbox?: boolean; command?: ResolvedConfig["command"] } = {},
) => {
  const plugins = viteQiankun({ name: "sub-app", sandbox }) as Plugin[];
  const htmlTransform = plugins.find(
    (plugin) => plugin.name === "qiankun:html-transform",
  ) as unknown as {
    configResolved: (config: ResolvedConfig) => void;
    transformIndexHtml: { handler: (html: string) => string | undefined };
  };
  htmlTransform.configResolved({ base: "/", command } as ResolvedConfig);
  return htmlTransform.transformIndexHtml.handler(html);
};

const publicPath =
  '(__QIANKUN_WINDOW__["sub-app"].__INJECTED_PUBLIC_PATH_BY_QIANKUN__ || "").replace(/\\/$/, "")';

const moduleScripts = (html: string) =>
  findElements(html, "script").filter(
    (script) =>
      script.attrs.type === "module" || script.attrs.src !== undefined,
  );

const legacyEntryOf = (html: string) =>
  findElements(html, "script").find(
    (script) => script.attrs.id === "vite-legacy-entry",
  )!;

const inlineScripts = (html: string) => {
  return findElements(html, "script")
    .filter((script) => script.attrs.src === undefined)
    .map((script) => script.text);
};

describe("qiankun:html-transform", () => {
  describe("with a module entry", () => {
    const html = `<!doctype html><html><head>
      <script type="module" crossorigin src="/assets/vendor.js"></script>
      <script type="module" crossorigin src="/assets/index.js"></script>
    </head><body></body></html>`;

    it("imports the module scripts from the public path", () => {
      const transformed = transformIndexHtml(html) ?? "";
      expect(moduleScripts(transformed)).toHaveLength(0);
      expect(transformed).toContain(
        `import(${publicPath} + "/assets/vendor.js")`,
      );
      expect(transformed).toContain(
        `import(${publicPath} + "/assets/index.js")`,
      );
    });

    it("exposes the lifecycles of the last module script only", () => {
      const scripts = inlineScripts(transformIndexHtml(html) ?? "");
      const lifecycleScripts = scripts.filter((script) =>
        script.includes("lifecycleNames"),
      );
      expect(lifecycleScripts).toHaveLength(1);
      expect(lifecycleScripts[0]).toContain('"/assets/index.js"');
    });
  });

  describe("with a module entry and the sandbox", () => {
    const html = `<!doctype html><html><head>
      <script type="module" crossorigin src="/assets/vendor.js"></script>
      <script type="module" crossorigin src="/assets/index.js"></script>
    </head><body></body></html>`;

    // Runs the inline scripts the way import-html-entry does, inside
    // with(proxy), with a plain object standing in for qiankun's proxy.
    const runInQiankun = async (
      transformedHtml: string,
      modules: Record<string, string>,
    ) => {
      const runnableModules = new Map<string, string>();
      for (const [url, code] of Object.entries(modules)) {
        const result = await moduleRunnerTransform(code, null, url, code);
        runnableModules.set(url, result!.code);
      }
      const fetch = vi.fn(
        async (url: string) => new Response(runnableModules.get(url)),
      );
      const proxy: Record<string, any> = {
        order: [],
        __INJECTED_PUBLIC_PATH_BY_QIANKUN__: "http://sub.app/",
      };
      const context = createContext({
        fetch,
        URL,
        location: { href: "http://main.app/" },
        proxy,
      });
      for (const script of inlineScripts(transformedHtml)) {
        runInContext(
          `(function (window, self, globalThis) { with (window) { ${script} } })(proxy, proxy, proxy);`,
          context,
        );
      }
      return { proxy, fetch };
    };

    it("runs the module scripts in order in the sandbox and exposes the entry's lifecycles", async () => {
      const { proxy, fetch } = await runInQiankun(
        transformIndexHtml(html, { sandbox: true }) ?? "",
        {
          "http://sub.app/assets/vendor.js": `window.order.push("vendor");`,
          "http://sub.app/assets/index.js": `
            window.order.push("index");
            export async function mount(props) { return "mounted " + props.name; }
          `,
        },
      );

      expect(await proxy["sub-app"].mount({ name: "sub-app" })).toBe(
        "mounted sub-app",
      );
      expect(proxy.order).toEqual(["vendor", "index"]);
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([
        "http://sub.app/assets/vendor.js",
        "http://sub.app/assets/index.js",
      ]);
    });

    it("does not import the module scripts natively", () => {
      const transformed = transformIndexHtml(html, { sandbox: true }) ?? "";
      expect(moduleScripts(transformed)).toHaveLength(0);
      expect(transformed).not.toContain("import(");
    });

    it("fetches the modules through the dev server in dev", () => {
      expect(
        transformIndexHtml(html, { sandbox: true, command: "serve" }),
      ).toContain('devServerEndpoint: "/@qiankun-lite/sandbox-runner" })');
      expect(transformIndexHtml(html, { sandbox: true })).toContain(
        "devServerEndpoint: null })",
      );
    });
  });

  describe("with @vitejs/plugin-legacy and modern chunks", () => {
    const html = `<!doctype html><html><head>
      <script type="module" crossorigin src="/assets/index.js"></script>
    </head><body>
      <script nomodule crossorigin id="vite-legacy-entry" data-src="/assets/index-legacy.js">System.import(document.getElementById('vite-legacy-entry').getAttribute('data-src'))</script>
    </body></html>`;

    it("leaves the legacy entry to browsers without module support", () => {
      const legacyEntry = legacyEntryOf(transformIndexHtml(html) ?? "");
      expect(legacyEntry.attrs.nomodule).toBeDefined();
      expect(legacyEntry.attrs["data-src"]).toBe("/assets/index-legacy.js");
      expect(legacyEntry.text).not.toContain("lifecycleNames");
    });
  });

  describe("with @vitejs/plugin-legacy and renderModernChunks: false", () => {
    const html = `<!doctype html><html><head></head><body>
      <script crossorigin id="vite-legacy-polyfill" src="/assets/polyfills-legacy.js"></script>
      <script crossorigin id="vite-legacy-entry" data-src="/assets/index-legacy.js">System.import(document.getElementById('vite-legacy-entry').getAttribute('data-src'))</script>
    </body></html>`;

    it("keeps every inline script in ES5", () => {
      for (const script of inlineScripts(transformIndexHtml(html) ?? "")) {
        expect(() => parse(script, { ecmaVersion: 5 })).not.toThrow();
      }
    });

    it("exposes the lifecycles of the legacy entry loaded from the public path", async () => {
      const mount = vi.fn(async () => "mounted");
      const systemImport = vi.fn(async () => ({ mount }));
      const window: Record<string, Record<string, unknown>> = {};
      const context = {
        window,
        System: { import: systemImport },
        __QIANKUN_WINDOW__: {
          "sub-app": { __INJECTED_PUBLIC_PATH_BY_QIANKUN__: "http://sub.app/" },
        },
      };
      const legacyEntry = legacyEntryOf(transformIndexHtml(html) ?? "").text;
      runInNewContext(legacyEntry, context);

      const exposedMount = window["sub-app"].mount as (
        ...args: unknown[]
      ) => Promise<unknown>;
      expect(await exposedMount({ container: "container" })).toBe("mounted");
      expect(mount).toHaveBeenCalledWith({ container: "container" });
      expect(systemImport).toHaveBeenCalledWith(
        "http://sub.app/assets/index-legacy.js",
      );
    });

    it("keeps the qiankun window setup", () => {
      expect(transformIndexHtml(html)).toContain(
        'nativeGlobal.__QIANKUN_WINDOW__["sub-app"] = nativeGlobal.proxy || nativeGlobal;',
      );
    });
  });

  describe("without any entry script", () => {
    it("leaves the HTML as it is", () => {
      expect(
        transformIndexHtml("<!doctype html><html><head></head></html>"),
      ).toBeUndefined();
    });
  });
});
