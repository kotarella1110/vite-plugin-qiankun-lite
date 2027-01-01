import type { ViteDevServer } from "vite";

import { describe, expect, it, vi } from "vite-plus/test";
import {
  createSandboxRunnerMiddleware,
  toTransformRequestUrl,
} from "./sandbox-runner-middleware";

describe("toTransformRequestUrl", () => {
  it.each([
    ["/src/main.ts", "/src/main.ts"],
    ["/src/App.tsx?t=1767225600000", "/src/App.tsx"],
    ["/src/App.css?t=1767225600000&lang.css", "/src/App.css?lang.css"],
    ["/src/assets/react.svg?import", "/src/assets/react.svg"],
    ["/@id/__x00__plugin-vue:export-helper", "\0plugin-vue:export-helper"],
    ["/@id/virtual-module", "virtual-module"],
    ["/src/with%20space.ts", "/src/with space.ts"],
  ])("turns %j into %j", (url, expected) => {
    expect(toTransformRequestUrl(url)).toBe(expected);
  });
});

describe("createSandboxRunnerMiddleware", () => {
  const request = async (
    url: string,
    transformRequest: (url: string) => Promise<unknown>,
    {
      base = "/",
      headers: requestHeaders = {},
      method = "GET",
      serverHeaders,
    }: {
      base?: string;
      headers?: Record<string, string>;
      method?: string;
      serverHeaders?: Record<string, string>;
    } = {},
  ) => {
    const server = {
      config: { base, server: { headers: serverHeaders } },
      environments: { client: { transformRequest: vi.fn(transformRequest) } },
    } as unknown as ViteDevServer;
    const middleware = createSandboxRunnerMiddleware(server) as (
      ...args: unknown[]
    ) => Promise<void>;
    const headers: Record<string, string> = {};
    const res = {
      statusCode: 200,
      setHeader: (name: string, value: string) => (headers[name] = value),
      end: vi.fn(),
    };
    const next = vi.fn();
    await middleware(
      { url, method, headers: requestHeaders } as never,
      res as never,
      next,
    );
    return {
      res,
      headers,
      next,
      transformRequest: server.environments.client.transformRequest,
    };
  };

  it("serves the module in the format the sandbox runner runs", async () => {
    const { res, headers, transformRequest } = await request(
      "/app/@qiankun-lite/sandbox-runner?url=%2Fapp%2Fsrc%2Fmain.ts%3Ft%3D1767225600000",
      async () => ({
        code: 'import { a } from "/app/src/a.ts"; export default a;',
        map: null,
      }),
      { base: "/app/", serverHeaders: { "X-From-Config": "applied" } },
    );
    expect(transformRequest).toHaveBeenCalledWith("/src/main.ts");
    expect(headers).toMatchObject({
      "Content-Type": "text/javascript",
      "X-Content-Type-Options": "nosniff",
      "X-From-Config": "applied",
    });
    const code = res.end.mock.calls[0][0] as string;
    expect(code.startsWith(")]}'\n")).toBe(true);
    expect(code).toContain('await __vite_ssr_import__("/app/src/a.ts"');
    expect(code).toContain("sourceMappingURL=data:application/json;base64,");
  });

  it("leaves other requests to Vite", async () => {
    const { next, transformRequest } = await request(
      "/src/main.ts",
      async () => ({}),
    );
    expect(next).toHaveBeenCalledWith();
    expect(transformRequest).not.toHaveBeenCalled();
  });

  it("rejects modules outside the base", async () => {
    const { res, transformRequest } = await request(
      "/app/@qiankun-lite/sandbox-runner?url=%2Fother%2Fmain.ts",
      async () => ({}),
      { base: "/app/" },
    );
    expect(res.statusCode).toBe(400);
    expect(transformRequest).not.toHaveBeenCalled();
  });

  it.each([
    ["Sec-Fetch-Dest: script", { "sec-fetch-dest": "script" }],
    ["Sec-Fetch-Mode: no-cors", { "sec-fetch-mode": "no-cors" }],
  ])(
    "refuses requests with %s, which script elements send",
    async (_, headers) => {
      const { res, transformRequest } = await request(
        "/@qiankun-lite/sandbox-runner?url=%2Fsrc%2Fmain.ts",
        async () => ({ code: "", map: null }),
        { headers },
      );
      expect(res.statusCode).toBe(403);
      expect(transformRequest).not.toHaveBeenCalled();
    },
  );

  it("leaves requests other than GET and HEAD to Vite", async () => {
    const { next, transformRequest } = await request(
      "/@qiankun-lite/sandbox-runner?url=%2Fsrc%2Fmain.ts",
      async () => ({}),
      { method: "POST" },
    );
    expect(next).toHaveBeenCalledWith();
    expect(transformRequest).not.toHaveBeenCalled();
  });

  it("answers 400 for a URL that cannot be decoded", async () => {
    const { res } = await request(
      "/@qiankun-lite/sandbox-runner?url=%2Fsrc%2F%25E0%25A4%25A.ts",
      async () => ({}),
    );
    expect(res.statusCode).toBe(400);
  });

  it("serves the updated module after the source changed", async () => {
    let source = "export const version = 1;";
    const server = {
      config: { base: "/", server: {} },
      environments: {
        client: { transformRequest: async () => ({ code: source, map: null }) },
      },
    } as unknown as ViteDevServer;
    const middleware = createSandboxRunnerMiddleware(server) as (
      ...args: unknown[]
    ) => Promise<void>;
    const serve = async (url: string) => {
      const res = { statusCode: 200, setHeader: () => {}, end: vi.fn() };
      await middleware(
        { url, method: "GET", headers: {} } as never,
        res as never,
        vi.fn(),
      );
      return res.end.mock.calls[0][0] as string;
    };

    expect(
      await serve(
        "/@qiankun-lite/sandbox-runner?url=%2Fv.ts%3Ft%3D1767225600000",
      ),
    ).toContain("1");
    source = "export const version = 2;";
    expect(
      await serve(
        "/@qiankun-lite/sandbox-runner?url=%2Fv.ts%3Ft%3D1767225600001",
      ),
    ).toContain("version = 2");
  });

  it.each([
    ["ERR_DENIED_ID", 403],
    ["ERR_LOAD_URL", 404],
  ])(
    "answers %s like Vite does, without the error",
    async (code, statusCode) => {
      const { res, next } = await request(
        "/@qiankun-lite/sandbox-runner?url=%2F.env",
        async () => {
          throw Object.assign(new Error("Denied ID /Users/someone/.env"), {
            code,
          });
        },
      );
      expect(res.statusCode).toBe(statusCode);
      expect(next).not.toHaveBeenCalled();
    },
  );

  it("answers 404 when Vite cannot transform the module", async () => {
    const { res } = await request(
      "/@qiankun-lite/sandbox-runner?url=%2Fmissing.ts",
      async () => null,
    );
    expect(res.statusCode).toBe(404);
  });

  it("answers 504 while the dependencies are being optimized again", async () => {
    const { res, next } = await request(
      "/@qiankun-lite/sandbox-runner?url=%2Fnode_modules%2F.vite%2Fdeps%2Freact.js",
      async () => {
        throw Object.assign(new Error("outdated"), {
          code: "ERR_OUTDATED_OPTIMIZED_DEP",
        });
      },
    );
    expect(res.statusCode).toBe(504);
    expect(next).not.toHaveBeenCalled();
  });

  it("passes other errors to Vite", async () => {
    const error = new Error("transform failed");
    const { next } = await request(
      "/@qiankun-lite/sandbox-runner?url=%2Fsrc%2Fmain.ts",
      async () => {
        throw error;
      },
    );
    expect(next).toHaveBeenCalledWith(error);
  });
});
