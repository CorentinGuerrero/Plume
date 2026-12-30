import * as https from "node:https";
import * as dns from "node:dns/promises";
import * as ip from "ipaddr.js";
import { createHash } from "node:crypto";
import { diffLines } from "diff";

function publicURL(value: string | URL) {
  let u;
  try {
    u = new URL(value);
  } catch {
    throw Error("Indique l’adresse complète de la page.");
  }
  if (
    u.protocol !== "https:" ||
    u.port ||
    u.username ||
    u.password ||
    !u.hostname.includes(".") ||
    u.hostname.endsWith(".local") ||
    u.href.length > 4096
  )
    throw Error("Utilise une adresse HTTPS publique sans identifiants.");
  u.hash = "";
  return u;
}
function publicAddress(address: string) {
  const addr = ip.parse(address);
  if (addr.kind() !== "ipv4" || addr.range() !== "unicast")
    throw Error("Les adresses réseau internes sont exclues.");
  return address;
}
// Pin the address used for this request, checking each redirect separately.
async function download(
  value: string | URL,
  accept: string,
  max: number,
  signal: AbortSignal,
  redirects = 0,
): Promise<{ url: string; bytes: Buffer; type: string }> {
  const url = publicURL(value);
  if (redirects > 4) throw Error("Trop de redirections.");
  const addresses = await dns.lookup(url.hostname, { family: 4, all: true });
  const address = publicAddress(addresses[0].address);
  const response = await new Promise<import("node:http").IncomingMessage>(
    (resolve, reject) => {
      const request = https.get(
        url,
        {
          agent: false,
          family: 4,
          ...{ autoSelectFamily: false },
          signal,
          lookup: (_host, _options, done) => done(null, address, 4),
          headers: {
            "User-Agent": "Plume-Notes/" + require("../package.json").version,
            Accept: accept,
            "Accept-Encoding": "identity",
          },
        },
        resolve,
      );
      request.on("error", reject);
    },
  );
  if (
    response.statusCode >= 300 &&
    response.statusCode < 400 &&
    response.headers.location
  ) {
    response.destroy();
    return download(
      new URL(response.headers.location, url),
      accept,
      max,
      signal,
      redirects + 1,
    );
  }
  if (response.statusCode !== 200) {
    response.destroy();
    throw Error(
      "Source inaccessible (HTTP " +
        response.statusCode +
        "). Vérifie que le contenu est public.",
    );
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > max) throw Error("Contenu trop volumineux.");
    chunks.push(chunk);
  }
  return {
    url: url.href,
    bytes: Buffer.concat(chunks),
    type: response.headers["content-type"] || "",
  };
}
function resolveSource(value: string) {
  const url = publicURL(value.trim());
  const github =
    url.hostname === "github.com" &&
    url.pathname.match(/^\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  if (github) {
    const repo = github[1] + "/" + github[2];
    return {
      url: "https://github.com/" + repo,
      request: "https://api.github.com/repos/" + repo + "/readme",
      base: "https://raw.githubusercontent.com/" + repo + "/HEAD/",
      repo,
    };
  }
  if (
    url.hostname === "github.com" &&
    /^\/[^/]+\/[^/]+\/blob\/.+\.(md|markdown|txt)$/i.test(url.pathname)
  ) {
    const raw =
      "https://raw.githubusercontent.com" + url.pathname.replace("/blob/", "/");
    return { url: url.href, request: raw, base: raw };
  }
  return { url: url.href, request: url.href };
}
async function fetchSource(value: string) {
  const info = resolveSource(value);
  const result = await download(
    info.request,
    info.repo
      ? "application/vnd.github.raw+json"
      : "text/html,text/markdown,text/plain",
    3 * 1024 * 1024,
    AbortSignal.timeout(18000),
  );
  const html = !info.repo && /text\/html|application\/xhtml/i.test(result.type);
  if (
    !html &&
    !info.repo &&
    !/^text\/(plain|markdown|x-markdown)|application\/octet-stream/i.test(
      result.type,
    )
  )
    throw Error(
      "Format non pris en charge. Choisis une page web ou un document Markdown.",
    );
  const text = result.bytes.toString("utf8");
  if (!text.trim() || text.includes("\0"))
    throw Error("Document vide ou binaire.");
  return { ...info, base: info.base || result.url, text, html };
}
async function fetchImage(value: string, images: import("./images").Images) {
  const { bytes } = await download(
    value,
    "image/png,image/jpeg,image/gif,image/webp",
    12 * 1024 * 1024,
    AbortSignal.timeout(10000),
  );
  return images.add(bytes);
}
const digest = (body: string) =>
  createHash("sha256").update(body).digest("hex");
function compare({
  before,
  after,
  hash,
}: {
  before: string;
  after: string;
  hash?: string;
}) {
  const parts = diffLines(before, after, { timeout: 350, maxEditLength: 1500 });
  return { edited: digest(before) !== hash, hash: digest(after), parts };
}
export {
  fetchSource,
  fetchImage,
  compare,
  publicURL,
  publicAddress,
  resolveSource,
};
