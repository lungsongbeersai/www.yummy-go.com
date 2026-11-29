import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { is } from "css-select";
import { Element } from "domhandler";
import { transform as compileCss } from "lightningcss";
import postcss, { type AtRule, type Container, type Node, type Plugin } from "postcss";
import selectorParser from "postcss-selector-parser";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const plugin = (name: string) => (require(`../../scripts/postcss-legacy-webview-${name}.cjs`) as () => Plugin)();
const { createSelectorCompiler } = require("../../scripts/legacy-selectors.cjs") as {
  createSelectorCompiler: (parser: typeof selectorParser) => { specificity: (selector: selectorParser.Selector) => number[] };
};
const { specificity } = createSelectorCompiler(selectorParser);

interface Capabilities {
  layers: boolean;
  colors: boolean;
  transforms: boolean;
  viewport: boolean;
  overflowClip: boolean;
  width: number;
  height: number;
  pointer: "fine" | "none";
  media: "screen" | "print";
}
const IOS_15: Capabilities = { layers: false, colors: false, transforms: true, viewport: false, overflowClip: false, width: 768, height: 1024, pointer: "fine", media: "screen" };

function element(name: string, attributes: Record<string, string> = {}, children: Element[] = []) {
  const node = new Element(name, attributes, children);
  children.forEach((child, index) => {
    child.parent = node;
    child.prev = children[index - 1] ?? null;
    child.next = children[index + 1] ?? null;
  });
  return node;
}

function mediaMatches(query: string, env: Capabilities): boolean {
  return query.split(",").some(branch => {
    const text = branch.trim();
    if (text.startsWith("not ")) return !mediaMatches(text.slice(4), env);
    return text.replace(/^only /, "").split(/\s+and\s+/).every(part => {
      if (["all", "screen", "print"].includes(part)) return part === "all" || part === env.media;
      const size = /^\((min-|max-)?(width|height):\s*([\d.]+)(px|em|rem)\)$/.exec(part);
      if (size) {
        const limit = Number(size[3]) * (size[4] === "px" ? 1 : 16);
        const actual = env[size[2] as "width" | "height"];
        return size[1] === "min-" ? actual >= limit : size[1] === "max-" ? actual <= limit : actual === limit;
      }
      const pointer = /^\(pointer:\s*(fine|none)\)$/.exec(part);
      if (pointer) return pointer[1] === env.pointer;
      throw new Error(`Fixture received non-CSS3 media syntax: ${part}`);
    });
  });
}

function active(container: Container, env: Capabilities) {
  const parents: Node[] = [];
  for (let parent: Node | undefined = container; parent; parent = parent.parent) {
    parents.push(parent);
  }
  for (const parent of parents.reverse()) {
    if (parent.type !== "atrule") continue;
    const rule = parent as AtRule;
    if (/keyframes$/.test(rule.name)) return false;
    if (rule.name === "layer" && !env.layers) return false;
    if (rule.name === "media" && !mediaMatches(rule.params, env)) return false;
    if (rule.name !== "supports") continue;
    if (rule.params === "not (color: revert-layer)") { if (env.layers) return false; }
    else if (rule.params === "not selector(:where(*))") return false;
    else if (rule.params === "not (height: 100dvh)") { if (env.viewport) return false; }
    else if (rule.params === "not (overflow: clip)") { if (env.overflowClip) return false; }
    else if (rule.params.startsWith("not ((translate:")) { if (env.transforms) return false; }
    else if (rule.params.includes("color-mix")) {
      if (rule.params.startsWith("not ") ? env.colors : !env.colors) return false;
    } else throw new Error(`Unhandled fixture support query: ${rule.params}`);
  }
  return true;
}

function winner(root: Container, target: Element, property: string, env = IOS_15) {
  let result: { value: string; cascadePriority: number[] } | undefined;
  root.walkDecls(property, declaration => {
    const rule = declaration.parent;
    if (rule?.type !== "rule" || !active(rule, env)) return;
    for (const selector of selectorParser().astSync(rule.selector).nodes) {
      let pseudoElement = false;
      selector.walkPseudos(node => { if (node.value.startsWith("::")) pseudoElement = true; });
      if (pseudoElement || !is(target, selector.toString())) continue;
      let layer = -1;
      for (let parent: Node | undefined = rule.parent; parent; parent = parent.parent) {
        if (parent.type === "atrule" && (parent as AtRule).name === "layer") {
          layer = ["yummy-legacy-properties", "properties", "theme", "base", "components", "utilities"].indexOf((parent as AtRule).params);
          break;
        }
      }
      const layerPriority = layer < 0 ? (declaration.important ? 0 : 100) : declaration.important ? 100 - layer : layer;
      const cascadePriority = [Number(Boolean(declaration.important)), layerPriority, ...specificity(selector)];
      const order = result ? cascadePriority.map((value, index) => value - result!.cascadePriority[index]).find(value => value !== 0) ?? 0 : 1;
      if (order >= 0) result = { value: declaration.value, cascadePriority };
    }
  });
  return result?.value.trim();
}

async function compile(input: string, from?: string) {
  return postcss([plugin("opacity"), plugin("geometry"), plugin("layers"), plugin("83")]).process(input, { from });
}

describe("native iOS compatibility at the declared iOS 15 floor", () => {
  it("preserves normal, important and unlayered precedence when Safari cannot parse CSS layers", async () => {
    const result = await compile(`
      @layer base, utilities;
      @layer utilities { .target { color: blue; border-color: blue !important; padding: 2px } }
      @layer base { #terminal .target { color: red; border-color: red !important; padding: 1px } }
      .target { border-color: green !important; padding: 3px }
    `);
    const target = element("button", { class: "target" });
    element("html", { class: "capacitor-ios", id: "terminal" }, [target]);
    expect(winner(result.root, target, "color")).toBe("blue");
    expect(winner(result.root, target, "border-color")).toBe("red");
    expect(winner(result.root, target, "padding")).toBe("3px");
    const fallback = result.root.nodes.find(node => node.type === "atrule" && node.name === "supports" && node.params === "not (color: revert-layer)") as AtRule;
    fallback.walkAtRules("layer", () => { throw new Error("A Safari 15 fallback cannot contain @layer"); });
    const recovery = element("button", { class: "target" });
    element("html", { class: "capacitor-ios", id: "terminal" }, [element("div", { id: "native-startup-fallback" }, [recovery])]);
    expect(winner(fallback, recovery, "color")).toBeUndefined();
  });

  it("keeps root and dark theme tokens, generic colors and compact opacity native-only", async () => {
    const result = await compile(`
      @layer theme { :root { --primary: oklch(50% .1 160) } .dark { --primary: oklch(70% .1 160) } }
      @layer utilities {
        .target { color: oklch(65% .1 200); background-color: var(--primary) }
        @supports (color: color-mix(in lab, red, red)) { .target { background-color: color-mix(in oklab, var(--primary) 45%, transparent) } }
      }
    `);
    const target = element("button", { class: "target" });
    const root = element("html", { class: "capacitor-ios" }, [target]);
    expect(winner(result.root, root, "--primary")).toMatch(/^rgba?\(/);
    expect(winner(result.root, target, "color")).toMatch(/^rgba?\(/);
    expect(winner(result.root, target, "background-color")).toContain("* 0.45");
    const lightChannels = winner(result.root, root, "--legacy-primary-rgb");
    root.attribs.class = "capacitor-ios dark";
    expect(winner(result.root, root, "--legacy-primary-rgb")).not.toBe(lightChannels);
    root.attribs.class = "";
    expect(winner(result.root, target, "color")).toBeUndefined();
    root.attribs.class = "capacitor-ios";
    expect(winner(result.root, target, "background-color", { ...IOS_15, layers: true, colors: true })).toContain("color-mix(");
  });

  it("initializes non-inherited properties per element only when the startup capability probe requires it", async () => {
    const result = await compile(`
      @property --tw-translate-x { syntax: "*"; inherits: false; initial-value: 0 }
      @property --tw-ring-offset-width { syntax: "<length>"; inherits: false; initial-value: 0 }
      @property --duration { syntax: "*"; inherits: false }
      @property --brand { syntax: "<color>"; inherits: true; initial-value: red }
      @layer utilities { .parent { --tw-translate-x: 50% } .shift { --tw-translate-x: 25% } }
    `);
    const child = element("span");
    const shifted = element("span", { class: "shift" });
    const root = element("html", { class: "capacitor-ios", "data-native-unregistered-properties": "true" }, [element("div", { class: "parent" }, [child, shifted])]);
    for (const layers of [false, true]) {
      const env = { ...IOS_15, layers };
      expect(winner(result.root, child, "--tw-translate-x", env)).toBe("0");
      expect(winner(result.root, child, "--tw-ring-offset-width", env)).toBe("0px");
      expect(winner(result.root, child, "--duration", env)).toBe("initial");
      expect(winner(result.root, child, "--brand", env)).toBeUndefined();
      expect(winner(result.root, shifted, "--tw-translate-x", env)).toBe("25%");
    }
    root.attribs["data-native-unregistered-properties"] = "false";
    expect(winner(result.root, child, "--tw-translate-x", { ...IOS_15, layers: true })).toBeUndefined();
  });

  it("uses viewport, clipped-overflow and transform fallbacks only for missing capabilities", async () => {
    const result = await compile("@layer utilities { .target { height: 100dvh; overflow: clip; translate: -50% 0 } .reset { height: auto; overflow: visible } }");
    const target = element("div", { class: "target" });
    element("html", { class: "capacitor-ios", "data-native-unregistered-properties": "true" }, [target]);
    expect(winner(result.root, target, "height")).toBe("100vh");
    expect(winner(result.root, target, "overflow")).toBe("hidden");
    expect(winner(result.root, target, "--yg-translate", { ...IOS_15, transforms: false })).toBe("translate(-50%, 0)");
    expect(winner(result.root, target, "height", { ...IOS_15, layers: true, viewport: true })).toBe("100dvh");
    target.attribs.class = "target reset";
    expect(winner(result.root, target, "height")).toBe("auto");
    expect(winner(result.root, target, "overflow")).toBe("visible");
  });

  it("keeps iOS host classes global through Next CSS Modules while local classes remain local", async () => {
    const local = require("next/dist/compiled/postcss-modules-local-by-default") as (options: { mode: string }) => Plugin;
    const scope = require("next/dist/compiled/postcss-modules-scope") as (options: { generateScopedName: (name: string) => string }) => Plugin;
    const result = await compile(".panel { height: 100dvh; color: oklch(50% .1 160) }", "/styles/panel.module.css");
    const scoped = await postcss([local({ mode: "pure" }), scope({ generateScopedName: name => `local_${name}` })]).process(result.css, { from: "/styles/panel.module.css" });
    expect(scoped.css).toContain(".local_panel");
    expect(scoped.css).toContain(".capacitor-ios");
    expect(scoped.css).not.toContain(".local_capacitor-ios");
  });

  it("keeps an independently compiled unlayered module above global layered resets", async () => {
    const global = await compile("@layer base, utilities; @layer base { button { padding: 0 } } @layer utilities { .other { padding: 2px } }");
    const moduleSheet = await compile(".target { padding: 24px }", "/styles/panel.module.css");
    const local = require("next/dist/compiled/postcss-modules-local-by-default") as (options: { mode: string }) => Plugin;
    const scope = require("next/dist/compiled/postcss-modules-scope") as (options: { generateScopedName: (name: string) => string }) => Plugin;
    const scoped = await postcss([local({ mode: "pure" }), scope({ generateScopedName: name => `local_${name}` })]).process(moduleSheet.css, { from: "/styles/panel.module.css" });
    const target = element("button", { class: "local_target" });
    element("html", { class: "capacitor-ios" }, [target]);
    for (const sheets of [[global.css, scoped.css], [scoped.css, global.css]]) {
      expect(winner(postcss.parse(sheets.join("\n")), target, "padding")).toBe("24px");
    }
  });

  it("aligns the frontend JavaScript target with the native floor and verifies every iOS sync", () => {
    const manifest = JSON.parse(readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8")) as { browserslist: string[]; scripts: Record<string, string> };
    expect(manifest.browserslist).toContain("safari 15");
    expect(manifest.browserslist).toContain("chrome 83");
    expect(manifest.scripts["ios:sync"]).toBe("cap sync ios && node scripts/verify-ios-runtime.mjs");
  });
});

describe("CSS3 responsive conditions for Safari 15", () => {
  it("lowers nested media ranges independently without leaking their conditions", async () => {
    const result = await compile("@media (width >= 640px) { @media (height < 600px) { .target { --nested: yes } } }");
    const target = element("div", { class: "target" });
    for (const [width, height, expected] of [[640, 599.99, "yes"], [640, 600, undefined], [639.99, 599, undefined]] as const) {
      expect(winner(result.root, target, "--nested", { ...IOS_15, width, height })).toBe(expected);
    }
  });
  it.each([639.99, 640, 640.01, 1023.99, 1024, 1024.01])("preserves strict interval boundaries at width %s", async width => {
    const result = await compile("@layer utilities { @media (40rem <= width < 64rem) { .target { --interval: yes } } @media (width > 640px) { .target { --strict: yes } } }");
    const target = element("div", { class: "target" });
    element("html", { class: "capacitor-ios" }, [target]);
    expect(winner(result.root, target, "--interval", { ...IOS_15, width })).toBe(width >= 640 && width < 1024 ? "yes" : undefined);
    expect(winner(result.root, target, "--strict", { ...IOS_15, width })).toBe(width > 640 ? "yes" : undefined);
    const minified = compileCss({ filename: "ios-media.css", code: Buffer.from(result.css), targets: { safari: 15 << 16 }, minify: true });
    postcss.parse(minified.code.toString()).walkAtRules("media", rule => {
      expect(rule.params).not.toMatch(/[<>=]|\bor\b|\bnot\s*\(/);
    });
  });

  it.each([
    { width: 400, height: 500, pointer: "fine", media: "screen" },
    { width: 400, height: 800, pointer: "fine", media: "screen" },
    { width: 800, height: 500, pointer: "none", media: "screen" },
    { width: 800, height: 500, pointer: "fine", media: "print" },
  ] as const)("preserves grouped OR/NOT queries and media-type negation: %j", async dimensions => {
    const result = await compile(`
      @media ((width >= 640px) or (height >= 600px)) and (not (pointer: none)) { .target { --grouped: yes } }
      @media not screen and ((width >= 640px) or (height >= 600px)) { .target { --negated: yes } }
    `);
    const target = element("div", { class: "target" });
    const env = { ...IOS_15, ...dimensions };
    const size = env.width >= 640 || env.height >= 600;
    expect(winner(result.root, target, "--grouped", env)).toBe(size && env.pointer !== "none" ? "yes" : undefined);
    expect(winner(result.root, target, "--negated", env)).toBe(env.media !== "screen" || !size ? "yes" : undefined);
  });
});
