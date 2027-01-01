export type SandboxRunner = {
  load(url: string): Promise<Record<string, unknown>>;
  enqueue<T>(task: () => Promise<T>): Promise<T>;
};

export type SandboxRunnerOptions = {
  sandbox: Record<string, unknown>;
  // Modules from this URL's origin are run in the sandbox; any other module,
  // such as one from a CDN, is not in the runner's format.
  entryUrl: string;
  // The dev server's endpoint that serves modules in the runner's format, or
  // null for builds, whose chunks are already in that format.
  devServerEndpoint: string | null;
};

// Makes the dev server's responses a syntax error when a page loads them with
// a script element, so that other sites cannot read the modules that way.
export const devServerResponsePrefix = ")]}'\n";

type ModuleRecord = {
  exports: Record<string, unknown>;
  importers: Set<string>;
  promise: Promise<Record<string, unknown>>;
};

// Inlined into the sub app's HTML with Function.prototype.toString, so it must
// not reference anything outside its own body, including the constant above.
export function createSandboxRunner({
  sandbox,
  entryUrl,
  devServerEndpoint,
}: SandboxRunnerOptions): SandboxRunner {
  const responsePrefix = ")]}'\n";
  const ownOrigin = new URL(entryUrl, location.href).origin;
  const records = new Map<string, ModuleRecord>();
  const sources = new Map<string, Promise<string>>();
  let queue: Promise<unknown> = Promise.resolve();

  function toFetchUrl(url: string) {
    if (!devServerEndpoint) return url;
    const moduleUrl = new URL(url);
    return `${moduleUrl.origin}${devServerEndpoint}?url=${encodeURIComponent(
      moduleUrl.pathname + moduleUrl.search,
    )}`;
  }

  function fetchSource(url: string): Promise<string> {
    let source = sources.get(url);
    if (source) return source;
    source = fetch(toFetchUrl(url))
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Failed to fetch ${url}: ${response.status}`);
        }
        return response.text();
      })
      .then((code) => {
        const runnable = code.startsWith(responsePrefix)
          ? code.slice(responsePrefix.length)
          : code;
        // Fetched now so that a chain of static imports is not fetched one
        // module after another while they are evaluated.
        const staticImportRE = /__vite_ssr_import__\("((?:[^"\\]|\\.)*)"/g;
        let match: RegExpExecArray | null;
        while ((match = staticImportRE.exec(runnable))) {
          const dependencyUrl = new URL(JSON.parse(`"${match[1]}"`), url);
          if (dependencyUrl.origin === ownOrigin) {
            fetchSource(dependencyUrl.href).catch(() => {});
          }
        }
        return runnable;
      });
    sources.set(url, source);
    source.catch(() => sources.delete(url));
    return source;
  }

  // Vite's ModuleRunner detects cycles the same way: a module that is still
  // being evaluated returns its partial exports to the modules it imports,
  // directly or not, instead of waiting for them and deadlocking.
  function isCircularImport(url: string, importer: string | null) {
    if (!importer) return false;
    const visited = new Set<string>();
    const stack = [importer];
    while (stack.length) {
      const current = stack.pop()!;
      if (current === url) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      const record = records.get(current);
      if (record) stack.push(...record.importers);
    }
    return false;
  }

  function evaluate(url: string, importer: string | null) {
    const existing = records.get(url);
    if (existing) {
      if (importer) existing.importers.add(importer);
      return isCircularImport(url, importer)
        ? Promise.resolve(existing.exports)
        : existing.promise;
    }
    const exports: Record<string, unknown> = Object.create(null);
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const importModule = (specifier: string) =>
      load(new URL(specifier, url).href, url);
    const exportAll = (source: Record<string, unknown>) => {
      for (const key in source) {
        if (key === "default" || key in exports) continue;
        Object.defineProperty(exports, key, {
          enumerable: true,
          configurable: true,
          get: () => source[key],
        });
      }
    };
    const exportName = (name: string, getter: () => unknown) => {
      Object.defineProperty(exports, name, {
        enumerable: true,
        configurable: true,
        get: getter,
      });
    };

    const record: ModuleRecord = {
      exports,
      importers: new Set(importer ? [importer] : []),
      promise: fetchSource(url)
        .then((code) => {
          // The same wrapper import-html-entry uses for classic scripts, so
          // the module sees qiankun's sandbox as its global scope. It takes
          // a line of its own, which the source maps of the modules leave
          // empty, so that the columns of the module's first line match too.
          // oxlint-disable-next-line no-eval -- `with` is only allowed in code evaluated as a classic script.
          const factory = (0, eval)(
            "(function (window, self, globalThis) { with (window) { return async function (__vite_ssr_exports__, __vite_ssr_import_meta__, __vite_ssr_import__, __vite_ssr_dynamic_import__, __vite_ssr_exportAll__, __vite_ssr_exportName__) { 'use strict';\n" +
              code +
              "\n}; } })\n//# sourceURL=" +
              url,
          );
          return factory
            .call(sandbox, sandbox, sandbox, sandbox)
            .call(
              undefined,
              exports,
              { url },
              importModule,
              importModule,
              exportAll,
              exportName,
            );
        })
        .then(
          () => exports,
          (error: unknown) => {
            // Lets a later import, such as a retry of React.lazy, try again.
            records.delete(url);
            sources.delete(url);
            throw error;
          },
        ),
    };
    records.set(url, record);
    return record.promise;
  }

  function load(url: string, importer: string | null = null) {
    const absoluteUrl = new URL(url, location.href);
    if (absoluteUrl.origin !== ownOrigin) {
      return import(/* @vite-ignore */ absoluteUrl.href);
    }
    return evaluate(absoluteUrl.href, importer);
  }

  return {
    load: (url) => load(url),
    enqueue: (task) => {
      const result = queue.then(task);
      queue = result.catch(() => {});
      return result;
    },
  };
}
