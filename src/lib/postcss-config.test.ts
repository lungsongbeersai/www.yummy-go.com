import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));

interface PipelineResult {
  localPlugins: string[];
  minify: boolean;
  nestedSelectors: number;
  scrollbar: boolean;
  colorFallback: boolean;
  iosFallback: boolean;
  chromium83Fallback: boolean;
}

const runPipeline = `
  import { createRequire } from "node:module";
  import { isAbsolute, resolve } from "node:path";
  import { pathToFileURL } from "node:url";
  import postcss from "postcss";
  import selectorParser from "postcss-selector-parser";
  const require = createRequire(import.meta.url);
  const config = (await import(pathToFileURL(process.argv[1]).href)).default;
  const input = '@import "tailwindcss" source(none); @import "shadcn/tailwind.css"; @source inline("no-scrollbar"); :root { --primary: #007956; --yummy-go-styles-ready: 1 } @layer utilities { .config-fixture { &:hover { color: color-mix(in oklab, var(--primary) 50%, transparent) } } }';
  const result = await postcss(Object.entries(config.plugins).map(([name, options]) => require(name)(options)))
    .process(input, { from: resolve("src/app/globals.css"), map: false });
  let nestedSelectors = 0;
  result.root.walkRules(rule => {
    if (rule.parent?.type === "rule") nestedSelectors++;
    selectorParser().astSync(rule.selector).walkNesting(() => { nestedSelectors++; });
  });
  process.stdout.write(JSON.stringify({
    localPlugins: Object.keys(config.plugins).filter(isAbsolute),
    minify: config.plugins["@tailwindcss/postcss"].optimize.minify,
    nestedSelectors,
    scrollbar: result.css.includes(".no-scrollbar::-webkit-scrollbar"),
    colorFallback: result.css.includes("--legacy-primary-rgb"),
    iosFallback: result.css.includes(".capacitor-ios"),
    chromium83Fallback: result.css.includes("--yummy-go-legacy83-ready"),
  }));
`;

describe("PostCSS configuration", () => {
  it.each(["development", "production"] as const)("loads relocated config and compiles native fallbacks in %s", (mode) => {
    const temporary = mkdtempSync(join(tmpdir(), "yummy-go-postcss-config-"));
    try {
      const configPath = join(temporary, ".next", "dev", "build", "postcss.config.mjs");
      mkdirSync(dirname(configPath), { recursive: true });
      writeFileSync(configPath, readFileSync(join(projectRoot, "postcss.config.mjs")));
      const result = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", runPipeline, configPath], {
        cwd: projectRoot,
        env: { ...process.env, NODE_ENV: mode },
        encoding: "utf8",
        timeout: 30_000,
      })) as PipelineResult;

      expect(result.localPlugins).toHaveLength(5);
      for (const plugin of result.localPlugins) expect(dirname(plugin)).toBe(resolve(projectRoot, "scripts"));
      expect(result.minify).toBe(mode === "production");
      expect(result.nestedSelectors).toBe(0);
      expect(result.scrollbar).toBe(true);
      expect(result.colorFallback).toBe(true);
      expect(result.iosFallback).toBe(true);
      expect(result.chromium83Fallback).toBe(true);
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }, 40_000);
});
