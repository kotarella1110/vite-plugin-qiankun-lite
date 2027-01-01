import { expect, test } from "@playwright/test";

const sandboxProbeResults = {
  window: "written through window",
  globalThis: "written through globalThis",
  self: "written through self",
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
          "__SANDBOX_PROBE_DEPENDENCY__",
          "__SANDBOX_PROBE_LAZY_CHUNK__",
        ].filter((name) => name in window),
      ),
    ).toEqual([]);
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
