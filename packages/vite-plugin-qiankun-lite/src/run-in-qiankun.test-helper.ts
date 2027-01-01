import { createContext, runInContext } from "node:vm";
import { moduleRunnerTransform } from "vite";
import { type Mock, vi } from "vite-plus/test";
import { findElements } from "./html";

export const subAppUrl = "http://sub.app";

// Runs the inline scripts the way import-html-entry does: inside
// with (proxy), with a plain object standing in for qiankun's proxy, skipping
// module scripts in browsers without module support and nomodule scripts in
// the others. Native dynamic imports and SystemJS are stubbed.
type QiankunRun = {
  proxy: Record<string, any>;
  fetch: Mock<(url: string) => Promise<Response>>;
  nativeImport: Mock<(url: string) => Promise<unknown>>;
  systemImport: Mock<(url: string) => Promise<unknown>>;
  nativeGlobal: Record<string, any>;
};

export const runInQiankun = async (
  html: string,
  {
    moduleSupport = true,
    modules = {},
    proxy = {},
    publicPath = `${subAppUrl}/`,
  }: {
    publicPath?: string;
    moduleSupport?: boolean;
    modules?: Record<string, string>;
    proxy?: Record<string, any>;
  } = {},
): Promise<QiankunRun> => {
  const runnableModules = new Map<string, string>();
  for (const [path, code] of Object.entries(modules)) {
    const result = await moduleRunnerTransform(code, null, path, code);
    runnableModules.set(`${subAppUrl}${path}`, result!.code);
  }
  const devServerEndpoint = `${subAppUrl}/@qiankun-lite/sandbox-runner?url=`;
  const fetch = vi.fn(async (url: string) => {
    const fromDevServer = url.startsWith(devServerEndpoint);
    const code = runnableModules.get(
      fromDevServer
        ? `${subAppUrl}${decodeURIComponent(url.slice(devServerEndpoint.length))}`
        : url,
    );
    if (code === undefined) return new Response("", { status: 404 });
    return new Response(fromDevServer ? `)]}'\n${code}` : code);
  });
  const nativeImport = vi.fn(async (url: string) => {
    if (url.endsWith("/missing.js")) throw new Error(`Cannot load ${url}`);
    return {
      default: { injectIntoGlobalHook: vi.fn() },
      mount: async () => `mounted ${url}`,
    };
  });
  const systemImport = vi.fn(async (url: string) => ({
    mount: async () => `mounted ${url}`,
  }));
  Object.assign(proxy, {
    __INJECTED_PUBLIC_PATH_BY_QIANKUN__: publicPath,
  });
  const context = createContext({
    fetch,
    URL,
    location: { href: "http://main.app/" },
    proxy,
    nativeImport,
    System: { import: systemImport },
  });
  for (const script of findElements(html, "script")) {
    if (script.attrs.src !== undefined) continue;
    const isModule = script.attrs.type === "module";
    const isNoModule = script.attrs.nomodule !== undefined;
    if ((isModule && !moduleSupport) || (isNoModule && moduleSupport)) {
      continue;
    }
    runInContext(
      `(function (window, self, globalThis) { with (window) { ${script.text.replace(/(?<![.\w])import\(/g, "nativeImport(")} } })(proxy, proxy, proxy);`,
      context,
    );
  }
  const nativeGlobal = runInContext("this", context) as Record<string, any>;
  return { proxy, fetch, nativeImport, systemImport, nativeGlobal };
};

export const mount = (proxy: Record<string, any>, name = "sub-app") =>
  proxy[name].mount({ container: "container" }) as Promise<unknown>;
