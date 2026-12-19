// GX Shield — реклама у відеоплеєрах (ізольований світ, усі фрейми)
// Мережеві правила вже блокують більшість VAST/IMA-реклами. Цей скрипт — друга лінія:
// автоматично натискає «Пропустити», перемотує рекламні ролики та прибирає оверлеї над плеєром.
(() => {
  if (window.__gxShieldPlayer) return;
  window.__gxShieldPlayer = true;

  const host = location.hostname;
  const isYouTube = /(^|\.)youtube(-nocookie)?\.com$/.test(host);

  // Кнопки «Пропустити рекламу» популярних плеєрів
  const SKIP_SELECTORS = [
    ".ytp-skip-ad-button",
    ".ytp-ad-skip-button",
    ".ytp-ad-skip-button-modern",
    ".ytp-ad-skip-button-slot button",
    ".videoAdUiSkipButton",
    ".jw-skip.jw-skippable",
    ".vjs-ima-skip-button",
    ".vast-skip-button",
    ".vast-blocker-skip",
    ".fp-ad-skip",
    ".plyr__ads-skip",
    ".ad-skip-button",
    ".skip-ad-button",
    "[data-gx-skip]",
  ].join(",");

  // Ознаки, що плеєр зараз крутить рекламу
  const AD_PLAYING_SELECTORS = [
    ".html5-video-player.ad-showing",
    ".jw-flag-ads",
    ".vjs-ad-playing",
    ".fp-ad",
    ".plyr--ad",
  ].join(",");

  // Рекламні оверлеї / iframe над відео
  const OVERLAY_SELECTORS = [
    'iframe[src*="/vast/"]',
    'iframe[src*="vpaid"]',
    'iframe[src*="traffmovie."]',
    ".ytp-ad-overlay-container",
    ".ytp-ad-overlay-slot",
    ".video-ads .ytp-ad-overlay-image",
  ].join(",");

  function isVisible(el) {
    if (!el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  const fastForwarded = new WeakSet();

  function handleAdVideo(container) {
    const video = container.querySelector("video");
    if (!video) return;
    if (!fastForwarded.has(video)) {
      fastForwarded.add(video);
      video.dataset.gxWasMuted = video.muted ? "1" : "0";
      try {
        chrome.runtime.sendMessage({ type: "skippedAd" });
      } catch (e) {}
    }
    video.muted = true;
    if (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.2) {
      video.currentTime = video.duration - 0.1;
    }
    video.playbackRate = 16;
    if (video.paused) video.play().catch(() => {});
  }

  function restoreVideos(root) {
    for (const video of root.querySelectorAll("video")) {
      if (fastForwarded.has(video)) {
        fastForwarded.delete(video);
        video.playbackRate = 1;
        if (video.dataset.gxWasMuted === "0") video.muted = false;
        delete video.dataset.gxWasMuted;
      }
    }
  }

  function tick() {
    // 1. Натискаємо «Пропустити»
    for (const btn of document.querySelectorAll(SKIP_SELECTORS)) {
      if (isVisible(btn)) btn.click();
    }

    // 2. Перемотуємо рекламний ролик, якщо плеєр показує рекламу.
    //    Лише на YouTube: там ознака .ad-showing надійна. В інших плеєрах той самий
    //    <video> може бути основним фільмом, тож там тільки натискаємо «Пропустити».
    if (isYouTube) {
      const adPlayers = document.querySelectorAll(AD_PLAYING_SELECTORS);
      adPlayers.forEach(handleAdVideo);
      if (!adPlayers.length) restoreVideos(document);
    }

    // 3. Прибираємо рекламні оверлеї
    for (const el of document.querySelectorAll(OVERLAY_SELECTORS)) {
      el.remove();
    }

    // 4. YouTube: закриваємо банери-оверлеї та «спонсорські» блоки
    if (isYouTube) {
      for (const el of document.querySelectorAll(
        "ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-sparkles-web-renderer, " +
          "ytd-player-legacy-desktop-watch-ads-renderer, ytd-banner-promo-renderer, #player-ads, #masthead-ad"
      )) {
        el.remove();
      }
    }
  }

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      tick();
    });
  }

  function start() {
    tick();
    new MutationObserver(schedule).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
    // Підстраховка: деякі плеєри міняють стан без мутацій DOM
    setInterval(() => {
      if (document.querySelector("video")) tick();
    }, 500);
  }

  if (document.documentElement) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
