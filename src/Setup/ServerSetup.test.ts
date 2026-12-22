import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IncomingHttpHeaders, Server } from "node:http";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import type { Alias } from "#app/Protocols/AliasProtocol.ts";
import type { RunningServer } from "#app/Protocols/ServerProtocol.ts";
import { AliasSchema } from "#app/Schemas/AliasSchema.ts";
import { ServerSetup } from "#app/Setup/ServerSetup.ts";

type RawResponse = {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
};

const LOCAL_HOST = "127.0.0.1";
const REAL_ALIASES_PATH = "domainAliases.json";
const UNO_HOST = "uno.guilherr.me";
const ZEROD_HOST = "zerod.guilherr.me";
const PEBO_HOST = "pebo.guilherr.me";
const closers: (() => Promise<void>)[] = [];
const rootPrefix = join(tmpdir(), "server-root-");
const publishedRoot = mkdtempSync(rootPrefix);
const scriptFolder = join(publishedRoot, "static/js");
mkdirSync(scriptFolder, { recursive: true });
writeFileSync(join(scriptFolder, "app.js"), "console.log(1);");

const listen = async (server: Server): Promise<number> => {
  await new Promise<void>((resolve) => {
    server.listen(0, LOCAL_HOST, resolve);
  });
  closers.push(() => new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
    server.closeAllConnections();
  }));
  const address = server.address();
  return typeof address === "object" && address !== null ? address.port : 0;
};

const startOrigin = (): Promise<number> => {
  const origin = createServer((incoming, outgoing) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
    incoming.on("end", () => {
      outgoing.setHeader("set-cookie", ["a=1", "b=2"]);
      outgoing.setHeader("x-seen-host", String(incoming.headers["x-forwarded-host"]));
      outgoing.end(`${incoming.method} ${incoming.url} ${Buffer.concat(chunks).toString()}`);
    });
  });
  return listen(origin);
};

const startServer = async (aliases: Alias[]): Promise<RunningServer> => {
  const running = await ServerSetup.start(aliases, { host: LOCAL_HOST, port: 0 }, publishedRoot);
  closers.push(running.stop);
  return running;
};

const send = (port: number, host: string, path: string, method = "GET", body?: string): Promise<RawResponse> => {
  return new Promise((resolve, reject) => {
    const options = { port, path, method, host: LOCAL_HOST, headers: { Host: host } };
    const outgoing = request(options, (incoming) => {
      const chunks: Buffer[] = [];
      incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
      incoming.on("end", () => {
        const { headers } = incoming;
        resolve({ headers, status: incoming.statusCode ?? 0, body: Buffer.concat(chunks).toString() });
      });
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
};

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

afterAll(() => {
  rmSync(publishedRoot, { recursive: true, force: true });
});

const readRealAliases = (): Alias[] => {
  const aliasesText = readFileSync(REAL_ALIASES_PATH, "utf8");
  const aliasesJson: unknown = JSON.parse(aliasesText);
  return AliasSchema.parse(aliasesJson);
};

describe("ServerSetup.start()", () => {
  it("redirects with the alias status code and the location", async () => {
    const running = await startServer([{ from: "go.example.com/:id", to: "https://t.test/:id", statusCode: 301 }]);

    const response = await send(running.port, "go.example.com", "/42?x=1");

    expect([response.status, response.headers.location]).toStrictEqual([301, "https://t.test/42?x=1"]);
  });

  it.each([
    ["/", "https://guilherr.me/blog"],
    ["/post/x?a=1", "https://guilherr.me/blog/post/x?a=1"],
  ])("redirects the blog host of the real domainAliases.json for %s to %s", async (path, location) => {
    const running = await startServer(readRealAliases());

    const response = await send(running.port, "blog.guilherr.me", path);

    expect([response.status, response.headers.location]).toStrictEqual([301, location]);
  });

  it.each([
    [UNO_HOST, "/", "https://ultimatenostalgiaonline.com"],
    [UNO_HOST, "/widget.js", "https://ultimatenostalgiaonline.com/widget.js"],
    [ZEROD_HOST, "/", "https://zerod.ultimatenostalgiaonline.com"],
    [ZEROD_HOST, "/room/abc?x=1", "https://zerod.ultimatenostalgiaonline.com/room/abc?x=1"],
    [PEBO_HOST, "/table/7", "https://pebo.ultimatenostalgiaonline.com/table/7"],
  ])("redirects the old game host %s for %s to %s in the real domainAliases.json", async (host, path, location) => {
    const running = await startServer(readRealAliases());

    const response = await send(running.port, host, path);

    expect([response.status, response.headers.location]).toStrictEqual([301, location]);
  });

  it("claims the three old game hosts for caprover only, root and splat alike", () => {
    const claimed = readRealAliases()
      .filter((alias) => /^(uno|zerod|pebo)\.guilherr\.me(\/\*)?$/.test(alias.from))
      .map((alias) => [alias.from, alias.adapters]);

    expect(claimed).toStrictEqual([
      ["uno.guilherr.me", ["caprover"]],
      ["uno.guilherr.me/*", ["caprover"]],
      ["zerod.guilherr.me", ["caprover"]],
      ["zerod.guilherr.me/*", ["caprover"]],
      ["pebo.guilherr.me", ["caprover"]],
      ["pebo.guilherr.me/*", ["caprover"]],
    ]);
  });

  it("proxies to the origin keeping the method, the path and the body", async () => {
    const originPort = await startOrigin();
    const target = `http://${LOCAL_HOST}:${originPort}/blog/:splat`;
    const running = await startServer([{ from: "blog.example.com/*", to: target, statusCode: 200 }]);

    const response = await send(running.port, "blog.example.com", "/2022/post?q=1", "POST", "hello");

    expect(response.status).toBe(200);
    expect(response.body).toBe("POST /blog/2022/post?q=1 hello");
    expect(response.headers["x-seen-host"]).toBe("blog.example.com");
  });

  it("passes every cookie of the origin to the visitor", async () => {
    const originPort = await startOrigin();
    const target = `http://${LOCAL_HOST}:${originPort}/:splat`;
    const running = await startServer([{ from: "p.example.com/*", to: target, statusCode: 200 }]);

    const response = await send(running.port, "p.example.com", "/x");

    expect(response.headers["set-cookie"]).toStrictEqual(["a=1", "b=2"]);
  });

  it("answers 502 when the origin is down, without leaking where it was", async () => {
    const deadPort = await startOrigin();
    await closers.pop()?.();
    const running = await startServer([{ from: "d.example.com/*", to: `http://${LOCAL_HOST}:${deadPort}/:splat`, statusCode: 200 }]);

    const response = await send(running.port, "d.example.com", "/x");

    expect([response.status, response.body]).toStrictEqual([502, ""]);
  });

  it("answers 404 for an unknown host and 200 for the health check", async () => {
    const running = await startServer([{ from: "a.example.com", to: "https://t.test", statusCode: 301 }]);

    const unknown = await send(running.port, "other.example.com", "/");
    const health = await send(running.port, `${LOCAL_HOST}:${running.port}`, "/healthz");

    expect([unknown.status, health.status]).toStrictEqual([404, 200]);
  });

  it("serves a local target from the published folders, with its content type", async () => {
    const running = await startServer([{ from: "static.example.com/*", to: "/static/:splat", statusCode: 200 }]);

    const response = await send(running.port, "static.example.com", "/js/app.js");

    expect([response.status, response.headers["content-type"], response.body]).toStrictEqual([
      200,
      "text/javascript; charset=utf-8",
      "console.log(1);",
    ]);
  });

  it("does not let a request climb out of the published folders", async () => {
    const running = await startServer([{ from: "static.example.com/*", to: "/static/:splat", statusCode: 200 }]);

    const response = await send(running.port, "static.example.com", "/%2e%2e/%2e%2e/package.json");

    expect(response.status).toBe(404);
  });
});
