import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import type { Plugin, ResolvedConfig } from "vite";
import { describe, expect, it } from "vite-plus/test";
import viteQiankun from ".";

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

  it("leaves non JavaScript modules as they are", async () => {
    expect(
      await transform(false, "window.__POWERED_BY_QIANKUN__", "/src/style.css"),
    ).toBeUndefined();
  });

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
