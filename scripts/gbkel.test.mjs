import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const WORKFLOW = readFileSync(new URL("../.github/workflows/deploy-gtm-proxy.yml", import.meta.url), "utf8");

const GTM_SOURCE = readFileSync(new URL("../static/js/gbkel.js", import.meta.url), "utf8");

const runGtm = ({ hostname, search = "" }) => {
  const inserted = [];
  const firstScript = { parentNode: { insertBefore: (script) => inserted.push(script) } };
  const window = { location: { hostname, search } };
  const document = {
    getElementsByTagName: () => [firstScript],
    createElement: () => ({}),
  };

  runInNewContext(GTM_SOURCE, { window, document });

  return { inserted, dataLayer: window.dataLayer };
};

describe("static/js/gbkel.js", () => {
  it.each(["guilherr.me", "uno.guilherr.me", "pebo.guilherr.me", "192.168.0.10"])("loads the proxy on %s", (hostname) => {
    const { inserted, dataLayer } = runGtm({ hostname });

    expect(inserted).toHaveLength(1);
    expect(inserted[0].src).toBe("https://gtm-proxy.ec2.guilherr.me/assets/app.js?id=W4RVNG3");
    expect(dataLayer).toHaveLength(1);
  });

  it.each(["localhost", "127.0.0.1", "[::1]", "::1", "app.localhost", "mac.local"])("does not load the proxy on %s", (hostname) => {
    const { inserted, dataLayer } = runGtm({ hostname });

    expect(inserted).toHaveLength(0);
    expect(dataLayer).toBeUndefined();
  });

  it.each(["?gtm_debug", "?a=1&gtm_debug=1"])("loads the proxy on localhost with %s", (search) => {
    const { inserted } = runGtm({ hostname: "localhost", search });

    expect(inserted).toHaveLength(1);
  });

  it("does not treat a similar query name as the override", () => {
    const { inserted } = runGtm({ hostname: "localhost", search: "?gtm_debugger=1" });

    expect(inserted).toHaveLength(0);
  });

  it("asks for the file, the folder and the container that the deploy workflow configures", () => {
    const { inserted } = runGtm({ hostname: "guilherr.me" });
    const url = new URL(inserted[0].src);

    expect(url.pathname).toBe("/assets/app.js");
    expect(WORKFLOW).toContain("JS_SUBDIRECTORY: \"assets\"");
    expect(WORKFLOW).toContain("GTM_FILENAME: \"app.js\"");
    expect(WORKFLOW).toContain(`GTM_IDS: "${url.searchParams.get("id")}"`);
  });
});
