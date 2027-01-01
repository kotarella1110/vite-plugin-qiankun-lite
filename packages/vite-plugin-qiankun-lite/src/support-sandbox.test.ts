import type { Plugin, ResolvedConfig } from "vite";
import { describe, expect, it } from "vitest";
import viteQiankun from ".";

const transform = async (id: string, sandbox: boolean) => {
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
  const result = await supportSandbox.transform(
    "document.head.appendChild(link);",
    id,
  );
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
});
