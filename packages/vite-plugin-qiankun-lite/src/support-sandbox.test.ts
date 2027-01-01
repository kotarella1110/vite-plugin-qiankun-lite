import type { Plugin, ResolvedConfig } from "vite";
import { describe, expect, it } from "vite-plus/test";
import viteQiankun from ".";

const transform = async (
  id: string,
  sandbox: boolean,
  code = "document.head.appendChild(link);",
) => {
  const plugins = viteQiankun({ name: "sub-app", sandbox }) as Plugin[];
  const htmlTransform = plugins.find(
    (plugin) => plugin.name === "qiankun:html-transform",
  ) as unknown as { configResolved: (config: ResolvedConfig) => void };
  htmlTransform.configResolved({ base: "/", define: {} } as ResolvedConfig);
  const supportSandbox = plugins.find(
    (plugin) => plugin.name === "qiankun:support-sandbox",
  ) as unknown as {
    transform: (
      code: string,
      id: string,
    ) => Promise<{ code: string } | undefined>;
  };
  const result = await supportSandbox.transform(code, id);
  return result?.code;
};

describe("qiankun:support-sandbox", () => {
  it.each([
    "\0vite/preload-helper",
    "\0vite/preload-helper.js",
    "\0vite/modulepreload-polyfill",
    "\0vite/modulepreload-polyfill.js",
  ])("makes Vite's helper module %j use the sandboxed document", async (id) => {
    expect(await transform(id, true)).toContain(
      '__QIANKUN_WINDOW__["sub-app"].document.head.appendChild(link);',
    );
  });

  it("leaves Vite's helper modules as they are when the sandbox is disabled", async () => {
    expect(await transform("\0vite/preload-helper", false)).toBeUndefined();
  });

  it.each([
    "/node_modules/vite/dist/client/client.mjs",
    "/node_modules/@voidzero-dev/vite-plus-core/dist/vite/client/client.mjs",
  ])(
    "makes the Vite client %j add styles in a way qiankun restores on remount",
    async (id) => {
      const code = await transform(
        id,
        true,
        'const style = document.createElement("style");\nlastInsertedStyle.insertAdjacentElement("afterend", style);',
      );
      expect(code).toContain(
        "document.head.insertBefore(style, lastInsertedStyle.nextSibling);",
      );
      expect(code).not.toContain("insertAdjacentElement");
    },
  );

  it.each(["/src/main.ts", "/node_modules/vite/dist/node/client.mjs"])(
    "leaves how %j adds styles as it is",
    async (id) => {
      const code = await transform(
        id,
        true,
        'const style = document.createElement("style");\nlastInsertedStyle.insertAdjacentElement("afterend", style);',
      );
      expect(code).toContain(
        'lastInsertedStyle.insertAdjacentElement("afterend", style);',
      );
    },
  );
});
