import type { Language } from "@/lib/language";

export const NATIVE_STARTUP_READY_EVENT = "yummy-go:startup-ready";
export const NATIVE_STARTUP_COMPLETE_EVENT = "yummy-go:startup-complete";
export const NATIVE_STARTUP_TIMEOUT_MS = 30_000;
export const LEGACY_ANDROID_WEBVIEW_MIN_VERSION = 83;

interface NativeStartupCopy {
  failedTitle: string;
  failedBody: string;
  iosFailedBody: string;
  unsupportedTitle: string;
  unsupportedBody: string;
  iosUnsupportedBody: string;
  retry: string;
}

export const NATIVE_STARTUP_COPY: Record<Language, NativeStartupCopy> = {
  la: {
    failedTitle: "Yummy Go ໂຫຼດບໍ່ສຳເລັດ",
    failedBody: "ກະລຸນາກວດສອບອິນເຕີເນັດ ແລ້ວລອງໃໝ່. ຖ້າຍັງເປີດບໍ່ໄດ້ ກະລຸນາຕິດຕໍ່ຝ່າຍຊ່ວຍເຫຼືອ.",
    iosFailedBody: "ກະລຸນາກວດສອບອິນເຕີເນັດ ແລ້ວລອງໃໝ່. ຖ້າຍັງເປີດບໍ່ໄດ້ ໃຫ້ປິດແລ້ວເປີດ Yummy Go ອີກຄັ້ງ ແລະກວດສອບການອັບເດດ iOS ຫຼື iPadOS ໃນການຕັ້ງຄ່າ. ຖ້າຍັງມີບັນຫາ ກະລຸນາຕິດຕໍ່ຝ່າຍຊ່ວຍເຫຼືອ.",
    unsupportedTitle: "ກະລຸນາອັບເດດຕົວສະແດງໜ້າເວັບ",
    unsupportedBody: "ອັບເດດ Android System WebView ຜ່ານຮ້ານແອັບ ຫຼືຜູ້ດູແລເຄື່ອງ ແລ້ວເປີດ Yummy Go ອີກຄັ້ງ.",
    iosUnsupportedBody: "ກະລຸນາກວດສອບການອັບເດດ iOS ຫຼື iPadOS ໃນການຕັ້ງຄ່າ ແລະອັບເດດ Yummy Go ໃນ App Store. ຖ້າຍັງເປີດບໍ່ໄດ້ ກະລຸນາຕິດຕໍ່ຝ່າຍຊ່ວຍເຫຼືອ.",
    retry: "ລອງໃໝ່",
  },
  en: {
    failedTitle: "Yummy Go could not finish loading",
    failedBody: "Check your connection and try again. If the app still cannot open, contact support.",
    iosFailedBody: "Check your connection and try again. If the app still cannot open, close and reopen Yummy Go, then check for iOS or iPadOS updates in Settings. Contact support if the problem continues.",
    unsupportedTitle: "Update the device's web display",
    unsupportedBody: "Update Android System WebView through your app store or device administrator, then open Yummy Go again.",
    iosUnsupportedBody: "Check for iOS or iPadOS updates in Settings and update Yummy Go in the App Store. If the app still cannot open, contact support.",
    retry: "Try again",
  },
};

// This must execute directly from HTML, before Next or React can fail to parse.
// Keep ES5 syntax and no imports in the emitted script. Its Android conditions
// mirror android-webview-compat.ts; tests compare the two for supported engines.
export const nativeStartupScript = `
(function () {
  var root = document.documentElement;
  var ua = navigator.userAgent || "";
  var cap = window.Capacitor;
  var nativeAndroid = ua.indexOf("YummyGoCapacitorAndroid") !== -1;
  var nativeIOS = ua.indexOf("YummyGoCapacitoriOS") !== -1;
  try {
    if (cap && cap.isNativePlatform && cap.isNativePlatform()) {
      var platform = cap.getPlatform();
      nativeAndroid = nativeAndroid || platform === "android";
      nativeIOS = nativeIOS || platform === "ios";
    }
  } catch (_) {}
  if (nativeIOS) nativeAndroid = false;
  if (!nativeAndroid && !nativeIOS) return;

  // Chromium 83 has String.replace but not replaceAll. Install this before
  // loading Next so imported catalogs and payment parsers can use the same API.
  if (nativeAndroid && typeof String.prototype.replaceAll !== "function") {
    Object.defineProperty(String.prototype, "replaceAll", {
      configurable: true,
      writable: true,
      value: function (searchValue, replaceValue) {
        "use strict";
        var receiver = this;
        if (receiver === null || receiver === undefined) throw new TypeError("String.replaceAll called on null or undefined");
        function text(value) {
          if (typeof value === "symbol") throw new TypeError("Cannot convert a Symbol value to a string");
          return String(value);
        }
        if (searchValue !== null && searchValue !== undefined) {
          var match = typeof Symbol !== "undefined" && Symbol.match ? searchValue[Symbol.match] : undefined;
          var regularExpression = match !== undefined ? !!match : Object.prototype.toString.call(searchValue) === "[object RegExp]";
          if (regularExpression && text(searchValue.flags).indexOf("g") === -1) {
            throw new TypeError("String.replaceAll requires a global regular expression");
          }
          var replace = typeof Symbol !== "undefined" && Symbol.replace ? searchValue[Symbol.replace] : undefined;
          if (replace !== undefined && replace !== null) {
            if (typeof replace !== "function") throw new TypeError("Symbol.replace must be a function");
            return replace.call(searchValue, receiver, replaceValue);
          }
        }
        var search = text(searchValue);
        var escaped = "";
        var special = "\\\\^$.*+?()[]{}|";
        for (var index = 0; index < search.length; index += 1) {
          var character = search.charAt(index);
          escaped += special.indexOf(character) !== -1 ? "\\\\" + character : character;
        }
        return text(receiver).replace(new RegExp(escaped, "g"), replaceValue);
      }
    });
  }

  root.classList.add("capacitor-native", nativeIOS ? "capacitor-ios" : "capacitor-android");
  root.setAttribute("data-native-startup-platform", nativeIOS ? "ios" : "android");
  var androidMatch = /Android\\s+(\\d+)/i.exec(ua);
  var engineMatch = /(?:Chrome|CriOS)\\/(\\d+)/i.exec(ua);
  var androidVersion = androidMatch ? Number(androidMatch[1]) : null;
  var engineVersion = engineMatch ? Number(engineMatch[1]) : null;
  var css = window.CSS;
  if (nativeIOS) root.setAttribute("data-native-unregistered-properties", css && typeof css.registerProperty === "function" ? "false" : "true");
  var legacy83 = nativeAndroid && ((engineVersion !== null && engineVersion < 88) || !(css && css.supports && css.supports("selector(:where(*))")));
  function supports(property, value) {
    return !!(css && css.supports && css.supports(property, value));
  }
  if (nativeAndroid) {
    root.classList.toggle("android-webview-83", legacy83);
    var rendering = supports("filter", "none") && supports("mix-blend-mode", "normal") &&
      (supports("backdrop-filter", "blur(1px)") || supports("-webkit-backdrop-filter", "blur(1px)")) &&
      (supports("mask-image", "linear-gradient(#000, #000)") || supports("-webkit-mask-image", "linear-gradient(#000, #000)"));
    var override = "";
    try { override = (localStorage.getItem("yummy-go-rendering-compat") || "").replace(/^\\s+|\\s+$/g, "").toLowerCase(); } catch (_) {}
    var compat = override === "on" || (override !== "off" &&
      ((androidVersion !== null && androidVersion <= 11) || (engineVersion !== null && engineVersion < 100) || !rendering));
    root.classList.toggle("android-webview-compat", compat);
    root.classList.toggle("swan1-legacy-colors", /\\(Linux;\\s*Android\\s+\\d+;\\s*Swan 1 Build\\/[^;]+;\\s*wv\\)/i.test(ua));
    root.setAttribute("data-android-webview-compat", compat ? "on" : "off");
  }
  root.setAttribute("data-native-startup", "loading");
  // Desktop-style iPad UAs may report a macOS version; never label it as iOS.
  var iosMatch = /(?:CPU(?: iPhone)? OS|iPhone OS)\\s+(\\d+(?:[_.]\\d+)*)/i.exec(ua);
  var diagnostic = nativeIOS ? "iOS" + (iosMatch ? " " + iosMatch[1].replace(/_/g, ".") : "") + " WKWebView"
    : "WebView" + (engineVersion !== null ? " " + engineVersion : "");

  var ready = false;
  var reactReady = false;
  var timeout = null;
  var retrying = false;
  var finishRetry = null;
  // CSS.supports accepts selector() as a single argument, unlike property tests.
  var unsupported = nativeAndroid && ((engineVersion !== null && engineVersion < ${LEGACY_ANDROID_WEBVIEW_MIN_VERSION}) || !(css && css.supports && css.supports("selector(*)")));

  function updateDiagnostic() {
    var version = document.getElementById("native-startup-version");
    if (version) version.textContent = diagnostic;
  }

  function showFailure(state) {
    if (ready) return;
    root.setAttribute("data-native-startup", state);
    updateDiagnostic();
    var heading = document.getElementById("native-startup-heading");
    if (heading && heading.focus) heading.focus();
  }
  function finishIfReady() {
    if (ready) return true;
    if (!reactReady || unsupported) return false;
    // React can mount before the stylesheet arrives. A later CSS load must
    // recover the initial screen without requiring a second React commit.
    var computed = window.getComputedStyle(root);
    var styles = computed.getPropertyValue("--yummy-go-styles-ready");
    if (styles.replace(/\\s/g, "") !== "1") return false;
    // A cached stylesheet from the previous Chrome 88 build lacks the selector
    // fallback. Keep the recovery screen until this engine's CSS actually loads.
    if (legacy83 && computed.getPropertyValue("--yummy-go-legacy83-ready").replace(/\\s/g, "") !== "1") return false;
    ready = true;
    if (timeout !== null) window.clearTimeout(timeout);
    if (finishRetry) finishRetry();
    root.setAttribute("data-native-startup", "ready");
    window.removeEventListener("${NATIVE_STARTUP_READY_EVENT}", onReady);
    window.removeEventListener("error", onRuntimeError);
    document.removeEventListener("load", onAssetLoad, true);
    document.removeEventListener("error", onAssetError, true);
    document.removeEventListener("click", onRetry);
    // Native navigation watchdogs wait for both React and this document's CSS,
    // rather than hiding their recovery UI on the earlier React-ready event.
    var complete = document.createEvent("Event");
    complete.initEvent("${NATIVE_STARTUP_COMPLETE_EVENT}", false, false);
    window.dispatchEvent(complete);
    return true;
  }
  function onReady() {
    reactReady = true;
    finishIfReady();
  }
  function startupAssetUrl(url) {
    if (typeof url !== "string") return "";
    return url.indexOf("/_next/static/") === 0 || url.indexOf(window.location.origin + "/_next/static/") === 0 ? url : "";
  }
  function startupAsset(event) {
    var target = event.target;
    if (!target || (target.tagName !== "SCRIPT" && target.tagName !== "LINK")) return "";
    return startupAssetUrl(target.src || target.href);
  }
  function onAssetLoad(event) {
    if (startupAsset(event)) finishIfReady();
  }
  function onAssetError(event) {
    if (startupAsset(event)) showFailure(unsupported ? "unsupported" : "failed");
  }
  function onRuntimeError(event) {
    if (event && startupAssetUrl(event.filename)) showFailure(unsupported ? "unsupported" : "failed");
  }
  function onRetry(event) {
    if (!event.target || event.target.id !== "native-startup-retry" || ready || retrying) return;
    retrying = true;
    if (!nativeIOS || typeof window.fetch !== "function") {
      window.location.reload();
      return;
    }
    // WebKit can retain a failed preloaded script across ordinary reloads.
    // Only explicit Retry refreshes this document's own bootstrap preloads;
    // consuming the body completes the cache write before the normal reload.
    var links = document.querySelectorAll('link[rel="preload"][as="script"]');
    var urls = [];
    for (var index = 0; index < links.length && urls.length < 4; index += 1) {
      var url = startupAssetUrl(links[index].href);
      if (url && urls.indexOf(url) === -1) urls.push(url);
    }
    if (!urls.length) {
      window.location.reload();
      return;
    }
    var controller = null;
    try { if (typeof window.AbortController === "function") controller = new window.AbortController(); } catch (_) {}
    var pending = urls.length;
    var finished = false;
    var retryTimer = null;
    finishRetry = function () {
      if (finished) return;
      finished = true;
      finishRetry = null;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      try { if (controller) controller.abort(); } catch (_) {}
      if (!ready) window.location.reload();
    };
    var finish = finishRetry;
    retryTimer = window.setTimeout(finish, 8000);
    function settled() {
      if (finished) return;
      pending -= 1;
      if (pending === 0) finish();
    }
    for (var asset = 0; asset < urls.length; asset += 1) {
      try {
        window.fetch(urls[asset], {
          method: "GET", mode: "same-origin", cache: "reload", credentials: "same-origin",
          signal: controller ? controller.signal : undefined
        }).then(function (response) {
          if (!finished) return response.text();
        }).then(settled, settled);
      } catch (_) { settled(); }
    }
  }
  function start() {
    document.removeEventListener("DOMContentLoaded", start);
    updateDiagnostic();
    if (!ready && unsupported) showFailure("unsupported");
  }
  window.addEventListener("${NATIVE_STARTUP_READY_EVENT}", onReady);
  window.addEventListener("error", onRuntimeError);
  // Resource load events stop at document; they do not reach window capture.
  document.addEventListener("load", onAssetLoad, true);
  document.addEventListener("error", onAssetError, true);
  document.addEventListener("click", onRetry);
  // DOMContentLoaded can itself wait on a hung deferred bundle. Bound startup
  // from this independent script; readiness never waits on auth or API calls.
  if (unsupported) showFailure("unsupported");
  else timeout = window.setTimeout(function () { if (!finishIfReady()) showFailure("failed"); }, ${NATIVE_STARTUP_TIMEOUT_MS});
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
`;

// The error screen must remain readable when the external Tailwind stylesheet
// cannot load or parse. These scoped platform styles reuse theme tokens when
// available and supply the same light-theme values when CSS is unavailable.
export const nativeStartupStyles = `
html.capacitor-native, html.capacitor-native body {
  background-color: var(--background, #f5f7fa);
}
#native-startup-fallback { display: none; }
html[data-native-startup="failed"] #native-startup-fallback,
html[data-native-startup="unsupported"] #native-startup-fallback {
  display: flex; position: fixed; top: 0; right: 0; bottom: 0; left: 0;
  z-index: 2147483647; box-sizing: border-box; align-items: center; justify-content: center;
  overflow: auto; padding: 24px; background: var(--background, #f5f7fa);
  color: var(--foreground, #1f2937); font-family: var(--font-lao-ui, sans-serif);
}
#native-startup-fallback section { max-width: 440px; text-align: center; }
#native-startup-fallback h1 { margin: 0 0 16px; font-size: 22px; line-height: 1.5; }
#native-startup-fallback p { margin: 0 0 16px; font-size: 16px; line-height: 1.7; }
#native-startup-fallback [data-startup-copy="unsupported"] { display: none; }
html[data-native-startup="unsupported"] #native-startup-fallback [data-startup-copy="failed"] { display: none; }
html[data-native-startup="unsupported"] #native-startup-fallback [data-startup-copy="unsupported"] { display: block; }
html.capacitor-ios #native-startup-fallback [data-startup-platform="android"],
html:not(.capacitor-ios) #native-startup-fallback [data-startup-platform="ios"] { display: none; }
#native-startup-retry {
  min-height: 48px; padding: 12px 24px; border: 2px solid currentColor; border-radius: 8px;
  background: var(--primary, #007956); color: var(--primary-foreground, #ecfdf5);
  font: inherit; cursor: pointer;
}
`;
