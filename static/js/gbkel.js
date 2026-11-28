(() => {
  const GA_MEASUREMENT_ID = "G-EDCB7MNEED";
  const PROXY_ORIGIN = "https://cdn.guilherr.me";
  const ANALYTICS_SCRIPT_URL = `${PROXY_ORIGIN}/assets/boot.js?id=${GA_MEASUREMENT_ID}`;
  const ADSENSE_SCRIPT_URL = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8181695516957399";
  const UNO_WIDGET_SCRIPT_URL = "https://uno.guilherr.me/widget.js";
  const UNO_WIDGET_LAYOUT = "tab";
  const LEGACY_UNO_CACHE_KEY = "@uno-game-sw-cache";
  const LEGACY_UNO_CACHE_VERSION = "11";
  const DATA_LAYER_NAME = "dataLayer";
  const RESERVED_EVENT_PREFIX = "gtm.";
  const LOCAL_HOST_PATTERN = /^(localhost|127(\.\d+){3}|\[?::1\]?|.+\.(localhost|local))$/;
  const DEBUG_QUERY_PATTERN = /[?&]gbkel_debug(=|&|$)/;
  const PLAIN_OBJECT_TAG = "[object Object]";

  const createScript = (url, attributes = {}) => {
    const script = document.createElement("script");
    script.src = url;
    Object.entries(attributes).forEach(([name, value]) => script.setAttribute(name, value));
    return script;
  };

  const isLocalVisit = () => LOCAL_HOST_PATTERN.test(window.location.hostname)
    && !DEBUG_QUERY_PATTERN.test(window.location.search);

  const isSiteEvent = (entry) => Object.prototype.toString.call(entry) === PLAIN_OBJECT_TAG
    && typeof entry.event === "string"
    && !entry.event.startsWith(RESERVED_EVENT_PREFIX);

  const sendSiteEvent = (entry) => {
    if (!isSiteEvent(entry)) {
      return;
    }
    const { event: eventName, ...parameters } = entry;
    window.gtag("event", eventName, parameters);
  };

  const connectDataLayer = () => {
    const dataLayer = window[DATA_LAYER_NAME];
    const pushToDataLayer = dataLayer.push.bind(dataLayer);
    dataLayer.forEach(sendSiteEvent);
    dataLayer.push = (...entries) => {
      const length = pushToDataLayer(...entries);
      entries.forEach(sendSiteEvent);
      return length;
    };
  };

  const loadAnalytics = () => {
    window[DATA_LAYER_NAME] = window[DATA_LAYER_NAME] || [];
    // Why: gtag.js only reads `arguments` objects from the data layer; a pushed array is ignored.
    window.gtag = function gtag() {
      window[DATA_LAYER_NAME].push(arguments);
    };
    window.gtag("js", new Date());
    window.gtag("config", GA_MEASUREMENT_ID);
    const script = createScript(ANALYTICS_SCRIPT_URL, { async: "" });
    // Why: gtag.js wraps `dataLayer.push` when it loads; wrapping it after the load keeps both wrappers running.
    script.addEventListener("load", connectDataLayer);
    document.head.append(script);
  };

  const loadAdsense = () => {
    document.head.append(createScript(ADSENSE_SCRIPT_URL, { async: "", crossorigin: "anonymous" }));
  };

  const loadUnoWidget = () => {
    document.head.append(createScript(UNO_WIDGET_SCRIPT_URL, { "defer": "", "data-layout": UNO_WIDGET_LAYOUT }));
  };

  const markLegacyUnoCacheCurrent = () => {
    try {
      window.localStorage.setItem(LEGACY_UNO_CACHE_KEY, LEGACY_UNO_CACHE_VERSION);
      return true;
    } catch {
      // Why: storage that refuses writes would reload the page on every visit.
      return false;
    }
  };

  const isLegacyUnoCacheOutdated = () => {
    try {
      return window.localStorage.getItem(LEGACY_UNO_CACHE_KEY) !== LEGACY_UNO_CACHE_VERSION;
    } catch {
      return false;
    }
  };

  const clearBrowserCaches = async () => {
    const cacheNames = await window.caches.keys();
    await Promise.all(cacheNames.map((cacheName) => window.caches.delete(cacheName)));
  };

  const refreshLegacyUnoCache = async () => {
    // @legacy: visitors of the old uno site kept its service worker caches; remove once no one has them.
    if (!isLegacyUnoCacheOutdated() || !markLegacyUnoCacheCurrent()) {
      return;
    }
    await clearBrowserCaches();
    window.location.reload();
  };

  const HOST_TO_TASKS = {
    "uno.guilherr.me": [refreshLegacyUnoCache],
    "zerod.guilherr.me": [loadUnoWidget],
    "pebo.guilherr.me": [loadUnoWidget],
  };

  const runTask = (task) => task();

  const startGbkel = () => {
    if (isLocalVisit()) {
      return;
    }
    loadAnalytics();
    loadAdsense();
    const hostTasks = HOST_TO_TASKS[window.location.hostname] ?? [];
    hostTasks.forEach(runTask);
  };

  startGbkel();
})();
