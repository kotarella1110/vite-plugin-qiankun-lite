import { load } from "cheerio";
import type { Plugin, ResolvedConfig } from "vite";
import { describe, expect, it } from "vite-plus/test";
import viteQiankun from ".";

// Serves html through the middleware that rewrites the HTML the dev server
// sends, the way Vite's index.html middleware would.
const serveHtml = (
  html: unknown,
  { sandbox = false, base = "/" }: { sandbox?: boolean; base?: string } = {},
) => {
  const plugins = viteQiankun({ name: "sub-app", sandbox }) as Plugin[];
  const config = { base, isProduction: false } as ResolvedConfig;
  const htmlTransform = plugins.find(
    (plugin) => plugin.name === "qiankun:html-transform",
  ) as unknown as { configResolved: (config: ResolvedConfig) => void };
  htmlTransform.configResolved(config);
  const middlewares: ((
    req: unknown,
    res: unknown,
    next: () => void,
  ) => void)[] = [];
  const server = { middlewares: { use: (fn: never) => middlewares.push(fn) } };
  const moduleScriptTransform = plugins.find(
    (plugin) => plugin.name === "qiankun:vite-module-script-transform",
  ) as unknown as { configureServer: (server: unknown) => () => void };
  moduleScriptTransform.configureServer(server)();
  let sent: unknown;
  const res = { end: (body: unknown) => (sent = body) };
  middlewares[0]({}, res, () => {});
  res.end(html);
  return sent as any;
};

const html = `<!doctype html><html><head>
  <script type="module" src="/@vite/client"></script>
  <script type="module">import { injectIntoGlobalHook } from "/@react-refresh";
injectIntoGlobalHook(window);
window.$RefreshReg$ = () => {};
window.$RefreshSig$ = () => (type) => type;</script>
</head><body><div id="root"></div></body></html>`;

const publicPath =
  '(__QIANKUN_WINDOW__["sub-app"].__INJECTED_PUBLIC_PATH_BY_QIANKUN__ || "").replace(/\\/$/, "")';

const scripts = (served: string) => {
  const $ = load(served);
  return $("script")
    .map((_, script) => ({
      type: $(script).attr("type"),
      src: $(script).attr("src"),
      text: $(script).text(),
    }))
    .get();
};

describe("qiankun:vite-module-script-transform", () => {
  describe("without the sandbox", () => {
    it("imports the Vite client from the public path", () => {
      const [viteClient] = scripts(serveHtml(html));
      expect(viteClient).toEqual({
        type: undefined,
        src: undefined,
        text: `import(${publicPath} + "/@vite/client")`,
      });
    });

    it("installs the React refresh preamble for the app with a dynamic import", () => {
      const [, preamble] = scripts(serveHtml(html));
      expect(preamble.type).toBeUndefined();
      expect(preamble.text).toContain(
        `window.__QIANKUN_LITE_REACT_REFRESH_PREAMBLES__["sub-app"] = import(${publicPath} + "/@react-refresh")`,
      );
    });

    it("uses the base in the URLs", () => {
      const [viteClient, preamble] = scripts(
        serveHtml(html.replace(/"\/@/g, '"/app/@'), { base: "/app/" }),
      );
      expect(viteClient.text).toContain('+ "/app/@vite/client")');
      expect(preamble.text).toContain('+ "/app/@react-refresh")');
    });
  });

  describe("with the sandbox", () => {
    it("loads the Vite client with the sandbox runner", () => {
      const [viteClient] = scripts(serveHtml(html, { sandbox: true }));
      expect(viteClient).toEqual({
        type: undefined,
        src: undefined,
        text: `window.__QIANKUN_LITE_SANDBOX_RUNNER__.enqueue(function () { return window.__QIANKUN_LITE_SANDBOX_RUNNER__.load(${publicPath} + "/@vite/client"); });`,
      });
    });

    it("installs the React refresh preamble in the sandbox before the app loads", () => {
      const [, preamble] = scripts(serveHtml(html, { sandbox: true }));
      expect(preamble.type).toBeUndefined();
      expect(preamble.text).toContain(
        `window.__QIANKUN_LITE_SANDBOX_RUNNER__.enqueue(function () {
        return window.__QIANKUN_LITE_SANDBOX_RUNNER__.load(${publicPath} + "/@react-refresh")`,
      );
      expect(preamble.text).toContain(
        "window.__vite_plugin_react_preamble_installed__ = true;",
      );
    });
  });

  it("leaves responses that are not strings as they are", () => {
    const body = Buffer.from("console.log(1)");
    expect(serveHtml(body)).toBe(body);
  });
});
