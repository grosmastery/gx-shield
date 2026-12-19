const $ = (id) => document.getElementById(id);

let currentTab = null;
let currentHost = null;

function hostMatches(host, domain) {
  return host === domain || host.endsWith("." + domain);
}

function baseDomain(host) {
  return host.replace(/^www\./, "");
}

async function render() {
  const { enabled = true, whitelist = [], totalBlocked = 0 } = await chrome.storage.local.get([
    "enabled",
    "whitelist",
    "totalBlocked",
  ]);

  $("enabled").checked = enabled;
  $("totalCount").textContent = totalBlocked.toLocaleString("uk-UA");
  $("wlCount").textContent = whitelist.length;
  $("version").textContent = "v" + chrome.runtime.getManifest().version;

  const isWeb = currentHost && /^https?:/.test(currentTab?.url || "");
  const listed = isWeb && whitelist.find((d) => hostMatches(currentHost, d));

  $("host").textContent = isWeb ? currentHost : "службова сторінка";
  const status = $("status");
  status.classList.remove("off", "paused");
  if (!enabled) {
    status.classList.add("off");
    $("statusTitle").textContent = "Захист вимкнено";
  } else if (listed) {
    status.classList.add("paused");
    $("statusTitle").textContent = "Сайт у білому списку";
  } else {
    $("statusTitle").textContent = "Захист увімкнено";
  }

  const btn = $("siteToggle");
  btn.disabled = !isWeb || !enabled;
  btn.textContent = listed ? "Знову блокувати на цьому сайті" : "Не блокувати на цьому сайті";
  btn.dataset.listed = listed || "";

  // Список
  const ul = $("whitelist");
  ul.innerHTML = "";
  if (!whitelist.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "порожньо";
    ul.appendChild(li);
  }
  for (const d of whitelist) {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = d;
    const rm = document.createElement("button");
    rm.textContent = "✕";
    rm.title = "Прибрати";
    rm.addEventListener("click", () => setWhitelist(whitelist.filter((x) => x !== d)));
    li.append(span, rm);
    ul.appendChild(li);
  }

  // Лічильник для вкладки
  if (currentTab && enabled) {
    try {
      const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({ tabId: currentTab.id });
      const blocked = rulesMatchedInfo.filter((r) => r.rule.rulesetId !== "_dynamic").length;
      $("tabCount").textContent = blocked.toLocaleString("uk-UA");
    } catch (e) {
      $("tabCount").textContent = "—";
    }
  } else {
    $("tabCount").textContent = "0";
  }
}

async function setWhitelist(list) {
  await chrome.storage.local.set({ whitelist: [...new Set(list)].sort() });
  $("reload").hidden = false;
  render();
}

$("enabled").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ enabled: e.target.checked });
  $("reload").hidden = false;
  render();
});

$("siteToggle").addEventListener("click", async () => {
  const { whitelist = [] } = await chrome.storage.local.get("whitelist");
  const listed = $("siteToggle").dataset.listed;
  if (listed) {
    await setWhitelist(whitelist.filter((d) => d !== listed));
  } else {
    await setWhitelist([...whitelist, baseDomain(currentHost)]);
  }
});

$("reload").addEventListener("click", () => {
  if (currentTab) chrome.tabs.reload(currentTab.id);
  window.close();
});

$("whitelistLink").addEventListener("click", (e) => {
  e.preventDefault();
  $("whitelistPanel").hidden = !$("whitelistPanel").hidden;
});

(async () => {
  [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    currentHost = currentTab?.url ? new URL(currentTab.url).hostname : null;
  } catch (e) {
    currentHost = null;
  }
  render();
})();
