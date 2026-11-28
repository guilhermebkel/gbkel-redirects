import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const WORKFLOW = readFileSync(new URL("../.github/workflows/deploy-gtm-proxy.yml", import.meta.url), "utf8");
const ALIASES = JSON.parse(readFileSync(new URL("../domainAliases.json", import.meta.url), "utf8")).domainAliases;
const SOURCE = readFileSync(new URL("../static/js/gbkel.js", import.meta.url), "utf8");

const SITE = "guilherr.me";
const HUB = "uno.guilherr.me";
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

const runGbkel = ({ hostname, search = "", storage = createFakeStorage(), dataLayer }) => {
  const scripts = [];
  const deletedCaches = [];
  const state = { reloadCount: 0 };
  const window = {
    location: { hostname, search, reload: () => (state.reloadCount += 1) },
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
  };

  runInNewContext(SOURCE, { window, document });

  const urls = scripts.map((script) => script.src);
  return { window, scripts, urls, deletedCaches, state };
};

const readGtagCommands = (dataLayer) => Array.from(dataLayer)
  .filter((entry) => Object.prototype.toString.call(entry) === "[object Arguments]")
  .map((entry) => JSON.parse(JSON.stringify([...entry])));

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("static/js/gbkel.js", () => {
  it.each([SITE, HUB, "pebo.guilherr.me", "192.168.0.10"])("loads analytics and ads on %s", (hostname) => {
    const { urls } = runGbkel({ hostname });

    expect(urls).toContain(`https://cdn.guilherr.me/assets/boot.js?id=${MEASUREMENT_ID}`);
    expect(urls).toContain(
      "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8181695516957399",
    );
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

  it("is reached through an alias that forwards to the app and the port of the deploy workflow", () => {
    const { urls } = runGbkel({ hostname: SITE });
    const { host } = new URL(urls[0] ?? "");
    const alias = ALIASES.find((entry) => entry.from === `${host}/*`);
    const app = /app: (\S+)/.exec(WORKFLOW)?.[1];
    const port = /port: "(\d+)"/.exec(WORKFLOW)?.[1];

    expect(alias).toMatchObject({ statusCode: 200, adapters: ["caprover"] });
    expect(alias?.to).toBe(`http://srv-captain--${app}:${port}/:splat`);
  });
});
