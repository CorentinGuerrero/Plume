const { test } = require("node:test");
const assert = require("node:assert/strict");
const https = require("node:https");
const dns = require("node:dns/promises");
const { Readable } = require("node:stream");
const { EventEmitter } = require("node:events");
const {
  fetchSource,
  resolveSource,
  publicURL,
  publicAddress,
} = require("../build/sources");

test("dépôt GitHub public, fichier Markdown et URL non autorisées", () => {
  assert.equal(
    resolveSource("https://github.com/org/demo.git/").request,
    "https://api.github.com/repos/org/demo/readme",
  );
  assert.equal(
    resolveSource("https://github.com/org/demo/blob/main/docs/index.md")
      .request,
    "https://raw.githubusercontent.com/org/demo/main/docs/index.md",
  );
  for (const url of [
    "file:///etc/hosts",
    "https://me:token@example.org",
    "http://example.org",
    "https://localhost",
    "https://example.org:8080",
  ])
    assert.throws(() => publicURL(url));
  for (const address of [
    "127.0.0.1",
    "10.0.0.8",
    "169.254.169.254",
    "::1",
    "192.168.1.1",
  ])
    assert.throws(() => publicAddress(address));
});
test("lecture HTTPS simulée, redirection vérifiée et taille bornée", async (t) => {
  const calls = [];
  t.mock.method(dns, "lookup", async (host) => [
    { address: host === "private.example.org" ? "127.0.0.1" : "93.184.216.34" },
  ]);
  t.mock.method(https, "get", (url, options, resolve) => {
    calls.push(url.href);
    options.lookup(url.hostname, {}, (_, addr) =>
      assert.equal(addr, "93.184.216.34"),
    );
    const res = Readable.from([
      Buffer.from(
        url.pathname === "/large"
          ? "a".repeat(4 * 1024 * 1024)
          : "# Démo\n\nBonjour",
      ),
    ]);
    res.statusCode = url.pathname === "/redirect" ? 302 : 200;
    res.headers = {
      "content-type": "text/plain",
      location: "https://private.example.org/file",
    };
    queueMicrotask(() => resolve(res));
    return new EventEmitter();
  });
  const source = await fetchSource("https://github.com/org/demo");
  assert.equal(source.text, "# Démo\n\nBonjour");
  assert.equal(source.base, "https://raw.githubusercontent.com/org/demo/HEAD/");
  await assert.rejects(fetchSource("https://example.org/redirect"), /internes/);
  assert.equal(calls.length, 2);
  await assert.rejects(fetchSource("https://example.org/large"), /volumineux/);
});
