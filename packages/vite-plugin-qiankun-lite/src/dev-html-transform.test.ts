import type { Plugin, ResolvedConfig } from "vite";
import { describe, expect, it } from "vite-plus/test";
import viteQiankun from ".";
import { mount, runInQiankun, subAppUrl } from "./run-in-qiankun.test-helper";

// Rewrites html the way the dev server does: the plugin's transformIndexHtml
// hook sees the Vite client and React refresh preamble other plugins have
// injected, and the middleware rewrites them in the HTML the server sends.
const serveHtml = (
  html: unknown,
  { sandbox = false, base = "/" }: { sandbox?: boolean; base?: string } = {},
) => {
  const plugins = viteQiankun({ name: "sub-app", sandbox }) as Plugin[];
  const config = {
    base,
    command: "serve",
    isProduction: false,
  } as ResolvedConfig;
  const htmlTransform = plugins.find(
    (plugin) => plugin.name === "qiankun:html-transform",
  ) as unknown as {
    configResolved: (config: ResolvedConfig) => void;
    transformIndexHtml: { handler: (html: string) => string | undefined };
  };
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
  res.end(
    typeof html === "string"
      ? htmlTransform.transformIndexHtml.handler(html)
      : html,
  );
  return sent;
};

const devHtml = (base = "/") => `<!doctype html><html><head>
  <script type="module" src="${base}@vite/client"></script>
  <script type="module">import { injectIntoGlobalHook } from "${base}@react-refresh";
injectIntoGlobalHook(window);
window.$RefreshReg$ = () => {};
window.$RefreshSig$ = () => (type) => type;</script>
</head><body><div id="root"></div><script type="module" src="${base}src/main.tsx"></script></body></html>`;

describe("qiankun:vite-module-script-transform", () => {
  describe("without the sandbox", () => {
    it("imports the Vite client and the React refresh runtime from the public path before the app", async () => {
      const { proxy, nativeImport, nativeGlobal } = await runInQiankun(
        serveHtml(devHtml()) as string,
      );

      expect(await mount(proxy)).toBe(`mounted ${subAppUrl}/src/main.tsx`);
      expect(nativeImport.mock.calls.map(([url]) => url)).toEqual([
        `${subAppUrl}/@vite/client`,
        `${subAppUrl}/@react-refresh`,
        `${subAppUrl}/src/main.tsx`,
      ]);
      expect(nativeGlobal.__vite_plugin_react_preamble_installed__).toBe(true);
    });

    it("uses the base in the URLs", async () => {
      const { proxy, nativeImport } = await runInQiankun(
        serveHtml(devHtml("/app/"), { base: "/app/" }) as string,
        { publicPath: `${subAppUrl}/app/` },
      );
      await mount(proxy);

      expect(nativeImport.mock.calls.map(([url]) => url)).toEqual([
        `${subAppUrl}/app/@vite/client`,
        `${subAppUrl}/app/@react-refresh`,
        `${subAppUrl}/app/src/main.tsx`,
      ]);
    });
  });

  describe("with the sandbox", () => {
    const modules = {
      "/@vite/client": `window.loaded = ["client"];`,
      "/@react-refresh": `
        window.loaded.push("react-refresh");
        export default { injectIntoGlobalHook(window) { window.hooked = true; } };
      `,
      "/src/main.tsx": `
        window.loaded.push(window.__vite_plugin_react_preamble_installed__ ? "app after the preamble" : "app");
        export const mount = async () => "mounted";
      `,
    };

    it("runs the Vite client, the React refresh preamble and the app in the sandbox, in that order", async () => {
      const { proxy, fetch, nativeImport, nativeGlobal } = await runInQiankun(
        serveHtml(devHtml(), { sandbox: true }) as string,
        { modules },
      );

      expect(await mount(proxy)).toBe("mounted");
      expect(proxy.loaded).toEqual([
        "client",
        "react-refresh",
        "app after the preamble",
      ]);
      expect(proxy.hooked).toBe(true);
      expect(fetch).toHaveBeenCalledWith(
        `${subAppUrl}/@qiankun-lite/sandbox-runner?url=%2F%40vite%2Fclient`,
      );
      expect(nativeImport).not.toHaveBeenCalled();
      expect(nativeGlobal).not.toHaveProperty("loaded");
    });
  });

  it("leaves responses that are not strings as they are", () => {
    const body = Buffer.from("console.log(1)");
    expect(serveHtml(body)).toBe(body);
  });
});
