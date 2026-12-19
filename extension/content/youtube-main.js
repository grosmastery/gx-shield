// GX Shield — YouTube (світ сторінки, MAIN).
// Видаляє рекламні дані з відповіді плеєра ще до того, як плеєр їх прочитає.
// YouTube регулярно змінює формат — якщо реклама знову з'явиться, спрацює
// запасний механізм у content/player.js (перемотування та «Пропустити»).
(() => {
  if (window.__gxShieldYT) return;
  window.__gxShieldYT = true;

  const AD_KEYS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"];

  function prune(obj, depth = 0) {
    if (!obj || typeof obj !== "object" || depth > 4) return obj;
    try {
      for (const key of AD_KEYS) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) delete obj[key];
      }
      if (obj.playerResponse) prune(obj.playerResponse, depth + 1);
      if (Array.isArray(obj)) obj.forEach((o) => prune(o, depth + 1));
    } catch (e) {}
    return obj;
  }

  // JSON.parse
  const origParse = JSON.parse;
  JSON.parse = new Proxy(origParse, {
    apply(target, thisArg, args) {
      return prune(Reflect.apply(target, thisArg, args));
    },
  });

  // fetch(...).json()
  const origJson = Response.prototype.json;
  Response.prototype.json = new Proxy(origJson, {
    apply(target, thisArg, args) {
      return Reflect.apply(target, thisArg, args).then((data) => prune(data));
    },
  });

  // Початкові дані сторінки
  for (const name of ["ytInitialPlayerResponse", "playerResponse"]) {
    let value = window[name];
    try {
      Object.defineProperty(window, name, {
        configurable: true,
        get: () => value,
        set: (v) => {
          value = prune(v);
        },
      });
      if (value) prune(value);
    } catch (e) {}
  }
})();
