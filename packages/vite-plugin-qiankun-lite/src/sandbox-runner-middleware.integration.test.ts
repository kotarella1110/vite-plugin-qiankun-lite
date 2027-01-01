import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import viteQiankun from ".";
import { createSandboxRunner } from "./sandbox-runner";

let directory: string;
let root: string;
let server: ViteDevServer;
let port: number;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "qiankun-lite-endpoint-"));
  root = join(directory, "app");
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, "index.html"), "<!doctype html><html></html>");
  await writeFile(join(root, "src/main.js"), "export const main = true;");
  await writeFile(join(root, "src/data.json"), '{ "secret": "in the app" }');
  await writeFile(join(root, ".env"), "SECRET=in .env");
  await writeFile(join(directory, "outside.js"), "export const outside = 1;");
  server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    server: { port: 0, host: "127.0.0.1", ws: false },
    plugins: [viteQiankun({ name: "sub-app", sandbox: true })],
  });
  await server.listen();
  port = (server.httpServer!.address() as AddressInfo).port;
});

afterAll(async () => {
  await server?.close();
  await rm(directory, { recursive: true, force: true });
});

const get = (url: string, headers: Record<string, string> = {}) =>
  new Promise<{
    status: number;
    headers: Record<string, unknown>;
    body: string;
  }>((resolve, reject) => {
    request({ host: "127.0.0.1", port, path: url, headers }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () =>
        resolve({ status: res.statusCode!, headers: res.headers, body }),
      );
    })
      .on("error", reject)
      .end();
  });

const endpoint = (url: string) =>
  `/@qiankun-lite/sandbox-runner?url=${encodeURIComponent(url)}`;

describe("the sandbox runner's endpoint on Vite's dev server", () => {
  it("serves the app's modules to the runner", async () => {
    const response = await get(endpoint("/src/main.js"), {
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "empty",
    });
    expect(response.status).toBe(200);
    expect(response.body).toMatch(/^\)\]\}'\n/);
    expect(response.body).toContain('__vite_ssr_exportName__("main"');
  });

  it("is the endpoint the sandbox runner fetches modules from", async () => {
    const origin = `http://127.0.0.1:${port}`;
    vi.stubGlobal("location", { href: `${origin}/` });
    try {
      const exports = await createSandboxRunner({
        sandbox: {},
        entryUrl: `${origin}/src/main.js`,
        devServerEndpoint: "/@qiankun-lite/sandbox-runner",
      }).load(`${origin}/src/main.js?t=1767225600000`);
      expect(exports.main).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ["a file Vite denies", "/.env"],
    ["a file Vite denies as raw text", "/.env?raw"],
    ["a file outside the allowed directories", `/@fs${directory}/outside.js`],
    ["a path out of the root", "/../outside.js"],
  ])("does not serve %s", async (_, url) => {
    const response = await get(endpoint(url));
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.body).not.toMatch(/SECRET|outside = 1/);
  });

  it("does not serve script elements, which CORS does not cover", async () => {
    const response = await get(endpoint("/src/data.json"), {
      "sec-fetch-mode": "no-cors",
      "sec-fetch-dest": "script",
    });
    expect(response.status).toBe(403);
    expect(response.body).not.toContain("in the app");
  });

  it("lets Vite's CORS rules decide which origins can read the modules", async () => {
    const response = await get(endpoint("/src/main.js"), {
      origin: "http://evil.example",
    });
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("lets Vite refuse hosts it does not allow", async () => {
    const response = await get(endpoint("/src/main.js"), {
      host: "evil.example",
    });
    expect(response.status).toBe(403);
    expect(response.body).not.toContain("__vite_ssr_exportName__");
  });

  it.each([
    ["cannot be decoded", "/src/%E0%A4%A.js"],
    ["has a fragment", "/src/main.js#fragment"],
  ])("answers 400 for a URL that %s", async (_, url) => {
    expect((await get(endpoint(url))).status).toBe(400);
  });
});
