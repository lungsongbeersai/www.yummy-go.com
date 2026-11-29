const LEGACY_SCOPE = ":where(.android-webview-compat, .android-webview-compat *):not(:where(#native-startup-fallback, #native-startup-fallback *))";
const IOS_SCOPE = ":where(.capacitor-ios, .capacitor-ios *):not(:where(#native-startup-fallback, #native-startup-fallback *))";
// Match the83 compiler's catalog/stride so independently emitted stylesheets
// share one cascade. A per-sheet polyfill stride lets global preflight beat
// otherwise-unlayered CSS Modules on Safari15.0.
const LAYER_ORDER = ["yummy-legacy-properties", "properties", "theme", "base", "components", "utilities"];
const LEGACY_PSEUDO_ELEMENTS = new Set([":before", ":after", ":first-line", ":first-letter"]);

function isKeyframeStep(rule) {
  for (let parent = rule.parent; parent; parent = parent.parent) {
    if (parent.type === "atrule" && /(?:^|-)keyframes$/i.test(parent.name)) return true;
  }
  return false;
}

function scopeSelector(selector, selectorParser, scope = LEGACY_SCOPE, tier = 0) {
  return selectorParser((selectors) => {
    selectors.each((entry) => {
      // Constrain the selected element, including <html>, rather than requiring
      // a native ancestor. :where() keeps the polyfilled cascade specificity.
      // The independent startup screen must retain its inline styles: transformed
      // preflight selectors otherwise have enough specificity to reset its UI.
      const additions = selectorParser().astSync(`${":not(#yummy-go-ios-layer)".repeat(tier)}${scope}`).first.nodes.map((node) => node.clone());
      const pseudoElement = entry.nodes.find((node) =>
        node.type === "pseudo" && (node.value.startsWith("::") || LEGACY_PSEUDO_ELEMENTS.has(node.value))
      );
      for (const node of additions) {
        if (pseudoElement) entry.insertBefore(pseudoElement, node);
        else entry.append(node);
      }
    });
  }).processSync(selector);
}

function iosLayerCopy(source, postcss, selectorParser, specificity) {
  const copy = source.clone();
  copy.walkRules(rule => {
    if (isKeyframeStep(rule)) return;
    // Production Tailwind optimization flattens nesting before compatibility.
    // Never silently assign the parent rule's weight to an implicit selector.
    let nesting = rule.parent?.type === "rule";
    if (rule.selector.includes("&")) selectorParser().astSync(rule.selector).walkNesting(() => { nesting = true; });
    if (nesting) throw rule.error("Native iOS layered CSS must be flattened before the layer compatibility pass");
    const important = rule.nodes.some(node => node.type === "decl" && node.important);
    const normal = rule.nodes.some(node => node.type === "decl" && !node.important);
    if (important && normal) {
      const separated = rule.clone();
      separated.each(node => { if (node.type !== "decl" || !node.important) node.remove(); });
      rule.each(node => { if (node.type === "decl" && node.important) node.remove(); });
      rule.before(separated);
    }
  });
  copy.walkRules(rule => {
    if (isKeyframeStep(rule)) return;
    const layer = rule.raws.yummyGoOriginalLayer || "";
    const index = LAYER_ORDER.indexOf(layer);
    if (layer && index < 0) throw rule.error(`Add CSS layer to the shared native iOS catalog: ${layer}`);
    for (const selector of selectorParser().astSync(rule.selector).nodes) {
      if (specificity(selector)[0] > 1) throw rule.error("Native iOS original ID specificity exceeds shared budget 1");
    }
    const important = rule.nodes.some(node => node.type === "decl" && node.important);
    const tier = layer ? (important ? LAYER_ORDER.length - index : index) * 2 : important ? 0 : LAYER_ORDER.length * 2;
    rule.selector = scopeSelector(rule.selector, selectorParser, IOS_SCOPE, tier);
  });
  copy.walkAtRules("layer", layer => { layer.replaceWith(...(layer.nodes || [])); });
  return postcss.atRule({ name: "supports", params: "not (color: revert-layer)" }).append(copy.nodes);
}

module.exports = function legacyWebViewLayers() {
  return {
    postcssPlugin: "yummy-go-legacy-webview-layers",
    async OnceExit(root, { result, postcss }) {
      const [{ legacyMediaQueries }, { transform }] = await Promise.all([
        import("./legacy-media-queries.cjs"), import("lightningcss"),
      ]);
      legacyMediaQueries(root, postcss, transform);
      let hasLayers = false;
      root.walkAtRules("layer", () => { hasLayers = true; });

      // Tailwind has already bundled imports and the native opacity fallbacks.
      // Flattening @layer alone changes both specificity and !important order;
      // transform a complete clone with the standards-based cascade polyfill.
      const [{ default: selectorParser }, { default: cascadeLayers }, { createSelectorCompiler }] = await Promise.all([
        import("postcss-selector-parser"),
        import("@csstools/postcss-cascade-layers"),
        import("./legacy-selectors.cjs"),
      ]);
      const source = root.clone();
      source.walkRules((rule) => {
        // Keep invisible provenance for the83 pass. The official polyfill's
        // per-sheet ID stride cannot describe unlayered rules in another chunk.
        rule.raws.yummyGoOriginalSelectors = rule.selector;
        const names = [];
        for (let parent = rule.parent; parent; parent = parent.parent) {
          if (parent.type === "atrule" && parent.name === "layer") names.unshift(parent.params || "<anonymous>");
        }
        rule.raws.yummyGoOriginalLayer = names.join(".");
      });
      const ios = iosLayerCopy(source, postcss, selectorParser, createSelectorCompiler(selectorParser).specificity);
      if (!hasLayers) {
        root.append(ios);
        return;
      }
      const legacy = await postcss([cascadeLayers()]).process(source, {
        from: result.opts.from,
        map: false,
      });
      result.messages.push(...legacy.messages);

      legacy.root.walkRules((rule) => {
        if (!isKeyframeStep(rule)) rule.selector = scopeSelector(rule.selector, selectorParser);
      });

      // revert-layer shipped with cascade layers in Chromium. Keep the original
      // CSS untouched for capable engines; the early native bootstrap supplies
      // the scope only on native engines that can parse :where() (including iOS 15).
      const fallback = postcss.atRule({ name: "supports", params: "not (color: revert-layer)" });
      fallback.append(legacy.root.nodes);
      root.append(fallback);
      root.append(ios);
    },
  };
};

module.exports.postcss = true;
