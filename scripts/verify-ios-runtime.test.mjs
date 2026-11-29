import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { verifyIosRuntime } from "./verify-ios-runtime.mjs";

async function fixture(t, options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "yummy-ios-runtime-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const nativeRoot = path.join(root, "ios/App/App");
  await mkdir(path.join(nativeRoot, "public"), { recursive: true });
  await mkdir(path.join(root, "capacitor-web"), { recursive: true });
  const serverUrl = options.serverUrl || "https://yummy-go.com";
  const config = { appId: "com.yummygo.app", server: { url: serverUrl, errorPath: "offline.html", iosScheme: "capacitor", ...options.server } };
  await writeFile(path.join(nativeRoot, "capacitor.config.json"), JSON.stringify(config));
  for (const filename of ["index.html", "offline.html"]) {
    const content = `<main>${filename}</main>`;
    await writeFile(path.join(root, "capacitor-web", filename), content);
    if (filename !== options.missing) await writeFile(path.join(nativeRoot, "public", filename), filename === options.stale ? "old page" : content);
  }
  return { root, serverUrl };
}

test("accepts synchronized production and explicit local-test runtimes", async t => {
  await verifyIosRuntime(await fixture(t));
  await verifyIosRuntime(await fixture(t, { serverUrl: "http://127.0.0.1:3310" }));
});

test("rejects native config produced before errorPath was introduced", async t => {
  const options = await fixture(t, { server: { errorPath: null } });
  await assert.rejects(verifyIosRuntime(options), /startup recovery configuration/);
});

test("rejects a reserved WKWebView local scheme", async t => {
  const options = await fixture(t, { server: { iosScheme: "https" } });
  await assert.rejects(verifyIosRuntime(options), /startup recovery configuration/);
});

test("rejects a runtime copied for a different server target", async t => {
  const options = await fixture(t, { server: { url: "http://127.0.0.1:3310" } });
  await assert.rejects(verifyIosRuntime(options), /configuration is stale/);
});

test("rejects a missing or stale bundled recovery page", async t => {
  await assert.rejects(verifyIosRuntime(await fixture(t, { missing: "offline.html" })), /missing offline.html/);
  await assert.rejects(verifyIosRuntime(await fixture(t, { stale: "offline.html" })), /stale offline.html/);
});

test("rejects a stale local entry document", async t => {
  await assert.rejects(verifyIosRuntime(await fixture(t, { stale: "index.html" })), /stale index.html/);
});
