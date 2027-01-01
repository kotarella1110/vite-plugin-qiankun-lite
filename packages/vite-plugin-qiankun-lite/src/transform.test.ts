import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { build } from "vite";
import type { Plugin, ResolvedConfig } from "vite";
import { describe, expect, it, vi } from "vite-plus/test";
import viteQiankun from ".";
import { createSandboxRunner } from "./sandbox-runner";

type Hook = (...args: any[]) => any;

const pluginHook = (sandbox: boolean, pluginName: string, hookName: string) => {
  const plugins = viteQiankun({ name: "sub-app", sandbox }) as Plugin[];
  const htmlTransform = plugins.find(
    (plugin) => plugin.name === "qiankun:html-transform",
  ) as unknown as { configResolved: (config: ResolvedConfig) => void };
  htmlTransform.configResolved({ base: "/" } as ResolvedConfig);
  const plugin = plugins.find((plugin) => plugin.name === pluginName);
  return (plugin as unknown as Record<string, Hook>)[hookName];
};

describe("qiankun:expose-qiankun-globals", () => {
  const transform = (sandbox: boolean, code: string, id = "/src/main.ts") =>
    pluginHook(
      sandbox,
      "qiankun:expose-qiankun-globals",
      "transform",
    )(code, id);

  it("reads qiankun's globals from the window qiankun runs the app with", async () => {
    const result = await transform(
      false,
      "if (!window.__POWERED_BY_QIANKUN__) render(window.__INJECTED_PUBLIC_PATH_BY_QIANKUN__);",
    );
    expect(result.code).toContain(
      '!__QIANKUN_WINDOW__["sub-app"].__POWERED_BY_QIANKUN__',
    );
    expect(result.code).toContain(
      'render(__QIANKUN_WINDOW__["sub-app"].__INJECTED_PUBLIC_PATH_BY_QIANKUN__)',
    );
  });

  it.each([
    ["typeof", "typeof window.__POWERED_BY_QIANKUN__", "boolean"],
    ["optional chaining", "window?.__POWERED_BY_QIANKUN__", true],
    ["bracket notation", 'window["__POWERED_BY_QIANKUN__"]', true],
    [
      "an assignment",
      "(window.__INJECTED_PUBLIC_PATH_BY_QIANKUN__ = 'changed', __QIANKUN_WINDOW__['sub-app'].__INJECTED_PUBLIC_PATH_BY_QIANKUN__)",
      "changed",
    ],
  ])(
    "reads them from qiankun's window in %s",
    async (_, expression, expected) => {
      const result = await transform(
        false,
        `export const value = ${expression};`,
      );
      const qiankunWindow = {
        __POWERED_BY_QIANKUN__: true,
        __INJECTED_PUBLIC_PATH_BY_QIANKUN__: "http://sub.app/",
      };
      const value = runInNewContext(
        result.code.replace("export const value =", "value ="),
        { window: {}, __QIANKUN_WINDOW__: { "sub-app": qiankunWindow } },
      );
      expect(value).toEqual(expected);
    },
  );

  it.each([
    "/src/App.vue",
    "/src/App.svelte",
    "/src/main.mts",
    "/src/main.jsx",
    "/node_modules/.vite/deps/lib.js?v=1",
  ])("rewrites %s", async (id) => {
    const result = await transform(
      false,
      "export const value = window.__POWERED_BY_QIANKUN__;",
      id,
    );
    expect(result.code).toContain("__QIANKUN_WINDOW__");
  });

  it("leaves other values defined with Vite's define as they are", async () => {
    expect(
      await transform(false, "export const version = window.__APP_VERSION__;"),
    ).toBeUndefined();
  });

  it("leaves a window declared in the module as it is", async () => {
    const result = await transform(
      false,
      "export function isQiankun(window) { return window.__POWERED_BY_QIANKUN__; }",
    );
    expect(result.code).toContain("return window.__POWERED_BY_QIANKUN__;");
  });

  it("leaves modules that do not use qiankun's globals as they are", async () => {
    expect(await transform(false, "render(window.location);")).toBeUndefined();
  });

  it.each(["/src/style.css", "/src/data.j"])(
    "leaves %s as it is",
    async (id) => {
      expect(
        await transform(false, "window.__POWERED_BY_QIANKUN__", id),
      ).toBeUndefined();
    },
  );

  it("leaves modules as they are with the sandbox", async () => {
    expect(
      await transform(true, "if (!window.__POWERED_BY_QIANKUN__) render();"),
    ).toBeUndefined();
  });
});

describe("qiankun:sandbox-vite-client", () => {
  const code =
    'const style = document.createElement("style");\nlastInsertedStyle.insertAdjacentElement("afterend", style);';
  const transform = (sandbox: boolean, id: string) =>
    pluginHook(sandbox, "qiankun:sandbox-vite-client", "transform")(code, id);

  it.each([
    "/node_modules/vite/dist/client/client.mjs",
    "/node_modules/@voidzero-dev/vite-plus-core/dist/vite/client/client.mjs",
  ])(
    "makes the Vite client %j add styles in a way qiankun restores on remount",
    (id) => {
      const result = transform(true, id);
      expect(result.code).toContain(
        "document.head.insertBefore(style, lastInsertedStyle.nextSibling);",
      );
      expect(result.code).not.toContain("insertAdjacentElement");
    },
  );

  it.each(["/src/main.ts", "/node_modules/vite/dist/node/client.mjs"])(
    "leaves how %j adds styles as it is",
    (id) => {
      expect(transform(true, id)).toBeUndefined();
    },
  );

  it("leaves the Vite client as it is without the sandbox", () => {
    expect(
      transform(false, "/node_modules/vite/dist/client/client.mjs"),
    ).toBeUndefined();
  });
});

describe("qiankun:sandbox-runner-build", () => {
  const buildApp = async (sandbox: boolean) => {
    const root = await mkdtemp(join(tmpdir(), "qiankun-lite-build-"));
    await writeFile(
      join(root, "index.html"),
      '<!doctype html><html><body><script type="module" src="/main.js"></script></body></html>',
    );
    await writeFile(
      join(root, "main.js"),
      'import { a } from "./a.js"; export const lazy = () => import("./lazy.js"); export const b = a;',
    );
    await writeFile(join(root, "a.js"), "export const a = 1;");
    await writeFile(
      join(root, "lazy.js"),
      'import "./lazy.css"; export const lazy = true;',
    );
    await writeFile(join(root, "lazy.css"), ".lazy { color: red; }");
    try {
      const output = (await build({
        root,
        logLevel: "silent",
        configFile: false,
        build: { write: false },
        plugins: [viteQiankun({ name: "sub-app", sandbox })],
      })) as { output: { type: string; fileName: string; code?: string }[] };
      const chunks = output.output.filter((file) => file.type === "chunk");
      return {
        chunks,
        entry: chunks.find((chunk) => chunk.fileName.includes("index"))!.code!,
        lazyCss: output.output.find((file) => file.fileName.endsWith(".css"))!
          .fileName,
      };
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  };

  it("turns ES module chunks into the format the sandbox runner runs", async () => {
    const { entry } = await buildApp(true);
    expect(entry).toContain("__vite_ssr_dynamic_import__(");
    expect(entry).toContain('__vite_ssr_exportName__("b"');
    expect(entry).not.toMatch(/(^|[;}\s])(import|export)[\s{*]/);
  });

  it("emits chunks the sandbox runner can run", async () => {
    const { chunks } = await buildApp(true);
    const origin = "http://sub.app";
    vi.stubGlobal("location", { href: `${origin}/` });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const chunk = chunks.find(
          (chunk) => `${origin}/${chunk.fileName}` === url,
        );
        return chunk
          ? new Response(chunk.code)
          : new Response("", { status: 404 });
      }),
    );
    const entry = chunks.find((chunk) => chunk.fileName.includes("index"))!;
    try {
      const exports = await createSandboxRunner({
        sandbox: {},
        entryUrl: `/${entry.fileName}`,
        devServerEndpoint: null,
      }).load(`/${entry.fileName}`);

      expect(exports.b).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("still loads the CSS of lazily loaded chunks", async () => {
    const { entry, lazyCss } = await buildApp(true);
    expect(entry).toContain(lazyCss);
  });

  it("leaves chunks as they are without the sandbox", async () => {
    const { entry } = await buildApp(false);
    expect(entry).not.toContain("__vite_ssr_");
  });

  it("stops the browser from preloading chunks the runner fetches itself", () => {
    expect(
      pluginHook(true, "qiankun:sandbox-runner-build", "config")(),
    ).toEqual({ build: { modulePreload: false } });
    expect(
      pluginHook(false, "qiankun:sandbox-runner-build", "config")(),
    ).toBeUndefined();
  });
});
