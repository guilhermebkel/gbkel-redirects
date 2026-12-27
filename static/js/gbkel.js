(() => {
  const GA_MEASUREMENT_ID = "G-EDCB7MNEED";
  const PROXY_ORIGIN = "https://cdn.guilherr.me";
  const ANALYTICS_SCRIPT_URL = `${PROXY_ORIGIN}/assets/boot.js?id=${GA_MEASUREMENT_ID}`;
  const UNO_WIDGET_SCRIPT_URL = "https://ultimatenostalgiaonline.com/widget.js";
  const UNO_WIDGET_LAYOUT = "tab";
  const DATA_LAYER_NAME = "dataLayer";
  const RESERVED_EVENT_PREFIX = "gtm.";
  const LOCAL_HOST_PATTERN = /^(localhost|127(\.\d+){3}|\[?::1\]?|.+\.(localhost|local))$/;
  const DEBUG_QUERY_PATTERN = /[?&]gbkel_debug(=|&|$)/;
  const PLAIN_OBJECT_TAG = "[object Object]";
  const PARAMETER_ATTRIBUTE_PREFIX = "data-track-param-";
  const CLICK_SELECTOR = "[data-track-event]";
  const HOVER_SELECTOR = "[data-track-hover]";
  const MIDDLE_BUTTON = 1;
  const MIN_HOVER_MS = 500;
  const MAX_HOVER_MS = 30000;
  const MAX_HOVERS_PER_ELEMENT = 5;
  const HOVER_ROUND_MS = 100;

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

  const loadUnoWidget = () => {
    document.head.append(createScript(UNO_WIDGET_SCRIPT_URL, { "defer": "", "data-layout": UNO_WIDGET_LAYOUT }));
  };

  const HOST_TO_TASKS = {
    "zerod.ultimatenostalgiaonline.com": [loadUnoWidget],
    "pebo.ultimatenostalgiaonline.com": [loadUnoWidget],
    "tilo.ultimatenostalgiaonline.com": [loadUnoWidget],
    "abstruct.ultimatenostalgiaonline.com": [loadUnoWidget],
  };

  const runTask = (task) => task();

  const track = (event, parameters = {}) => {
    window[DATA_LAYER_NAME] = window[DATA_LAYER_NAME] || [];
    window[DATA_LAYER_NAME].push({ event, locale: document.documentElement.lang, ...parameters });
  };

  const readOwnParameters = (element) => Object.fromEntries(
    Array.from(element.attributes)
      .filter((attribute) => attribute.name.startsWith(PARAMETER_ATTRIBUTE_PREFIX))
      .map((attribute) => [attribute.name.slice(PARAMETER_ATTRIBUTE_PREFIX.length).replaceAll("-", "_"), attribute.value]),
  );

  const readParameters = (element) => (element
    ? { ...readParameters(element.parentElement), ...readOwnParameters(element) }
    : {});

  const trackClick = (event) => {
    // Why: the main and the middle button open a link; a right click does not.
    if (event.button > MIDDLE_BUTTON) {
      return;
    }
    const target = event.target.closest(CLICK_SELECTOR);
    if (target) {
      track(target.getAttribute("data-track-event"), readParameters(target));
    }
  };

  const trackMiddleClick = (event) => {
    if (event.button === MIDDLE_BUTTON) {
      trackClick(event);
    }
  };

  const connectClicks = () => {
    document.addEventListener("click", trackClick);
    document.addEventListener("auxclick", trackMiddleClick);
  };

  const connectHovers = () => {
    if (!window.matchMedia("(hover: hover)").matches) {
      return;
    }
    const elementToHover = new Map();

    const readHover = (element) => {
      if (!elementToHover.has(element)) {
        elementToHover.set(element, { startMs: null, sentCount: 0 });
      }
      return elementToHover.get(element);
    };

    const finishHover = (element, hover) => {
      if (hover.startMs === null) {
        return;
      }
      const durationMs = Math.min(performance.now() - hover.startMs, MAX_HOVER_MS);
      hover.startMs = null;
      if (durationMs < MIN_HOVER_MS || hover.sentCount >= MAX_HOVERS_PER_ELEMENT) {
        return;
      }
      hover.sentCount += 1;
      track(element.getAttribute("data-track-hover"), {
        ...readParameters(element),
        duration_ms: Math.round(durationMs / HOVER_ROUND_MS) * HOVER_ROUND_MS,
      });
    };

    const startHover = (event) => {
      const element = event.pointerType === "mouse" && event.target.closest(HOVER_SELECTOR);
      // Why: moving again after the tab was hidden starts the count again, so the start is kept while the pointer stays.
      if (element && readHover(element).startMs === null) {
        readHover(element).startMs = performance.now();
      }
    };

    const leaveHover = (event) => {
      const element = event.target.closest(HOVER_SELECTOR);
      if (element && !element.contains(event.relatedTarget)) {
        finishHover(element, readHover(element));
      }
    };

    const finishAllHovers = () => elementToHover.forEach((hover, element) => finishHover(element, hover));

    document.addEventListener("pointerover", startHover);
    document.addEventListener("pointermove", startHover);
    document.addEventListener("pointerout", leaveHover);
    window.addEventListener("pagehide", finishAllHovers);
    document.addEventListener("visibilitychange", () => document.hidden && finishAllHovers());
  };

  const startGbkel = () => {
    window.gbkel = { track };
    connectClicks();
    connectHovers();
    if (isLocalVisit()) {
      return;
    }
    loadAnalytics();
    const hostTasks = HOST_TO_TASKS[window.location.hostname] ?? [];
    hostTasks.forEach(runTask);
  };

  startGbkel();
})();
