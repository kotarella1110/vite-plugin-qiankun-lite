import { type Connect, moduleRunnerTransform, type ViteDevServer } from "vite";
import { devServerResponsePrefix } from "./sandbox-runner";

export const sandboxRunnerEndpoint = "@qiankun-lite/sandbox-runner";

// Vite answers these errors of transformRequest without an error overlay.
const errorStatusCodes: Record<string, number> = {
  ERR_DENIED_ID: 403,
  ERR_LOAD_URL: 404,
  ERR_OPTIMIZE_DEPS_PROCESSING_ERROR: 504,
  ERR_OUTDATED_OPTIMIZED_DEP: 504,
  ERR_CLOSED_SERVER: 504,
};

export function createSandboxRunnerMiddleware(
  server: ViteDevServer,
): Connect.NextHandleFunction {
  const { base } = server.config;
  const endpoint = `${base}${sandboxRunnerEndpoint}?`;
  // One entry per module, so that HMR updates replace it.
  const runnableModules = new Map<string, { source: string; code: string }>();
  return async (req, res, next) => {
    if (!req.url?.startsWith(endpoint)) return next();
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    // Only the sandbox runner's fetch requests are answered; a script element
    // of another site would otherwise run the module outside of CORS.
    if (
      req.headers["sec-fetch-dest"] === "script" ||
      req.headers["sec-fetch-mode"] === "no-cors"
    ) {
      res.statusCode = 403;
      return res.end();
    }
    const url = new URLSearchParams(req.url.slice(endpoint.length)).get("url");
    // Vite refuses request URLs with a fragment, which the inner URL could
    // otherwise carry encoded.
    if (!url?.startsWith(base) || url.includes("#")) {
      res.statusCode = 400;
      return res.end();
    }
    let transformRequestUrl: string;
    try {
      transformRequestUrl = toTransformRequestUrl(`/${url.slice(base.length)}`);
    } catch {
      res.statusCode = 400;
      return res.end();
    }
    try {
      const result =
        await server.environments.client.transformRequest(transformRequestUrl);
      if (!result) {
        res.statusCode = 404;
        return res.end();
      }
      let runnable = runnableModules.get(transformRequestUrl);
      if (runnable?.source !== result.code) {
        const transformed = await moduleRunnerTransform(
          result.code,
          result.map,
          url,
          result.code,
        );
        runnable = {
          source: result.code,
          code: transformed
            ? withInlineSourceMap(
                transformed.code,
                transformed.map && withRunnerWrapperLine(transformed.map),
              )
            : result.code,
        };
        runnableModules.set(transformRequestUrl, runnable);
      }
      for (const [name, value] of Object.entries(
        server.config.server.headers ?? {},
      )) {
        if (value !== undefined) res.setHeader(name, value);
      }
      res.setHeader("Content-Type", "text/javascript");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(
        req.method === "HEAD" ? "" : devServerResponsePrefix + runnable.code,
      );
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      const statusCode = typeof code === "string" && errorStatusCodes[code];
      if (statusCode) {
        res.statusCode = statusCode;
        return res.end();
      }
      next(error);
    }
  };
}

// The same normalization Vite's transform middleware applies to the URLs the
// browser requests; Vite does not export it.
export function toTransformRequestUrl(url: string) {
  const normalized = decodeURI(url)
    .replace(/\bt=\d{13}&?\b/, "")
    .replace(/([?&])import=?(?:&|$)/, "$1")
    .replace(/[?&]$/, "")
    .replace("__x00__", "\0");
  return normalized.startsWith("/@id/") ? normalized.slice(5) : normalized;
}

// The sandbox runner evaluates a module after a line of its own.
export function withRunnerWrapperLine<T extends { mappings: string }>(map: T) {
  return Object.assign(map, { mappings: `;${map.mappings}` });
}

// Kept apart from "=" so that tools reading this file do not take it for the
// file's own source map comment.
const sourceMappingUrlComment = "//# sourceMappingURL";

function withInlineSourceMap(code: string, map: object | null) {
  if (!map) return code;
  const withoutSourceMap = code.replace(
    /\n\/\/# sourceMappingURL=[^\n]*\s*$/,
    "",
  );
  return `${withoutSourceMap}\n${sourceMappingUrlComment}=data:application/json;base64,${Buffer.from(
    JSON.stringify(map),
  ).toString("base64")}`;
}
