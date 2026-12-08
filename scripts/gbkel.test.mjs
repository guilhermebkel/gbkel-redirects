import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const RELEASE_WORKFLOW = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8");
const WORKFLOW = RELEASE_WORKFLOW.slice(RELEASE_WORKFLOW.indexOf("  gtm-proxy-deploy:"), RELEASE_WORKFLOW.indexOf("  sync-domains:"));
const ALIASES = JSON.parse(readFileSync(new URL("../domainAliases.json", import.meta.url), "utf8")).domainAliases;
const SOURCE = readFileSync(new URL("../static/js/gbkel.js", import.meta.url), "utf8");

const SITE = "guilherr.me";
const HUB = "uno.guilherr.me";
const SITE_HOSTNAMES = [SITE, HUB, "pebo.guilherr.me", "192.168.0.10"];
const MEASUREMENT_ID = "G-EDCB7MNEED";
const LEGACY_UNO_CACHE_KEY = "@uno-game-sw-cache";

const createFakeScript = () => {
  const listeners = {};
  const attributes = {};
  return {
    attributes,
    listeners,
    setAttribute: (name, value) => {
      attributes[name] = value;
    },
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
  };
};

const createFakeStorage = (initial = {}) => {
  const values = { ...initial };
  return {
    values,
    getItem: (key) => values[key] ?? null,
    setItem: (key, value) => {
      values[key] = value;
    },
  };
};

const createFakeElement = ({ attributes = {}, parent = null } = {}) => {
  const element = {
    parentElement: parent,
    attributes: Object.entries(attributes).map(([name, value]) => ({ name, value })),
    getAttribute: (name) => attributes[name] ?? null,
    closest: (selector) => {
      const name = selector.slice(1, -1);
      for (let node = element; node; node = node.parentElement) {
        if (node.getAttribute(name) !== null) {
          return node;
        }
      }
      return null;
    },
    contains: (other) => {
      for (let node = other; node; node = node.parentElement) {
        if (node === element) {
          return true;
        }
      }
      return false;
    },
  };
  return element;
};

const runGbkel = ({ hostname, search = "", storage = createFakeStorage(), dataLayer, canHover = true, lang = "en" }) => {
  const scripts = [];
  const documentListeners = {};
  const windowListeners = {};
  const clock = { now: 0 };
  const deletedCaches = [];
  const state = { reloadCount: 0 };
  const window = {
    location: { hostname, search, reload: () => (state.reloadCount += 1) },
    matchMedia: () => ({ matches: canHover }),
    addEventListener: (type, listener) => {
      windowListeners[type] = listener;
    },
    localStorage: storage,
    caches: {
      keys: async () => ["old-a", "old-b"],
      delete: async (name) => deletedCaches.push(name),
    },
  };
  if (dataLayer) {
    window.dataLayer = dataLayer;
  }
  const document = {
    createElement: () => createFakeScript(),
    head: { append: (script) => scripts.push(script) },
    documentElement: { lang },
    hidden: false,
    addEventListener: (type, listener) => {
      documentListeners[type] = listener;
    },
  };

  runInNewContext(SOURCE, { window, document, performance: { now: () => clock.now } });

  const urls = scripts.map((script) => script.src);
  return { window, document, scripts, urls, deletedCaches, state, documentListeners, windowListeners, clock };
};

const readGtagCommands = (dataLayer) => Array.from(dataLayer)
  .filter((entry) => Object.prototype.toString.call(entry) === "[object Arguments]")
  .map((entry) => JSON.parse(JSON.stringify([...entry])));

const readSiteEvents = (dataLayer = []) => {
  const siteEvents = Array.from(dataLayer).filter((entry) => typeof entry.event === "string");
  return JSON.parse(JSON.stringify(siteEvents));
};

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("static/js/gbkel.js", () => {
  it.each(SITE_HOSTNAMES)("loads analytics on %s", (hostname) => {
    const { urls } = runGbkel({ hostname });

    expect(urls).toContain(`https://cdn.guilherr.me/assets/boot.js?id=${MEASUREMENT_ID}`);
  });

  it.each(SITE_HOSTNAMES)("does not load AdSense on %s", (hostname) => {
    const { urls } = runGbkel({ hostname });

    expect(urls.some((url) => url.includes("googlesyndication.com") || url.includes("adsbygoogle"))).toBe(false);
  });

  it("starts the measurement with the js and config commands, in that order", () => {
    const { window } = runGbkel({ hostname: SITE });
    const commands = readGtagCommands(window.dataLayer);

    expect(commands).toHaveLength(2);
    expect(commands[0][0]).toBe("js");
    expect(commands[1]).toStrictEqual(["config", MEASUREMENT_ID]);
  });

  it.each(["localhost", "127.0.0.1", "[::1]", "::1", "app.localhost", "mac.local"])("does nothing on %s", (hostname) => {
    const { scripts, window } = runGbkel({ hostname });

    expect(scripts).toHaveLength(0);
    expect(window.dataLayer).toBeUndefined();
  });

  it.each(["?gbkel_debug", "?a=1&gbkel_debug=1"])("runs on localhost with %s", (search) => {
    const { scripts } = runGbkel({ hostname: "localhost", search });

    expect(scripts.length).toBeGreaterThan(0);
  });

  it("does not treat a similar query name as the override", () => {
    const { scripts } = runGbkel({ hostname: "localhost", search: "?gbkel_debugger=1" });

    expect(scripts).toHaveLength(0);
  });

  it.each(["zerod.guilherr.me", "pebo.guilherr.me"])("adds the widget as a tab on %s", (hostname) => {
    const { scripts } = runGbkel({ hostname });
    const widget = scripts.find((script) => script.src === "https://uno.guilherr.me/widget.js");

    expect(widget?.attributes).toStrictEqual({ "defer": "", "data-layout": "tab" });
  });

  it.each([SITE, HUB, "herosplay.online"])("does not add the widget on %s", (hostname) => {
    const { urls } = runGbkel({ hostname });

    expect(urls).not.toContain("https://uno.guilherr.me/widget.js");
  });

  it("sends the events that the page already put in the data layer once analytics has loaded", () => {
    const dataLayer = [{ event: "language_change", language: "en" }, { event: "gtm.js" }, { notAnEvent: true }];
    const { window, scripts } = runGbkel({ hostname: SITE, dataLayer });
    scripts[0].listeners.load();
    const sent = readGtagCommands(window.dataLayer).filter(([command]) => command === "event");

    expect(sent).toStrictEqual([["event", "language_change", { language: "en" }]]);
  });

  it("sends the events that the page pushes after analytics has loaded, without sending its own commands again", () => {
    const { window, scripts } = runGbkel({ hostname: SITE });
    scripts[0].listeners.load();
    window.dataLayer.push({ event: "game_card_click", game_id: "zerod" });
    window.dataLayer.push({ event: "gtm.historyChange" });
    const sent = readGtagCommands(window.dataLayer).filter(([command]) => command === "event");

    expect(sent).toStrictEqual([["event", "game_card_click", { game_id: "zerod" }]]);
  });

  it("clears the browser caches and reloads the uno site once when its legacy cache version changes", async () => {
    const storage = createFakeStorage({ [LEGACY_UNO_CACHE_KEY]: "10" });
    const { deletedCaches, state } = runGbkel({ hostname: HUB, storage });
    await settle();

    expect(storage.values[LEGACY_UNO_CACHE_KEY]).toBe("11");
    expect(deletedCaches).toStrictEqual(["old-a", "old-b"]);
    expect(state.reloadCount).toBe(1);
  });

  it("leaves the caches alone when the legacy uno cache version is current", async () => {
    const storage = createFakeStorage({ [LEGACY_UNO_CACHE_KEY]: "11" });
    const { deletedCaches, state } = runGbkel({ hostname: HUB, storage });
    await settle();

    expect(deletedCaches).toStrictEqual([]);
    expect(state.reloadCount).toBe(0);
  });

  it("does not reload when the storage refuses to be written", async () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("blocked");
      },
    };
    const { state } = runGbkel({ hostname: HUB, storage });
    await settle();

    expect(state.reloadCount).toBe(0);
  });

  it("only touches the caches on the hub", async () => {
    const { deletedCaches, state } = runGbkel({ hostname: "zerod.guilherr.me" });
    await settle();

    expect(deletedCaches).toStrictEqual([]);
    expect(state.reloadCount).toBe(0);
  });

  it("asks for the host, the file, the folder and the id that the alias and the deploy workflow configure", () => {
    const { urls } = runGbkel({ hostname: SITE });
    const url = new URL(urls.find((entry) => entry.includes("/assets/")) ?? "");

    expect(url.pathname).toBe("/assets/boot.js");
    expect(WORKFLOW).toContain(`ENDPOINT_URI: "${url.host}"`);
    expect(WORKFLOW).toContain("JS_SUBDIRECTORY: \"assets\"");
    expect(WORKFLOW).toContain("GTAG_FILENAME: \"boot.js\"");
    expect(WORKFLOW).toContain(`${url.searchParams.get("id")}`);
  });

  it("is reached through an alias that forwards to the app and the port of the GTM proxy deploy job", () => {
    const { urls } = runGbkel({ hostname: SITE });
    const { host } = new URL(urls[0] ?? "");
    const alias = ALIASES.find((entry) => entry.from === `${host}/*`);
    const app = /app: (\S+)/.exec(WORKFLOW)?.[1];
    const port = /port: "(\d+)"/.exec(WORKFLOW)?.[1];

    expect(alias).toMatchObject({ statusCode: 200, adapters: ["caprover"] });
    expect(alias?.to).toBe(`http://srv-captain--${app}:${port}/:splat`);
  });

  describe("window.gbkel.track", () => {
    it("pushes the event with the page language and the parameters to the data layer", () => {
      const { window } = runGbkel({ hostname: SITE, lang: "pt-BR" });
      window.gbkel.track("room_enter", { how: "create" });

      expect(readSiteEvents(window.dataLayer)).toStrictEqual([{ event: "room_enter", locale: "pt-BR", how: "create" }]);
    });

    it("lets a parameter replace the language", () => {
      const { window } = runGbkel({ hostname: SITE });
      window.gbkel.track("language_change", { locale: "pt-BR" });

      expect(readSiteEvents(window.dataLayer)[0].locale).toBe("pt-BR");
    });

    it("is declared on local hosts too, and only fills the data layer", () => {
      const { window, scripts } = runGbkel({ hostname: "localhost" });
      window.gbkel.track("match_start", { playerCount: 3 });

      expect(scripts).toHaveLength(0);
      expect(readSiteEvents(window.dataLayer)).toStrictEqual([{ event: "match_start", locale: "en", playerCount: 3 }]);
    });

    it("reaches analytics when it is called before the script has loaded", () => {
      const { window, scripts } = runGbkel({ hostname: SITE });
      window.gbkel.track("match_end", { outcome: "won" });
      scripts[0].listeners.load();
      const sent = readGtagCommands(window.dataLayer).filter(([command]) => command === "event");

      expect(sent).toStrictEqual([["event", "match_end", { locale: "en", outcome: "won" }]]);
    });
  });

  describe("data-track-event", () => {
    const createCard = () => {
      const card = createFakeElement({ attributes: { "data-track-param-game-id": "zerod", "data-track-param-status": "live" } });
      const banner = createFakeElement({
        attributes: { "data-track-event": "game_card_click", "data-track-param-placement": "banner" },
        parent: card,
      });
      return { card, banner };
    };

    it("sends the event with the parameters of the element and of its containers on a click", () => {
      const { window, documentListeners } = runGbkel({ hostname: SITE });
      const { banner } = createCard();
      documentListeners.click({ button: 0, target: banner });

      expect(readSiteEvents(window.dataLayer)).toStrictEqual([
        { event: "game_card_click", locale: "en", game_id: "zerod", status: "live", placement: "banner" },
      ]);
    });

    it("lets the closest element replace the parameter of a container", () => {
      const { window, documentListeners } = runGbkel({ hostname: SITE });
      const container = createFakeElement({ attributes: { "data-track-param-link": "outer" } });
      const link = createFakeElement({
        attributes: { "data-track-event": "footer_link_click", "data-track-param-link": "github" },
        parent: container,
      });
      documentListeners.click({ button: 0, target: link });

      expect(readSiteEvents(window.dataLayer)[0].link).toBe("github");
    });

    it("sends the event on a middle click, and not on a right click", () => {
      const { window, documentListeners } = runGbkel({ hostname: SITE });
      const { banner } = createCard();
      documentListeners.auxclick({ button: 1, target: banner });
      documentListeners.auxclick({ button: 2, target: banner });
      documentListeners.click({ button: 2, target: banner });

      expect(readSiteEvents(window.dataLayer)).toHaveLength(1);
    });

    it("ignores a click outside an element that has the attribute", () => {
      const { window, documentListeners } = runGbkel({ hostname: SITE });
      documentListeners.click({ button: 0, target: createFakeElement() });

      expect(readSiteEvents(window.dataLayer)).toStrictEqual([]);
    });
  });

  describe("data-track-hover", () => {
    const createCard = () => createFakeElement({
      attributes: { "data-track-hover": "game_card_hover", "data-track-param-game-id": "zerod" },
    });
    const createMouseEvent = (target, relatedTarget = null) => ({ pointerType: "mouse", target, relatedTarget });

    it("sends the time of a mouse over the element, rounded to 100 ms, when the pointer leaves", () => {
      const { window, documentListeners, clock } = runGbkel({ hostname: SITE });
      const card = createCard();
      documentListeners.pointerover(createMouseEvent(card));
      clock.now = 1234;
      documentListeners.pointerout(createMouseEvent(card));

      expect(readSiteEvents(window.dataLayer)).toStrictEqual([
        { event: "game_card_hover", locale: "en", game_id: "zerod", duration_ms: 1200 },
      ]);
    });

    it("does not send while the pointer moves between parts of the same element", () => {
      const { window, documentListeners, clock } = runGbkel({ hostname: SITE });
      const card = createCard();
      const inner = createFakeElement({ parent: card });
      documentListeners.pointerover(createMouseEvent(card));
      clock.now = 2000;
      documentListeners.pointerout(createMouseEvent(card, inner));

      expect(readSiteEvents(window.dataLayer)).toStrictEqual([]);
    });

    it("ignores a hover shorter than 500 ms and a pointer that is not a mouse", () => {
      const { window, documentListeners, clock } = runGbkel({ hostname: SITE });
      const card = createCard();
      documentListeners.pointerover(createMouseEvent(card));
      clock.now = 499;
      documentListeners.pointerout(createMouseEvent(card));
      documentListeners.pointerover({ pointerType: "touch", target: card });
      clock.now = 5000;
      documentListeners.pointerout(createMouseEvent(card));

      expect(readSiteEvents(window.dataLayer)).toStrictEqual([]);
    });

    it("caps one hover at 30 seconds and sends at most five per element", () => {
      const { window, documentListeners, clock } = runGbkel({ hostname: SITE });
      const card = createCard();
      [1, 2, 3, 4, 5, 6].forEach((round) => {
        documentListeners.pointerover(createMouseEvent(card));
        clock.now = round * 100000;
        documentListeners.pointerout(createMouseEvent(card));
      });
      const durations = readSiteEvents(window.dataLayer).map((entry) => entry.duration_ms);

      expect(durations).toStrictEqual([30000, 30000, 30000, 30000, 30000]);
    });

    it("sends the open hover when the page is hidden or left", () => {
      const { window, document, documentListeners, windowListeners, clock } = runGbkel({ hostname: SITE });
      const card = createCard();
      documentListeners.pointerover(createMouseEvent(card));
      clock.now = 700;
      document.hidden = true;
      documentListeners.visibilitychange();
      windowListeners.pagehide();

      expect(readSiteEvents(window.dataLayer).map((entry) => entry.duration_ms)).toStrictEqual([700]);
    });

    it("counts again from the next move after the page was hidden", () => {
      const { window, document, documentListeners, clock } = runGbkel({ hostname: SITE });
      const card = createCard();
      documentListeners.pointerover(createMouseEvent(card));
      document.hidden = true;
      documentListeners.visibilitychange();
      clock.now = 10000;
      documentListeners.pointermove(createMouseEvent(card));
      clock.now = 10800;
      documentListeners.pointerout(createMouseEvent(card));

      expect(readSiteEvents(window.dataLayer).map((entry) => entry.duration_ms)).toStrictEqual([800]);
    });

    it("does not listen to hovers on a device without hover", () => {
      const { documentListeners } = runGbkel({ hostname: SITE, canHover: false });

      expect(documentListeners.pointerover).toBeUndefined();
    });
  });
});
