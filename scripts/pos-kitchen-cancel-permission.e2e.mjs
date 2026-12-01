import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// Render the real POS cart row and its dropdown in an isolated copied app.
// Every API request is intercepted; no order, account, database, or printer is mutated.
const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(process.env.POS_CANCEL_E2E_SOURCE || frontend);
const artifacts = resolve(process.env.POS_CANCEL_E2E_ARTIFACTS || await mkdtemp(join(tmpdir(), "yummy-pos-cancel-ui-")));
const project = join(artifacts, "frontend-workspace");
const webPort = Number(process.env.POS_CANCEL_E2E_WEB_PORT || 3271);
const webOrigin = `http://127.0.0.1:${webPort}`;
const apiOrigin = "http://127.0.0.1:3272";
const routePath = "/pos-cancel-permission-qa";
const restrictedStore = "455dc9ca-a130-4b94-9d24-b5ea9e79002f";
const firstBranch = "04da9368-68d3-4b1f-84e5-1e19e25c2964";
const siblingBranch = "789ca90c-ab26-46f5-a190-c42141eec0af";
const unrelatedStore = "89000000-0000-4000-8000-000000000004";
const actionPath = "/posAll/actions/cancel-kitchen-order";
const requests = [], unexpectedRequests = [], blockedExternal = [], pageErrors = [], steps = [];
let browser, next, nextOutput = "";

async function until(test, label, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await test()) return;
    await delay(40);
  }
  throw new Error(`Timed out: ${label}`);
}

async function copyDirectory(from, to) {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.name === ".env" || entry.name.startsWith(".env.")) continue;
    if (entry.isDirectory()) await copyDirectory(join(from, entry.name), join(to, entry.name));
    else if (entry.isFile()) await copyFile(join(from, entry.name), join(to, entry.name));
  }
}

async function prepare() {
  await mkdir(project, { recursive: true });
  for (const name of [".gitignore", "package.json", "next.config.ts", "tsconfig.json", "next-env.d.ts", "postcss.config.mjs"]) {
    if (existsSync(join(source, name))) await copyFile(join(source, name), join(project, name));
  }
  // Production Tailwind flattens nesting before the native compatibility
  // passes. The isolated development fixture needs that same optimization.
  const postcssConfig = join(project, "postcss.config.mjs");
  await writeFile(postcssConfig, (await readFile(postcssConfig, "utf8"))
    .replace(/("@tailwindcss\/postcss"\s*:\s*)\{\s*\}/, '$1{ optimize: { minify: false } }'));
  await copyDirectory(join(source, "src"), join(project, "src"));
  for (const name of ["public", "assets", "scripts"]) {
    if (existsSync(join(source, name))) await symlink(join(source, name), join(project, name), "dir");
  }
  await symlink(join(frontend, "node_modules"), join(project, "node_modules"), "dir");
  const hashes = {};
  for (const file of ["src/features/pos/table-selection/cart-items.tsx", "src/hooks/use-kitchen-cancel-permission.ts", "src/lib/kitchen-cancel-permissions.ts", "src/stores/permissions-sidebar-store.ts"]) {
    hashes[file] = createHash("sha256").update(await readFile(join(source, file))).digest("hex");
  }
  await writeFile(join(artifacts, "source-hashes.json"), JSON.stringify({ source, hashes }, null, 2));
  const feature = join(project, "src/features/pos-cancel-permission-qa");
  const route = join(project, "src/app", routePath.slice(1));
  await mkdir(feature, { recursive: true });
  await mkdir(route, { recursive: true });
  await writeFile(join(route, "page.tsx"), 'import { PosCancelPermissionQa } from "@/features/pos-cancel-permission-qa/fixture";\nexport default function Page() { return <PosCancelPermissionQa />; }\n');
  const actor = {
    uuid: "89000000-0000-4000-8000-000000000007", email: "waiter7@example.test", name: "Waiter 7 QA", status: 7,
    profile: "", branch_uuid: firstBranch, branch_name: "Bankan first branch", branch_tel: "", branch_address: "",
    store_uuid: restrictedStore, store_name: "Bankan Lao QA", store_logo: "", store_status: 2, store_table_status: 1,
  };
  const item = {
    order_it_uuid: "89000000-0000-4000-8000-000000000008", pro_detail_uuid: "89000000-0000-4000-8000-000000000009",
    prod_name: "Kitchen confirmed QA item", prod_code: "QA-001", total: 40000,
    detail: { order_it_status: 2, order_it_status_text: "Kitchen confirmed", order_it_qty: 2, unit_price: 20000, net_total: 40000 },
  };
  await writeFile(join(feature, "fixture.tsx"), `"use client";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CartTabItems } from "@/features/pos/table-selection/cart-items";
import { useAuthStore } from "@/stores/auth-store";
import { usePermissionsSidebarStore } from "@/stores/permissions-sidebar-store";
import type { CartItem } from "@/services/pos";
const actor = ${JSON.stringify(actor)};
const items: CartItem[] = [${JSON.stringify(item)}];
const noop = () => undefined;
export function PosCancelPermissionQa() {
  const { i18n } = useTranslation();
  const [ready, setReady] = useState(false);
  const loading = usePermissionsSidebarStore(state => state.loading);
  const error = usePermissionsSidebarStore(state => state.error);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const user = { ...actor, branch_uuid: params.get("branch") || actor.branch_uuid, store_uuid: params.get("store") || actor.store_uuid };
    useAuthStore.getState().login("isolated-pos-permission-fixture", user, false);
    void usePermissionsSidebarStore.getState().load(user.store_uuid, user.status, i18n.language);
    setReady(true);
  }, [i18n.language]);
  return <main className="min-h-dvh bg-background p-4 text-foreground font-lao">
    <div className="mx-auto max-w-xl space-y-4">
      <header className="space-y-1 border-b pb-4"><p className="text-xs text-muted-foreground">ISOLATED POS QA · No real orders</p><h1 className="text-lg font-semibold">Bankan first branch · Waiter 7</h1><p className="text-sm text-muted-foreground">Kitchen confirmed item · Role cancellation grant</p></header>
      <output data-testid="policy-status" className="text-xs text-muted-foreground">{!ready ? "initializing" : loading ? "checking" : error ? "failed" : "verified"}</output>
      {ready ? <section aria-label="POS cart" className="overflow-hidden rounded-lg border">
        <CartTabItems actingItemUuid={null} updatingItemUuid={null} actionDisabled={false} canConfirmKitchenItem={() => true} canItemDiscount={true} items={items} onChangeQty={noop} onConfirmKitchen={noop} onConfirmServed={noop} onEditNote={noop} onItemDiscount={noop} onOpenItemAction={noop} onOpenQuantityDialog={noop} onReprintKitchen={noop} />
      </section> : null}
    </div>
  </main>;
}
`);
}

async function start() {
  next = spawn(process.execPath, [join(frontend, "node_modules/next/dist/bin/next"), "dev", project, "--webpack", "--hostname", "127.0.0.1", "--port", String(webPort)], {
    cwd: project,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_BASE_URL: apiOrigin, NEXT_PUBLIC_API_URL: apiOrigin, NEXT_PUBLIC_SOCKET_URL: apiOrigin, NEXT_PUBLIC_PRINTER_AGENT_URL: apiOrigin },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const capture = chunk => { nextOutput = (nextOutput + chunk).slice(-35_000); };
  next.stdout.on("data", capture);
  next.stderr.on("data", capture);
  await until(async () => {
    if (next.exitCode !== null) throw new Error(nextOutput);
    try { return (await fetch(`${webOrigin}/app-version.json`, { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; }
  }, "isolated frontend readiness", 90_000);
  console.log("WARM production cart fixture");
  const response = await fetch(webOrigin + routePath, { signal: AbortSignal.timeout(300_000) });
  assert.equal(response.status, 200, nextOutput);
}

function permissionResponse(grant) {
  return { status: "success", data: [{ role_id: 7, role_name: "Waiter", menus: [{
    menu_id: "pos-fixture", menu_title: "POS", menu_path: "/posAll/tables", menu_has_navigation: true,
    sub_detail: [{ sub_id: "cancel-kitchen-fixture", sub_title: "Cancel kitchen order", sub_path: actionPath, sub_status: 1, checked: grant }],
  }] }] };
}

async function fixture(viewport, query = "") {
  let granted = false, hold = false, fail = false, count = 0;
  const pending = [];
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 600 });
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === apiOrigin || url.pathname.startsWith("/api/")) {
      requests.push({ method: request.method(), path: url.pathname, query: Object.fromEntries(url.searchParams), granted });
      const headers = { "access-control-allow-origin": webOrigin, "access-control-allow-headers": "authorization,content-type,x-access-token", "access-control-allow-methods": "GET,OPTIONS" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (request.method() !== "GET" || url.pathname !== "/api/v1/permission/menu") {
        unexpectedRequests.push({ method: request.method(), path: url.pathname });
        return route.fulfill({ status: 405, headers, json: { status: "error", message: "Unexpected API forbidden in isolated fixture" } });
      }
      count += 1;
      const responseGrant = granted, responseFail = fail;
      if (hold) await new Promise(resolve => pending.push(resolve));
      return route.fulfill({ status: responseFail ? 503 : 200, headers, json: responseFail ? { status: "error", message: "Fixture permission lookup unavailable" } : permissionResponse(responseGrant) });
    }
    if (url.origin === webOrigin || ["data:", "blob:"].includes(url.protocol)) return route.continue();
    blockedExternal.push(url.origin + url.pathname);
    return route.abort("blockedbyclient");
  });
  await context.routeWebSocket("**/*", socket => {
    if (new URL(socket.url()).origin === webOrigin.replace("http:", "ws:")) socket.connectToServer(); else socket.close();
  });
  await context.addCookies([{ name: "yummy-go-language", value: "en", url: webOrigin }]);
  await context.addInitScript(origin => {
    if (location.origin !== origin) return;
    localStorage.setItem("yummy-go-app", JSON.stringify({ state: { language: "en", theme: "light", themeColor: "emerald", fontScale: "md", decorBackground: false, laoFont: "noto-sans" }, version: 1 }));
  }, webOrigin);
  const page = await context.newPage();
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto(webOrigin + routePath + query);
  await page.getByTestId("policy-status").filter({ hasText: "verified" }).waitFor({ timeout: 90_000 });
  const copy = JSON.parse(await readFile(join(source, "public/locales/en/common.json"), "utf8"));
  const labels = { actions: copy.common.actions, cancel: copy.pos.cancelItem, note: copy.pos.editNote, discount: copy.pos.itemDiscount, served: copy.pos.confirmServed, reprint: copy.pos.reprintKitchen };
  const menu = page.getByRole("menu");
  const cancel = () => page.getByRole("menuitem", { name: labels.cancel, exact: true });
  const open = async ({ checkRequest = true } = {}) => {
    const oldCount = count;
    const trigger = page.getByRole("button", { name: labels.actions, exact: true });
    assert.equal(await trigger.count(), 1, "One production cart row action trigger");
    await trigger.click();
    await menu.waitFor();
    if (checkRequest) await until(() => count > oldCount, "fresh permission request on dropdown open", 5000);
  };
  const close = async () => { await page.keyboard.press("Escape"); await menu.waitFor({ state: "hidden" }); };
  const unchangedActions = async () => {
    for (const name of [labels.note, labels.discount, labels.served, labels.reprint]) {
      const action = page.getByRole("menuitem", { name, exact: true });
      assert.equal(await action.count(), 1, `${name} remains available`);
      assert.equal(await action.isEnabled(), true, `${name} remains enabled`);
    }
  };
  const capture = async name => {
    await page.screenshot({ path: join(artifacts, `${viewport.width}-${name}.png`), fullPage: true });
    await writeFile(join(artifacts, `${viewport.width}-${name}.yml`), await menu.ariaSnapshot());
  };
  return {
    page, context, open, close, cancel, unchangedActions, capture,
    grant(value) { granted = value; },
    hold(value) { hold = value; },
    fail(value) { fail = value; },
    release() { for (const resolve of pending.splice(0)) resolve(); },
    count: () => count,
  };
}

async function step(name, work) {
  console.log(`RUN ${name}`);
  await work();
  steps.push({ name, passed: true });
  console.log(`PASS ${name}`);
}

async function runViewport(viewport) {
  const f = await fixture(viewport);
  try {
    await step(`${viewport.width}: first branch waiter without grant hides cancellation`, async () => {
      await f.open();
      await f.page.getByTestId("policy-status").filter({ hasText: "verified" }).waitFor();
      assert.equal(await f.cancel().count(), 0);
      await f.unchangedActions();
      await f.capture("ungranted");
      await f.close();
    });
    await step(`${viewport.width}: fresh grant appears only after permission response`, async () => {
      f.grant(true); f.hold(true);
      await f.open();
      await f.page.getByTestId("policy-status").filter({ hasText: "checking" }).waitFor();
      assert.equal(await f.cancel().count(), 0, "Cancellation hidden while permission refresh is pending");
      await f.unchangedActions();
      f.release(); f.hold(false);
      await f.cancel().waitFor();
      assert.equal(await f.cancel().isEnabled(), true);
      await f.capture("granted");
      await f.close();
    });
    await step(`${viewport.width}: revoked grant disappears on next menu open without reload`, async () => {
      f.grant(false); f.hold(true);
      await f.open();
      await f.page.getByTestId("policy-status").filter({ hasText: "checking" }).waitFor();
      assert.equal(await f.cancel().count(), 0, "Previous verified grant must not survive refresh");
      await f.unchangedActions();
      await f.capture("revocation-pending");
      f.release(); f.hold(false);
      await f.page.getByTestId("policy-status").filter({ hasText: "verified" }).waitFor();
      assert.equal(await f.cancel().count(), 0);
      await f.capture("revoked");
      await f.close();
    });
    await step(`${viewport.width}: failed refresh hides a previously verified grant`, async () => {
      f.grant(true);
      await f.open(); await f.cancel().waitFor(); await f.close();
      f.fail(true); f.hold(true);
      await f.open();
      await f.page.getByTestId("policy-status").filter({ hasText: "checking" }).waitFor();
      assert.equal(await f.cancel().count(), 0);
      f.release(); f.hold(false);
      await f.page.getByTestId("policy-status").filter({ hasText: "failed" }).waitFor();
      assert.equal(await f.cancel().count(), 0);
      await f.unchangedActions();
      await f.capture("failed-refresh");
      await f.close();
    });
  } finally { f.release(); await f.context.close(); }
}

try {
  await prepare();
  await start();
  browser = await chromium.launch({ headless: true, executablePath: process.env.POS_CANCEL_CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : chromium.executablePath()) });
  await runViewport({ width: 390, height: 844 });
  await runViewport({ width: 1280, height: 900 });
  await step("Sibling Bankan branch also requires the dedicated role grant", async () => {
    const f = await fixture({ width: 390, height: 844 }, `?branch=${siblingBranch}`);
    try { await f.open(); assert.equal(await f.cancel().count(), 0); await f.unchangedActions(); }
    finally { f.release(); await f.context.close(); }
  });
  await step("Unrelated store retains cancellation without the Bankan-only grant", async () => {
    const f = await fixture({ width: 390, height: 844 }, `?store=${unrelatedStore}`);
    try { await f.open({ checkRequest: false }); await f.cancel().waitFor(); await f.unchangedActions(); }
    finally { f.release(); await f.context.close(); }
  });
  assert.deepEqual(unexpectedRequests, [], "No unexpected API or mutation is permitted");
  assert.deepEqual(pageErrors, [], "No page runtime errors");
  for (const request of requests) assert(["GET", "OPTIONS"].includes(request.method));
  console.log(`PASS ${steps.length} POS permission checks; ${requests.filter(request => request.method === "GET").length} intercepted reads; artifacts ${artifacts}`);
} catch (error) {
  console.error(error);
  console.error(nextOutput.slice(-6000));
  process.exitCode = 1;
} finally {
  await writeFile(join(artifacts, "results.json"), JSON.stringify({ passed: process.exitCode !== 1, source, steps, requests, unexpectedRequests, blockedExternal, pageErrors }, null, 2));
  await writeFile(join(artifacts, "next.log"), nextOutput);
  await browser?.close();
  next?.kill("SIGTERM");
  if (next && next.exitCode === null) await Promise.race([new Promise(done => next.once("exit", done)), delay(5000)]);
  await rm(join(project, ".next"), { recursive: true, force: true });
}
