import { runInNewContext } from "node:vm";
import { parse } from "acorn";
import { load } from "cheerio";
import type { Plugin, ResolvedConfig } from "vite";
import { describe, expect, it, vi } from "vite-plus/test";
import viteQiankun from ".";

const transformIndexHtml = (html: string) => {
  const plugins = viteQiankun({ name: "sub-app" }) as Plugin[];
  const htmlTransform = plugins.find(
    (plugin) => plugin.name === "qiankun:html-transform",
  ) as unknown as {
    configResolved: (config: ResolvedConfig) => void;
    transformIndexHtml: { handler: (html: string) => string | undefined };
  };
  htmlTransform.configResolved({ base: "/" } as ResolvedConfig);
  return htmlTransform.transformIndexHtml.handler(html);
};

const publicPath =
  '(__QIANKUN_WINDOW__["sub-app"].__INJECTED_PUBLIC_PATH_BY_QIANKUN__ || "").replace(/\\/$/, "")';

const inlineScripts = (html: string) => {
  const $ = load(html);
  return $("script:not([src])")
    .map((_, script) => $(script).text())
    .get();
};

describe("qiankun:html-transform", () => {
  describe("with a module entry", () => {
    const html = `<!doctype html><html><head>
      <script type="module" crossorigin src="/assets/vendor.js"></script>
      <script type="module" crossorigin src="/assets/index.js"></script>
    </head><body></body></html>`;

    it("imports the module scripts from the public path", () => {
      const $ = load(transformIndexHtml(html) ?? "");
      expect($("script[type=module], script[src]")).toHaveLength(0);
      expect($.html()).toContain(`import(${publicPath} + "/assets/vendor.js")`);
      expect($.html()).toContain(`import(${publicPath} + "/assets/index.js")`);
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

  describe("with @vitejs/plugin-legacy and modern chunks", () => {
    const html = `<!doctype html><html><head>
      <script type="module" crossorigin src="/assets/index.js"></script>
    </head><body>
      <script nomodule crossorigin id="vite-legacy-entry" data-src="/assets/index-legacy.js">System.import(document.getElementById('vite-legacy-entry').getAttribute('data-src'))</script>
    </body></html>`;

    it("leaves the legacy entry to browsers without module support", () => {
      const $ = load(transformIndexHtml(html) ?? "");
      const legacyEntry$ = $("#vite-legacy-entry");
      expect(legacyEntry$.attr("nomodule")).toBeDefined();
      expect(legacyEntry$.attr("data-src")).toBe("/assets/index-legacy.js");
      expect(legacyEntry$.text()).not.toContain("lifecycleNames");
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
      const legacyEntry = load(transformIndexHtml(html) ?? "")(
        "#vite-legacy-entry",
      ).text();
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
