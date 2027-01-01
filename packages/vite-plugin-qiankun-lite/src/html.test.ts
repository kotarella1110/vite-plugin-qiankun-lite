import { describe, expect, it } from "vite-plus/test";
import {
  applyEdits,
  findElements,
  headContentStart,
  replaceElement,
  withoutAttrs,
} from "./html";

describe("findElements", () => {
  it("finds the elements with their attributes, text and ancestors", () => {
    const html = `<!doctype html><html><head><script type="module" crossorigin src="/a.js"></script></head><body><script>inline()</script></body></html>`;
    expect(
      findElements(html, "script").map(({ attrs, text, ancestorTagNames }) => ({
        attrs,
        text,
        ancestorTagNames,
      })),
    ).toEqual([
      {
        attrs: { type: "module", crossorigin: "", src: "/a.js" },
        text: "",
        ancestorTagNames: ["html", "head"],
      },
      { attrs: {}, text: "inline()", ancestorTagNames: ["html", "body"] },
    ]);
  });

  it("locates the elements in the source", () => {
    const html = `<body>  <script src="/a.js"></script>  </body>`;
    const [script] = findElements(html, "script");
    expect(html.slice(script.start, script.end)).toBe(
      '<script src="/a.js"></script>',
    );
  });
});

describe("applyEdits", () => {
  it("keeps everything outside the edits as it is", () => {
    const html = `<!DOCTYPE html>\n<html lang='en'><!-- kept --><body data-x=1>\n  <script src="/a.js"></script>\n</body></html>`;
    const [script] = findElements(html, "script");
    expect(
      applyEdits(html, [
        replaceElement(script, withoutAttrs(script.attrs, "src"), "run()"),
      ]),
    ).toBe(
      `<!DOCTYPE html>\n<html lang='en'><!-- kept --><body data-x=1>\n  <script>run()</script>\n</body></html>`,
    );
  });

  it("inserts before an element replaced at the same offset", () => {
    const html = `<head><script src="/a.js"></script></head>`;
    const [script] = findElements(html, "script");
    const start = headContentStart(html);
    expect(
      applyEdits(html, [
        { start, end: start, text: "<script>first()</script>" },
        replaceElement(script, {}, "second()"),
      ]),
    ).toBe(`<head><script>first()</script><script>second()</script></head>`);
  });
});

describe("replaceElement", () => {
  it("escapes attribute values", () => {
    const html = `<script data-x='a "b" & c'></script>`;
    const [script] = findElements(html, "script");
    expect(replaceElement(script, script.attrs, "").text).toBe(
      '<script data-x="a &quot;b&quot; &amp; c"></script>',
    );
  });
});

describe("headContentStart", () => {
  it.each([
    ["<!doctype html><html><head lang=en></head></html>", 35],
    ["<!doctype html><html><body></body></html>", 21],
    ["<!doctype html><body></body>", 15],
    ["<body></body>", 0],
  ])("finds where the head's content starts in %j", (html, offset) => {
    expect(headContentStart(html)).toBe(offset);
  });
});
