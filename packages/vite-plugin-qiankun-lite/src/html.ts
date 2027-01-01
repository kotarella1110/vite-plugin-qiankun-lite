import { type DefaultTreeAdapterMap, parse } from "parse5";

type Node = DefaultTreeAdapterMap["node"];

export type HtmlElement = {
  tagName: string;
  attrs: Record<string, string>;
  text: string;
  ancestorTagNames: string[];
  start: number;
  end: number;
  startTagEnd: number;
};

// The HTML is edited by replacing the source text of the elements found here
// rather than by serializing a parsed tree, so everything else the HTML
// contains is kept byte for byte.
export function findElements(html: string, tagName: string): HtmlElement[] {
  const found: HtmlElement[] = [];
  const visit = (node: Node, ancestorTagNames: string[]) => {
    if ("tagName" in node && node.tagName === tagName) {
      const location = node.sourceCodeLocation;
      if (location?.startTag) {
        found.push({
          tagName: node.tagName,
          attrs: Object.fromEntries(
            node.attrs.map((attr) => [attr.name, attr.value]),
          ),
          text: node.childNodes
            .map((child) => ("value" in child ? child.value : ""))
            .join(""),
          ancestorTagNames,
          start: location.startOffset,
          end: location.endOffset,
          startTagEnd: location.startTag.endOffset,
        });
      }
    }
    if ("childNodes" in node) {
      const childAncestors =
        "tagName" in node
          ? [...ancestorTagNames, node.tagName]
          : ancestorTagNames;
      for (const child of node.childNodes) visit(child, childAncestors);
    }
  };
  visit(parse(html, { sourceCodeLocationInfo: true }), []);
  return found;
}

export type HtmlEdit = { start: number; end: number; text: string };

export function applyEdits(html: string, edits: HtmlEdit[]) {
  let result = html;
  // From the end, so that earlier offsets stay valid; an insertion goes
  // before an element replaced at the same offset.
  const fromTheEnd = [...edits].sort(
    (a, b) => b.start - a.start || b.end - a.end,
  );
  for (const edit of fromTheEnd) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  return result;
}

export function replaceElement(
  element: HtmlElement,
  attrs: Record<string, string>,
  text: string,
): HtmlEdit {
  const renderedAttrs = Object.entries(attrs)
    .map(
      ([name, value]) =>
        ` ${name}="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`,
    )
    .join("");
  return {
    start: element.start,
    end: element.end,
    text: `<${element.tagName}${renderedAttrs}>${text}</${element.tagName}>`,
  };
}

export function withoutAttrs(
  attrs: Record<string, string>,
  ...names: string[]
) {
  return Object.fromEntries(
    Object.entries(attrs).filter(([name]) => !names.includes(name)),
  );
}

// Where content is prepended to the head. Without a head tag, it goes where
// the parser would open the head, so that a doctype stays first.
export function headContentStart(html: string) {
  return (
    findElements(html, "head")[0]?.startTagEnd ??
    findElements(html, "html")[0]?.startTagEnd ??
    html.match(/^\s*<!doctype[^>]*>/i)?.[0].length ??
    0
  );
}
