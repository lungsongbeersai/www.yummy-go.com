import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

// Native builds consume generated copies, not capacitor.config.ts or webDir.
// Fail explicitly when a stale copy would ship without startup recovery again.
export async function verifyIosRuntime({
  root = repositoryRoot,
  serverUrl = process.env.CAPACITOR_SERVER_URL?.trim() || "https://yummy-go.com",
} = {}) {
  const nativeRoot = path.join(root, "ios/App/App");
  const config = JSON.parse(await readFile(path.join(nativeRoot, "capacitor.config.json"), "utf8"));
  if (config.appId !== "com.yummygo.app" || config.server?.url !== serverUrl) {
    throw new Error("iOS runtime configuration is stale; run npm run ios:sync for this build target.");
  }
  if (config.server?.errorPath !== "offline.html" || config.server?.iosScheme !== "capacitor") {
    throw new Error("iOS runtime is missing its local startup recovery configuration; run npm run ios:sync.");
  }
  for (const filename of ["index.html", "offline.html"]) {
    const expected = await readFile(path.join(root, "capacitor-web", filename));
    let bundled;
    try {
      bundled = await readFile(path.join(nativeRoot, "public", filename));
    } catch {
      throw new Error(`iOS runtime is missing ${filename}; run npm run ios:sync.`);
    }
    if (!expected.equals(bundled)) {
      throw new Error(`iOS runtime has a stale ${filename}; run npm run ios:sync.`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await verifyIosRuntime();
  process.stdout.write("iOS runtime configuration and bundled recovery pages are current.\n");
}
