import { join } from "node:path";

// Turbopack emits new URL(..., import.meta.url) targets as standalone assets.
// Its worker runs at the project root, while import.meta.url points into .next.
// Keep plugins at their source paths so Node can resolve their sibling helpers.
const scriptsDirectory = join(process.cwd(), "scripts");
const legacyWebViewOpacity = join(scriptsDirectory, "postcss-legacy-webview-opacity.cjs");
const legacyWebViewLayers = join(scriptsDirectory, "postcss-legacy-webview-layers.cjs");
const legacyWebViewGeometry = join(scriptsDirectory, "postcss-legacy-webview-geometry.cjs");
const legacyWebViewLayout = join(scriptsDirectory, "postcss-legacy-webview-layout.cjs");
const legacyWebView83 = join(scriptsDirectory, "postcss-legacy-webview-83.cjs");

const config = {
  plugins: {
    // The native compatibility passes require nesting to be flattened in dev too.
    "@tailwindcss/postcss": { optimize: { minify: process.env.NODE_ENV === "production" } },
    [legacyWebViewLayout]: {},
    [legacyWebViewOpacity]: {},
    [legacyWebViewGeometry]: {},
    [legacyWebViewLayers]: {},
    [legacyWebView83]: {},
  },
};

export default config;
