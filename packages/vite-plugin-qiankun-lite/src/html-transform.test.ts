import { parse } from "acorn";
import type { Plugin, ResolvedConfig } from "vite";
import { describe, expect, it } from "vite-plus/test";
import viteQiankun from ".";
import { findElements } from "./html";
import { mount, runInQiankun, subAppUrl } from "./run-in-qiankun.test-helper";

const transformIndexHtml = (
  html: string,
  {
    sandbox = false,
    command = "build",
    name = "sub-app",
  }: {
    sandbox?: boolean;
    command?: ResolvedConfig["command"];
    name?: string;
  } = {},
) => {
  const plugins = viteQiankun({ name, sandbox }) as Plugin[];
  const htmlTransform = plugins.find(
    (plugin) => plugin.name === "qiankun:html-transform",
  ) as unknown as {
    configResolved: (config: ResolvedConfig) => void;
    transformIndexHtml: { handler: (html: string) => string | undefined };
  };
  htmlTransform.configResolved({ base: "/", command } as ResolvedConfig);
  return htmlTransform.transformIndexHtml.handler(html);
};

describe("qiankun:html-transform", () => {
  describe("with a module entry", () => {
    const html = `<!doctype html><html><head>
      <script type="module" crossorigin src="/assets/vendor.js"></script>
      <script type="module" crossorigin src="/assets/index.js"></script>
    </head><body></body></html>`;

    it("imports the module scripts from the public path and exposes the entry's lifecycles", async () => {
      const { proxy, nativeImport } = await runInQiankun(
        transformIndexHtml(html)!,
      );

      expect(await mount(proxy)).toBe(`mounted ${subAppUrl}/assets/index.js`);
      expect(nativeImport.mock.calls.map(([url]) => url)).toEqual([
        `${subAppUrl}/assets/vendor.js`,
        `${subAppUrl}/assets/index.js`,
      ]);
    });

    it("rejects the lifecycles when the entry cannot be loaded", async () => {
      const { proxy } = await runInQiankun(
        transformIndexHtml(html.replace("/assets/index.js", "/missing.js"))!,
      );

      await expect(mount(proxy)).rejects.toThrow("Cannot load");
    });

    it("keeps the module scripts from running in browsers without module support", async () => {
      const { proxy, nativeImport } = await runInQiankun(
        transformIndexHtml(html)!,
        { moduleSupport: false },
      );

      expect(proxy).not.toHaveProperty("sub-app");
      expect(nativeImport).not.toHaveBeenCalled();
    });

    it("leaves classic scripts as they are", () => {
      const classic = `<script crossorigin src="https://cdn.example/lib.js"></script>`;
      expect(
        transformIndexHtml(html.replace("</head>", `${classic}</head>`)),
      ).toContain(classic);
    });
  });

  describe("with a module entry and the sandbox", () => {
    const html = `<!doctype html><html><head>
      <script type="module" crossorigin src="/assets/vendor.js"></script>
      <script type="module" crossorigin src="/assets/index.js"></script>
    </head><body></body></html>`;
    const modules = {
      "/assets/vendor.js": `window.order = ["vendor"];`,
      "/assets/index.js": `
        window.order.push("index");
        export async function mount(props) { return "mounted in " + props.container; }
      `,
    };

    it("runs the module scripts in order in the sandbox and exposes the entry's lifecycles", async () => {
      const { proxy, fetch, nativeImport } = await runInQiankun(
        transformIndexHtml(html, { sandbox: true })!,
        { modules },
      );

      expect(await mount(proxy)).toBe("mounted in container");
      expect(proxy.order).toEqual(["vendor", "index"]);
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([
        `${subAppUrl}/assets/vendor.js`,
        `${subAppUrl}/assets/index.js`,
      ]);
      expect(nativeImport).not.toHaveBeenCalled();
    });

    it("fetches the modules through the dev server in dev", async () => {
      const { proxy, fetch } = await runInQiankun(
        transformIndexHtml(html, { sandbox: true, command: "serve" })!,
        { modules },
      );

      expect(await mount(proxy)).toBe("mounted in container");
      expect(fetch).toHaveBeenCalledWith(
        `${subAppUrl}/@qiankun-lite/sandbox-runner?url=%2Fassets%2Fvendor.js`,
      );
    });

    it("keeps sub apps apart when they share a window", async () => {
      const proxy: Record<string, any> = {};
      for (const name of ["first-app", "second-app"]) {
        await runInQiankun(transformIndexHtml(html, { sandbox: true, name })!, {
          modules,
          proxy,
        });
      }

      expect(await mount(proxy, "first-app")).toBe("mounted in container");
      expect(await mount(proxy, "second-app")).toBe("mounted in container");
    });

    it("keeps the module scripts from running in browsers without module support", async () => {
      const { proxy, fetch } = await runInQiankun(
        transformIndexHtml(html, { sandbox: true })!,
        { moduleSupport: false, modules },
      );

      expect(proxy).not.toHaveProperty("sub-app");
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  describe("with @vitejs/plugin-legacy and modern chunks", () => {
    const html = `<!doctype html><html><head>
      <script type="module" crossorigin src="/assets/index.js"></script>
    </head><body>
      <script nomodule crossorigin id="vite-legacy-polyfill" src="/assets/polyfills-legacy.js"></script>
      <script nomodule crossorigin id="vite-legacy-entry" data-src="/assets/index-legacy.js">System.import(document.getElementById('vite-legacy-entry').getAttribute('data-src'))</script>
    </body></html>`;

    it.each([true, false])(
      "exposes the lifecycles of the modern entry in browsers with module support (sandbox: %s)",
      async (sandbox) => {
        const { proxy, systemImport } = await runInQiankun(
          transformIndexHtml(html, { sandbox })!,
          {
            modules: {
              "/assets/index.js": `export const mount = async () => "mounted ${subAppUrl}/assets/index.js";`,
            },
          },
        );

        expect(await mount(proxy)).toBe(`mounted ${subAppUrl}/assets/index.js`);
        expect(systemImport).not.toHaveBeenCalled();
      },
    );

    it.each([true, false])(
      "exposes the lifecycles of the legacy entry in browsers without module support (sandbox: %s)",
      async (sandbox) => {
        const { proxy } = await runInQiankun(
          transformIndexHtml(html, { sandbox })!,
          { moduleSupport: false },
        );

        expect(await mount(proxy)).toBe(
          `mounted ${subAppUrl}/assets/index-legacy.js`,
        );
      },
    );

    it("keeps the scripts legacy browsers run in ES5", () => {
      for (const script of findElements(
        transformIndexHtml(html, { sandbox: true })!,
        "script",
      )) {
        if (script.attrs.type === "module" || script.attrs.src) continue;
        expect(() => parse(script.text, { ecmaVersion: 5 })).not.toThrow();
      }
    });
  });

  describe("with @vitejs/plugin-legacy and renderModernChunks: false", () => {
    const html = `<!doctype html><html><head></head><body>
      <script crossorigin id="vite-legacy-polyfill" src="/assets/polyfills-legacy.js"></script>
      <script crossorigin id="vite-legacy-entry" data-src="/assets/index-legacy.js">System.import(document.getElementById('vite-legacy-entry').getAttribute('data-src'))</script>
    </body></html>`;

    it("keeps every inline script in ES5", () => {
      for (const script of findElements(transformIndexHtml(html)!, "script")) {
        if (script.attrs.src) continue;
        expect(() => parse(script.text, { ecmaVersion: 5 })).not.toThrow();
      }
    });

    it("exposes the lifecycles of the legacy entry loaded from the public path", async () => {
      const { proxy, systemImport } = await runInQiankun(
        transformIndexHtml(html)!,
      );

      expect(await mount(proxy)).toBe(
        `mounted ${subAppUrl}/assets/index-legacy.js`,
      );
      expect(systemImport).toHaveBeenCalledWith(
        `${subAppUrl}/assets/index-legacy.js`,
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
