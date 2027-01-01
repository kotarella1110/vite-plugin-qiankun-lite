import { moduleRunnerTransform } from "vite";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createSandboxRunner } from "./sandbox-runner";

const origin = "http://sub.app";

const serve = async (modules: Record<string, string>) => {
  const runnableModules = new Map<string, string>();
  for (const [path, code] of Object.entries(modules)) {
    const result = await moduleRunnerTransform(code, null, path, code);
    runnableModules.set(`${origin}${path}`, result!.code);
  }
  const fetch = vi.fn(async (url: string) => {
    const code = runnableModules.get(url);
    return code === undefined
      ? new Response("", { status: 404 })
      : new Response(code);
  });
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("location", { href: `${origin}/` });
  return fetch;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const createRunner = (
  sandbox: Record<string, unknown> = {},
  devServerEndpoint: string | null = null,
) => createSandboxRunner({ sandbox, entryUrl: "/main.js", devServerEndpoint });

describe("createSandboxRunner", () => {
  it("runs modules with the sandbox as their global object", async () => {
    await serve({
      "/main.js": `
        window.written = "by window";
        globalThis.writtenThroughGlobalThis = true;
        export const title = document.title;
        export const globalsAreTheSandbox = window === globalThis && self === window;
        export const readsUndeclaredGlobal = sandboxOnly;
      `,
    });
    const sandbox: Record<string, unknown> = {
      document: { title: "sub app" },
      sandboxOnly: "from the sandbox",
    };

    const exports = await createRunner(sandbox).load("/main.js");

    expect(exports).toMatchObject({
      title: "sub app",
      globalsAreTheSandbox: true,
      readsUndeclaredGlobal: "from the sandbox",
    });
    expect(sandbox).toMatchObject({
      written: "by window",
      writtenThroughGlobalThis: true,
    });
    expect(globalThis).not.toHaveProperty("written");
  });

  it("links static imports with live bindings", async () => {
    await serve({
      "/main.js": `
        import { count, increment } from "./counter.js";
        increment();
        export const seen = count;
      `,
      "/counter.js": `
        export let count = 0;
        export function increment() { count++; }
      `,
    });

    const exports = await createRunner().load("/main.js");

    expect(exports.seen).toBe(1);
  });

  it("re-exports everything but the default export with export *", async () => {
    await serve({
      "/main.js": `export * from "./values.js";`,
      "/values.js": `export const value = 1; export default 2;`,
    });

    const exports = await createRunner().load("/main.js");

    expect(exports.value).toBe(1);
    expect(exports).not.toHaveProperty("default");
  });

  it("loads dynamic imports relative to the importing module", async () => {
    await serve({
      "/src/main.js": `export const load = () => import("./lazy.js");`,
      "/src/lazy.js": `export const lazy = true;`,
    });

    const exports = await createRunner().load("/src/main.js");
    const lazy = await (exports.load as () => Promise<unknown>)();

    expect(lazy).toMatchObject({ lazy: true });
  });

  it("evaluates a module once however many modules import it", async () => {
    const fetch = await serve({
      "/main.js": `
        import { a } from "./a.js";
        import { b } from "./b.js";
        export const same = a === b;
      `,
      "/a.js": `import { shared } from "./shared.js"; export const a = shared;`,
      "/b.js": `import { shared } from "./shared.js"; export const b = shared;`,
      "/shared.js": `export const shared = {};`,
    });

    const exports = await createRunner().load("/main.js");

    expect(exports.same).toBe(true);
    expect(
      fetch.mock.calls.filter(([url]) => url.endsWith("/shared.js")),
    ).toHaveLength(1);
  });

  it("resolves circular imports instead of waiting forever", async () => {
    await serve({
      "/main.js": `
        import { fromB } from "./b.js";
        import { fromC } from "./c.js";
        export const values = [fromB(), fromC()];
      `,
      "/b.js": `import { c } from "./c.js"; export const b = "b"; export const fromB = () => c;`,
      "/c.js": `import { b } from "./b.js"; export const c = "c"; export const fromC = () => b;`,
    });

    const exports = await createRunner().load("/main.js");

    expect(exports.values).toEqual(["c", "b"]);
  });

  it("fetches modules through the dev server's endpoint", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(")]}'\n__vite_ssr_exportName__('ok', () => true);"),
    );
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("location", { href: `${origin}/` });

    const exports = await createRunner(
      {},
      "/app/@qiankun-lite/sandbox-runner",
    ).load("/app/src/main.ts?t=1");

    expect(exports.ok).toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      `${origin}/app/@qiankun-lite/sandbox-runner?url=%2Fapp%2Fsrc%2Fmain.ts%3Ft%3D1`,
    );
  });

  it("rejects when a module cannot be fetched", async () => {
    await serve({ "/main.js": `import "./missing.js";` });

    await expect(createRunner().load("/main.js")).rejects.toThrow(
      `Failed to fetch ${origin}/missing.js: 404`,
    );
  });

  it("fetches the static imports of a module before evaluating it", async () => {
    const fetch = await serve({
      "/main.js": `import "./slow.js"; import "./next.js";`,
      "/slow.js": ``,
      "/next.js": ``,
    });
    const respond = fetch.getMockImplementation()!;
    let releaseSlow!: () => void;
    const slowReleased = new Promise<void>(
      (resolve) => (releaseSlow = resolve),
    );
    fetch.mockImplementation(async (url: string) => {
      if (url.endsWith("/slow.js")) await slowReleased;
      return respond(url);
    });

    const loaded = createRunner().load("/main.js");
    await vi.waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(`${origin}/next.js`),
    );
    releaseSlow();

    await expect(loaded).resolves.toBeDefined();
  });

  it("loads a module again after it failed", async () => {
    const fetch = await serve({ "/main.js": `export const ok = true;` });
    const respond = fetch.getMockImplementation()!;
    fetch.mockImplementationOnce(async () => new Response("", { status: 500 }));
    const runner = createRunner();

    await expect(runner.load("/main.js")).rejects.toThrow("500");
    fetch.mockImplementation(respond);

    await expect(runner.load("/main.js")).resolves.toMatchObject({ ok: true });
  });

  it("does not fetch modules of another origin", async () => {
    const fetch = await serve({});

    await expect(
      createRunner().load("https://cdn.example/module.js"),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("runs enqueued tasks one after another", async () => {
    await serve({});
    const runner = createRunner();
    const order: string[] = [];
    const first = runner.enqueue(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      order.push("first");
    });
    const second = runner.enqueue(async () => {
      order.push("second");
    });

    await Promise.all([first, second]);

    expect(order).toEqual(["first", "second"]);
  });

  it("keeps running enqueued tasks after one fails", async () => {
    await serve({});
    const runner = createRunner();
    const failed = runner.enqueue(async () => {
      throw new Error("failed");
    });

    await expect(failed).rejects.toThrow("failed");
    await expect(runner.enqueue(async () => "next")).resolves.toBe("next");
  });
});
