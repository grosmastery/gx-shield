// GX Shield — заглушка Google IMA SDK.
// Підставляється замість imasdk.googleapis.com/js/sdkloader/ima3.js.
// Будь-який запит реклами одразу завершується помилкою «немає реклами»,
// тож плеєр пропускає прерол і запускає основне відео.
(function () {
  "use strict";
  if (window.google && window.google.ima && window.google.ima.__gxShield) return;

  const noop = function () {};

  class Emitter {
    constructor() {
      this._listeners = new Map();
    }
    addEventListener(types, fn, capture, scope) {
      for (const t of [].concat(types)) {
        if (!this._listeners.has(t)) this._listeners.set(t, []);
        this._listeners.get(t).push({ fn, scope });
      }
    }
    removeEventListener(types, fn) {
      for (const t of [].concat(types)) {
        const arr = this._listeners.get(t);
        if (arr) this._listeners.set(t, arr.filter((l) => l.fn !== fn));
      }
    }
    _emit(type, event) {
      for (const l of this._listeners.get(type) || []) {
        try {
          l.fn.call(l.scope || this, event);
        } catch (e) {
          console.error(e);
        }
      }
    }
  }

  class AdError {
    constructor(message, code, type) {
      this.message = message;
      this.errorCode = code;
      this.type = type;
    }
    getErrorCode() { return this.errorCode; }
    getVastErrorCode() { return this.errorCode; }
    getMessage() { return this.message; }
    getType() { return this.type; }
    getInnerError() { return null; }
    toString() { return "AdError " + this.errorCode + ": " + this.message; }
  }
  AdError.ErrorCode = {
    VAST_EMPTY_RESPONSE: 1009,
    VAST_NO_ADS_AFTER_WRAPPER: 303,
    UNKNOWN_ERROR: 900,
    FAILED_TO_REQUEST_ADS: 1005,
    VAST_LOAD_TIMEOUT: 301,
  };
  AdError.Type = { AD_LOAD: "adLoadError", AD_PLAY: "adPlayError" };

  class AdErrorEvent {
    constructor(error, ctx) {
      this.error = error;
      this.userRequestContext = ctx;
      this.type = AdErrorEvent.Type.AD_ERROR;
    }
    getError() { return this.error; }
    getUserRequestContext() { return this.userRequestContext || {}; }
  }
  AdErrorEvent.Type = { AD_ERROR: "adError" };

  class AdEvent {
    constructor(type) { this.type = type; }
    getAd() { return null; }
    getAdData() { return {}; }
  }
  AdEvent.Type = {
    AD_BREAK_READY: "adBreakReady", AD_BUFFERING: "adBuffering", AD_CAN_PLAY: "adCanPlay",
    AD_METADATA: "adMetadata", AD_PROGRESS: "adProgress", ALL_ADS_COMPLETED: "allAdsCompleted",
    CLICK: "click", COMPLETE: "complete", CONTENT_PAUSE_REQUESTED: "contentPauseRequested",
    CONTENT_RESUME_REQUESTED: "contentResumeRequested", DURATION_CHANGE: "durationChange",
    FIRST_QUARTILE: "firstQuartile", IMPRESSION: "impression", INTERACTION: "interaction",
    LINEAR_CHANGED: "linearChanged", LOADED: "loaded", LOG: "log", MIDPOINT: "midpoint",
    PAUSED: "pause", RESUMED: "resume", SKIPPABLE_STATE_CHANGED: "skippableStateChanged",
    SKIPPED: "skip", STARTED: "start", THIRD_QUARTILE: "thirdQuartile", USER_CLOSE: "userClose",
    VIDEO_CLICKED: "videoClicked", VIDEO_ICON_CLICKED: "videoIconClicked",
    VOLUME_CHANGED: "volumeChange", VOLUME_MUTED: "mute",
  };

  class AdsManagerLoadedEvent {
    constructor() { this.type = AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED; }
    getAdsManager() { return new AdsManager(); }
    getUserRequestContext() { return {}; }
  }
  AdsManagerLoadedEvent.Type = { ADS_MANAGER_LOADED: "adsManagerLoaded" };

  class AdsManager extends Emitter {
    init() {}
    start() {
      setTimeout(() => {
        this._emit(AdEvent.Type.CONTENT_RESUME_REQUESTED, new AdEvent(AdEvent.Type.CONTENT_RESUME_REQUESTED));
        this._emit(AdEvent.Type.ALL_ADS_COMPLETED, new AdEvent(AdEvent.Type.ALL_ADS_COMPLETED));
      }, 0);
    }
    stop() {} skip() {} pause() {} resume() {} destroy() {} resize() {} collapse() {} expand() {}
    focus() {} discardAdBreak() {} updateAdsRenderingSettings() {} configureAdsManager() {}
    clicked() {} setVolume() {}
    getVolume() { return 1; }
    getRemainingTime() { return 0; }
    getAdSkippableState() { return false; }
    getCuePoints() { return []; }
    getCurrentAd() { return null; }
    isCustomClickTrackingUsed() { return false; }
    isCustomPlaybackUsed() { return false; }
  }

  class AdsLoader extends Emitter {
    constructor() {
      super();
      this._settings = new ImaSdkSettings();
    }
    requestAds(request, userRequestContext) {
      setTimeout(() => {
        const err = new AdError("No ads (GX Shield)", AdError.ErrorCode.VAST_EMPTY_RESPONSE, AdError.Type.AD_LOAD);
        this._emit(AdErrorEvent.Type.AD_ERROR, new AdErrorEvent(err, userRequestContext));
      }, 0);
    }
    contentComplete() {}
    destroy() {}
    getSettings() { return this._settings; }
    getVersion() { return ima.VERSION; }
  }

  class AdDisplayContainer {
    constructor() {}
    initialize() {}
    destroy() {}
  }

  class AdsRequest {
    constructor() {
      this.adTagUrl = "";
      this.adsResponse = null;
    }
    setAdWillAutoPlay() {}
    setAdWillPlayMuted() {}
    setContinuousPlayback() {}
  }

  class AdsRenderingSettings {
    constructor() {
      this.restoreCustomPlaybackStateOnAdBreakComplete = false;
      this.enablePreloading = false;
      this.uiElements = null;
    }
  }

  class ImaSdkSettings {
    constructor() {
      this._s = { locale: "en", numRedirects: 4, playerType: "", playerVersion: "", ppid: "" };
    }
    getCompanionBackfill() { return "always"; }
    getDisableCustomPlaybackForIOS10Plus() { return false; }
    getFeatureFlags() { return {}; }
    getLocale() { return this._s.locale; }
    getNumRedirects() { return this._s.numRedirects; }
    getPlayerType() { return this._s.playerType; }
    getPlayerVersion() { return this._s.playerVersion; }
    getPpid() { return this._s.ppid; }
    isCookiesEnabled() { return true; }
    setAutoPlayAdBreaks() {} setCompanionBackfill() {} setCookiesEnabled() {}
    setDisableCustomPlaybackForIOS10Plus() {} setFeatureFlags() {} setSessionId() {}
    setVpaidAllowed() {} setVpaidMode() {}
    setLocale(v) { this._s.locale = v; }
    setNumRedirects(v) { this._s.numRedirects = v; }
    setPlayerType(v) { this._s.playerType = v; }
    setPlayerVersion(v) { this._s.playerVersion = v; }
    setPpid(v) { this._s.ppid = v; }
  }
  ImaSdkSettings.CompanionBackfillMode = { ALWAYS: "always", ON_MASTER_AD: "on_master_ad" };
  ImaSdkSettings.VpaidMode = { DISABLED: 0, ENABLED: 1, INSECURE: 2 };

  class CompanionAdSelectionSettings {}
  CompanionAdSelectionSettings.CreativeType = { ALL: "All", FLASH: "Flash", IMAGE: "Image" };
  CompanionAdSelectionSettings.ResourceType = { ALL: "All", HTML: "Html", IFRAME: "IFrame", STATIC: "Static" };
  CompanionAdSelectionSettings.SizeCriteria = { IGNORE: "IgnoreSize", SELECT_EXACT_MATCH: "SelectExactMatch", SELECT_NEAR_MATCH: "SelectNearMatch" };

  const ima = {
    __gxShield: true,
    VERSION: "3.999.0",
    AdCuePoints: class { getCuePoints() { return []; } },
    AdDisplayContainer,
    AdError,
    AdErrorEvent,
    AdEvent,
    AdsLoader,
    AdsManager,
    AdsManagerLoadedEvent,
    AdsRenderingSettings,
    AdsRequest,
    CompanionAdSelectionSettings,
    ImaSdkSettings,
    OmidAccessMode: { DOMAIN: "domain", FULL: "full", LIMITED: "limited" },
    OmidVerificationVendor: {},
    UiElements: { AD_ATTRIBUTION: "adAttribution", COUNTDOWN: "countdown" },
    UniversalAdIdInfo: class {},
    ViewMode: { FULLSCREEN: "fullscreen", NORMAL: "normal" },
    settings: new ImaSdkSettings(),
    dai: { api: {} },
    getUserRequestContext: noop,
  };

  window.google = window.google || {};
  window.google.ima = ima;
})();
