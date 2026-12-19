// GX Shield — фоновий скрипт (service worker, Manifest V3)

const RULESETS = ["custom", "easylist", "ruadlist"];
const DEFAULTS = { enabled: true, whitelist: [], totalBlocked: 0 };
const WHITELIST_RULE_ID = 1;

// ---------------------------------------------------------------------------
// Налаштування
// ---------------------------------------------------------------------------
async function getSettings() {
  return chrome.storage.local.get(DEFAULTS);
}

function hostMatches(host, domain) {
  return host === domain || host.endsWith("." + domain);
}

function isWhitelisted(host, whitelist) {
  return whitelist.some((d) => hostMatches(host, d));
}

// Застосування налаштувань виконується послідовно, щоб уникнути гонок
let applyChain = Promise.resolve();
function applySettings() {
  applyChain = applyChain.then(doApplySettings).catch((e) => console.warn("[GX Shield] apply", e));
  return applyChain;
}

async function doApplySettings() {
  const { enabled, whitelist } = await getSettings();

  // 1. Мережеві правила
  await chrome.declarativeNetRequest.updateEnabledRulesets(
    enabled ? { enableRulesetIds: RULESETS } : { disableRulesetIds: RULESETS }
  );

  // 2. Білий список — динамічне правило allowAllRequests з найвищим пріоритетом
  const old = await chrome.declarativeNetRequest.getDynamicRules();
  const addRules =
    enabled && whitelist.length
      ? [
          {
            id: WHITELIST_RULE_ID,
            priority: 100000,
            action: { type: "allowAllRequests" },
            condition: { requestDomains: whitelist, resourceTypes: ["main_frame", "sub_frame"] },
          },
        ]
      : [];
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: old.map((r) => r.id),
    addRules,
  });

  // 3. Скрипти для плеєрів
  await registerPlayerScripts(enabled, whitelist);

  // 4. Значок
  await chrome.declarativeNetRequest.setExtensionActionOptions({
    displayActionCountAsBadgeText: enabled,
  });
  await chrome.action.setBadgeBackgroundColor({ color: "#fa1e4e" });
  await chrome.action.setBadgeText({ text: enabled ? "" : "OFF" });

  cssCache.clear();
}

async function registerPlayerScripts(enabled, whitelist) {
  const existing = await chrome.scripting.getRegisteredContentScripts();
  if (existing.length) {
    await chrome.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) });
  }
  if (!enabled) return;

  const excludeMatches = whitelist.flatMap((d) => [`*://${d}/*`, `*://*.${d}/*`]);
  await chrome.scripting.registerContentScripts([
    {
      id: "player-isolated",
      js: ["content/player.js"],
      matches: ["<all_urls>"],
      excludeMatches,
      allFrames: true,
      runAt: "document_start",
    },
    {
      id: "youtube-main",
      js: ["content/youtube-main.js"],
      matches: ["*://*.youtube.com/*", "*://*.youtube-nocookie.com/*"],
      excludeMatches,
      allFrames: true,
      runAt: "document_start",
      world: "MAIN",
    },
  ]);
}

chrome.runtime.onInstalled.addListener(applySettings);
chrome.runtime.onStartup.addListener(applySettings);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.enabled || changes.whitelist)) applySettings();
});

// ---------------------------------------------------------------------------
// Косметичне фільтрування — CSS вставляється в кожен фрейм при його завантаженні
// ---------------------------------------------------------------------------
let cosmeticPromise = null;
function loadCosmetic() {
  if (!cosmeticPromise) {
    cosmeticPromise = fetch(chrome.runtime.getURL("filters/cosmetic.json"))
      .then((r) => r.json())
      .then((data) => {
        data.genericCss = buildCss(data.generic);
        data.nohideSet = new Set(data.nohide);
        data.generichideSet = new Set(data.generichide);
        return data;
      });
  }
  return cosmeticPromise;
}

// Групуємо селектори пачками: невалідний селектор «вбиває» лише свою пачку
function buildCss(selectors, chunk = 80) {
  let css = "";
  for (let i = 0; i < selectors.length; i += chunk) {
    css += selectors.slice(i, i + chunk).join(",\n") + "{display:none!important}\n";
  }
  return css;
}

function suffixes(host) {
  const parts = host.split(".");
  const out = [];
  for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join("."));
  return out;
}

const cssCache = new Map();
async function cssForHost(host) {
  if (cssCache.has(host)) return cssCache.get(host);
  const data = await loadCosmetic();
  const doms = suffixes(host);

  if (doms.some((d) => data.nohideSet.has(d))) {
    cssCache.set(host, "");
    return "";
  }

  const exceptions = new Set();
  const specific = [];
  for (const d of doms) {
    (data.exceptions[d] || []).forEach((s) => exceptions.add(s));
    (data.specific[d] || []).forEach((s) => specific.push(s));
  }

  let css;
  const noGeneric = doms.some((d) => data.generichideSet.has(d));
  if (noGeneric) {
    css = "";
  } else if (exceptions.size === 0) {
    css = data.genericCss;
  } else {
    css = buildCss(data.generic.filter((s) => !exceptions.has(s)));
  }
  css += buildCss(specific.filter((s) => !exceptions.has(s)));

  if (cssCache.size > 200) cssCache.clear();
  cssCache.set(host, css);
  return css;
}

chrome.webNavigation.onCommitted.addListener(async (details) => {
  if (!/^https?:/.test(details.url)) return;
  try {
    const { enabled, whitelist } = await getSettings();
    if (!enabled) return;

    const host = new URL(details.url).hostname;
    let topHost = host;
    if (details.frameId !== 0) {
      const top = await chrome.webNavigation.getFrame({ tabId: details.tabId, frameId: 0 }).catch(() => null);
      if (top && top.url) topHost = new URL(top.url).hostname;
    }
    if (isWhitelisted(topHost, whitelist)) return;

    const css = await cssForHost(host);
    if (!css) return;
    await chrome.scripting.insertCSS({
      target: { tabId: details.tabId, frameIds: [details.frameId] },
      css,
      origin: "USER",
    });
  } catch (e) {
    // вкладку могли закрити або сторінка недоступна (chrome://, магазин розширень) — ігноруємо
  }
});

// ---------------------------------------------------------------------------
// Лічильник заблокованого (доступний для розпакованих розширень)
// ---------------------------------------------------------------------------
let pendingCount = 0;
let flushTimer = null;
function flushCount() {
  flushTimer = null;
  const add = pendingCount;
  pendingCount = 0;
  chrome.storage.local.get({ totalBlocked: 0 }).then(({ totalBlocked }) =>
    chrome.storage.local.set({ totalBlocked: totalBlocked + add })
  );
}

if (chrome.declarativeNetRequest.onRuleMatchedDebug) {
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener((info) => {
    if (info.rule.rulesetId === "_dynamic") return; // білий список — не рахуємо
    pendingCount++;
    if (!flushTimer) flushTimer = setTimeout(flushCount, 2000);
  });
}

// Повідомлення від popup / контент-скриптів
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "skippedAd") {
    pendingCount++;
    if (!flushTimer) flushTimer = setTimeout(flushCount, 2000);
  }
  return false;
});
