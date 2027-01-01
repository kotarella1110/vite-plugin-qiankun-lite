import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const sandboxProbeResults = {
  window: "written through window",
  globalThis: "written through globalThis",
  self: "written through self",
  defineProperty: "defined on window",
  dependency: "written by a dependency",
  lazyChunk: "written by a lazy chunk",
  lazyChunkCss: true,
};

test.describe("integration tests for micro frontend", () => {
  test("should mount react sub app", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto("/react");
    await expect(
      page.getByRole("heading", { name: "Vite + React" }),
    ).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test("should mount vue sub app", async ({ page }) => {
    await page.goto("/vue");
    await expect(
      page.getByRole("heading", { name: "Vite + Vue" }),
    ).toBeVisible();
  });

  test("should mount svelte sub app", async ({ page }) => {
    await page.goto("/svelte");
    await expect(
      page.getByRole("heading", { name: "Vite + Svelte" }),
    ).toBeVisible();
  });

  test("should let a sub app read the globals it writes", async ({ page }) => {
    await page.goto("/react");
    const probe = page.locator("[data-sandbox-probe]");
    await expect(probe).toHaveCount(1);
    expect(
      JSON.parse((await probe.getAttribute("data-sandbox-probe"))!),
    ).toEqual(sandboxProbeResults);
  });

  test("should keep sub app globals out of the main app's window", async ({
    page,
  }) => {
    test.skip(
      !process.env.VITE_SANDBOX,
      "sub apps write to the main app's window without the sandbox",
    );
    await page.goto("/react");
    await expect(page.locator("[data-sandbox-probe]")).toHaveCount(1);
    expect(
      await page.evaluate(() =>
        [
          "__SANDBOX_PROBE_WINDOW__",
          "__SANDBOX_PROBE_GLOBAL_THIS__",
          "__SANDBOX_PROBE_SELF__",
          "__SANDBOX_PROBE_DEFINE_PROPERTY__",
          "__SANDBOX_PROBE_DEPENDENCY__",
          "__SANDBOX_PROBE_LAZY_CHUNK__",
        ].filter((name) => name in window),
      ),
    ).toEqual([]);
  });

  test("should update a sub app with HMR and keep its state", async ({
    page,
    browserName,
  }) => {
    test.skip(process.env.E2E_MODE === "preview", "built sub apps have no HMR");
    test.skip(
      browserName !== "chromium",
      "edits a source file the other browsers' tests load at the same time",
    );
    const appFile = resolve("examples/react/src/App.tsx");
    const source = await readFile(appFile, "utf8");
    await page.goto("/react");
    await page.getByRole("button", { name: "count is 0" }).click();
    await page.evaluate(() => {
      (window as { beforeHmr?: boolean }).beforeHmr = true;
    });
    try {
      await writeFile(
        appFile,
        source.replace("save to test HMR", "save to test HMR, updated"),
      );
      await expect(page.getByText("save to test HMR, updated")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "count is 1" }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => (window as { beforeHmr?: boolean }).beforeHmr,
        ),
      ).toBe(true);
    } finally {
      await writeFile(appFile, source);
    }
  });

  test("should keep sub app styles after remounting", async ({ page }) => {
    test.skip(
      !process.env.VITE_SANDBOX,
      "sub app styles are added to the document head without the sandbox",
    );
    test.skip(
      process.env.E2E_MODE === "preview",
      "built sub apps load their styles with link elements",
    );
    const subAppStyles = page.locator("#sub-app style[data-vite-dev-id]");
    await page.goto("/react");
    await expect(
      page.getByRole("heading", { name: "Vite + React" }),
    ).toBeVisible();
    await expect.poll(() => subAppStyles.count()).toBeGreaterThan(1);
    const stylesCount = await subAppStyles.count();
    await page.getByRole("link", { name: "vue" }).click();
    await expect(
      page.getByRole("heading", { name: "Vite + Vue" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "react" }).click();
    await expect(
      page.getByRole("heading", { name: "Vite + React" }),
    ).toBeVisible();
    await expect(subAppStyles).toHaveCount(stylesCount);
  });

  test("should navigation and mount sub apps", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Vite + React" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "vue" }).click();
    await expect(
      page.getByRole("heading", { name: "Vite + Vue" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "svelte" }).click();
    await expect(
      page.getByRole("heading", { name: "Vite + Svelte" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "react" }).click();
    await expect(
      page.getByRole("heading", { name: "Vite + React" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "vue" }).click();
    await expect(
      page.getByRole("heading", { name: "Vite + Vue" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "svelte" }).click();
    await expect(
      page.getByRole("heading", { name: "Vite + Svelte" }),
    ).toBeVisible();
  });
});

const readTheDocsColor = "rgb(136, 136, 136)";

for (const styleIsolation of [
  "strictStyleIsolation",
  "experimentalStyleIsolation",
]) {
  test.describe(`with qiankun's ${styleIsolation}`, () => {
    test.skip(
      !process.env.VITE_SANDBOX,
      "the Vite client and the preload of lazy chunks add styles outside qiankun's sandbox",
    );
    for (const [app, heading] of [
      ["react", "Vite + React"],
      ["vue", "Vite + Vue"],
      ["svelte", "Vite + Svelte"],
    ]) {
      test(`should apply the ${app} sub app's styles`, async ({ page }) => {
        await page.goto(`/${app}?styleIsolation=${styleIsolation}`);
        await expect(
          page.getByRole("heading", { name: heading }),
        ).toBeVisible();
        await expect(page.locator(".read-the-docs")).toHaveCSS(
          "color",
          readTheDocsColor,
        );
      });
    }

    test("should keep the sub app's styles out of the main app", async ({
      page,
    }) => {
      await page.goto(`/react?styleIsolation=${styleIsolation}`);
      await expect(page.locator(".read-the-docs")).toHaveCSS(
        "color",
        readTheDocsColor,
      );
      const colorInTheMainApp = await page.evaluate(() => {
        const element = document.createElement("p");
        element.className = "read-the-docs";
        document.body.append(element);
        const { color } = getComputedStyle(element);
        element.remove();
        return color;
      });
      expect(colorInTheMainApp).not.toBe(readTheDocsColor);
    });

    test("should keep the sub app's styles after remounting", async ({
      page,
    }) => {
      await page.goto(`/react?styleIsolation=${styleIsolation}`);
      await expect(page.locator(".read-the-docs")).toHaveCSS(
        "color",
        readTheDocsColor,
      );
      await page.getByRole("link", { name: "vue" }).click();
      await expect(
        page.getByRole("heading", { name: "Vite + Vue" }),
      ).toBeVisible();
      await page.getByRole("link", { name: "react" }).click();
      await expect(page.locator(".read-the-docs")).toHaveCSS(
        "color",
        readTheDocsColor,
      );
    });

    test("should apply the styles of lazily loaded chunks", async ({
      page,
    }) => {
      await page.goto(`/react?styleIsolation=${styleIsolation}`);
      const probe = page.locator("[data-sandbox-probe]");
      await expect(probe).toHaveCount(1);
      expect(
        JSON.parse((await probe.getAttribute("data-sandbox-probe"))!),
      ).toMatchObject({ lazyChunkCss: true });
    });
  });
}
