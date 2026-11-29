import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const html = readFileSync(new URL("../../capacitor-web/offline.html", import.meta.url), "utf8");
const inlineScript = (() => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!script) throw new Error("The bundled native recovery page must contain its reconnect script.");
  return script;
})();

interface RecoveryOptions {
  remote?: unknown;
  online?: boolean;
  localBridgeUrl?: string;
  request?: (signal?: AbortSignal) => Promise<unknown>;
}

function recovery(options: RecoveryOptions = {}) {
  const requests: string[] = [];
  const destinations: string[] = [];
  const listeners = new Map<string, () => void>();
  const timers = new Map<number, () => void>();
  const navigator = { onLine: options.online ?? true };
  let bridgeReads = 0;
  let nextTimer = 0;
  runInNewContext(inlineScript, {
    URL,
    AbortController,
    navigator,
    window: {
      __yummyGoStartupRemoteURL: options.remote,
      Capacitor: { getServerUrl() { bridgeReads++; return options.localBridgeUrl ?? "capacitor://localhost"; } },
      location: { replace(url: string) { destinations.push(url); } },
      addEventListener(name: string, callback: () => void) { listeners.set(name, callback); },
    },
    document: { getElementById() { return { addEventListener(name: string, callback: () => void) { listeners.set(`retry:${name}`, callback); } }; } },
    fetch(url: string, init: { signal?: AbortSignal }) {
      requests.push(url);
      return options.request?.(init.signal) ?? Promise.resolve({});
    },
    setTimeout(callback: () => void) { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout(id: number) { timers.delete(id); },
    setInterval(callback: () => void) { listeners.set("interval", callback); },
  });
  return {
    requests, destinations, navigator,
    get bridgeReads() { return bridgeReads; },
    async flush() { for (let index = 0; index < 5; index++) await Promise.resolve(); },
    retry() { listeners.get("retry:click")?.(); },
    online() { navigator.onLine = true; listeners.get("online")?.(); },
    timeout() { for (const [id, callback] of timers) { timers.delete(id); callback(); } },
  };
}

describe("bundled native startup reconnect", () => {
  it.each(["capacitor://localhost", "https://localhost"])("never redirects to the local bridge origin %s", async localBridgeUrl => {
    const page = recovery({ localBridgeUrl });
    await page.flush();
    expect(page.bridgeReads).toBe(0);
    expect(page.requests).toEqual(["https://yummy-go.com"]);
    expect(page.destinations).toEqual(["https://yummy-go.com"]);
  });

  it.each(["https://yummy-go.com/login", "http://127.0.0.1:3310/"])("reconnects to the trusted native configuration %s", async remote => {
    const page = recovery({ remote });
    await page.flush();
    expect(page.requests).toEqual([remote]);
    expect(page.destinations).toEqual([remote]);
  });

  it.each(["capacitor://localhost", "javascript:alert(1)", "https://user:secret@example.test", "invalid", null])("rejects an invalid injected target", async remote => {
    const page = recovery({ remote });
    await page.flush();
    expect(page.destinations).toEqual(["https://yummy-go.com"]);
  });

  it("waits for connectivity without attempting to open a local or offline sales page", async () => {
    const page = recovery({ online: false });
    page.retry();
    expect(page.requests).toEqual([]);
    page.online();
    await page.flush();
    expect(page.destinations).toEqual(["https://yummy-go.com"]);
  });

  it("bounds a stalled probe and allows manual retry without parallel requests", async () => {
    const page = recovery({
      request: signal => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("Probe timed out")))),
    });
    page.retry();
    expect(page.requests).toHaveLength(1);
    page.timeout();
    await page.flush();
    expect(page.destinations).toEqual([]);
    page.retry();
    expect(page.requests).toHaveLength(2);
    page.timeout();
    await page.flush();
    expect(page.destinations).toEqual([]);
  });

  it("keeps recovery available after a network failure", async () => {
    let failing = true;
    const page = recovery({ request: () => failing ? Promise.reject(new Error("Network unavailable")) : Promise.resolve({}) });
    await page.flush();
    expect(page.destinations).toEqual([]);
    failing = false;
    page.retry();
    await page.flush();
    expect(page.destinations).toEqual(["https://yummy-go.com"]);
  });
});
