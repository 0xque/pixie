import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIPv4 } from "node:net";

const LIMIT = 96 * 1024;

function publicAddress(address: string) {
  if (!isIPv4(address)) return false;
  const [a, b, c] = address.split(".").map(Number);
  return a > 0 && a < 224 && a !== 10 && a !== 127 &&
    !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && [0, 168].includes(b)) &&
    !(a === 198 && [18, 19].includes(b)) && !(a === 192 && b === 88 && c === 99) &&
    !(a === 198 && b === 51 && c === 100) && !(a === 203 && b === 0 && c === 113);
}

export function website(raw: string) {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || url.port || /[|<>\s]/.test(url.href)) {
    throw new Error("Use a public HTTPS URL");
  }
  return url;
}

async function download(url: URL, signal: AbortSignal) {
  const resolved = await lookup(url.hostname, { family: 4, all: true });
  if (!resolved.length || resolved.some(({ address }) => !publicAddress(address))) throw new Error("Source address is not public");
  const address = resolved[0].address;
  return new Promise<{ location?: string; text?: string; type?: string }>((resolve, reject) => {
    const req = request({
      hostname: address, servername: url.hostname, agent: false, signal,
      path: url.pathname, headers: { Host: url.hostname, Accept: "text/plain, text/markdown, text/html", "User-Agent": "Pixie public source importer" },
    }, (res) => {
      const status = res.statusCode ?? 0;
      const type = res.headers["content-type"]?.split(";")[0].trim().toLowerCase();
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        res.destroy();
        resolve({ location: res.headers.location });
        return;
      }
      if (status !== 200 || !type || !["text/plain", "text/markdown", "text/html"].includes(type) ||
        Number(res.headers["content-length"]) > LIMIT || res.headers["content-encoding"]) {
        res.destroy();
        reject(new Error("Source must return bounded, uncompressed text or HTML"));
        return;
      }
      const pieces: Buffer[] = [];
      let size = 0;
      res.on("error", reject);
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > LIMIT) res.destroy(new Error("Source exceeds 96 KiB"));
        else pieces.push(chunk);
      });
      res.on("end", () => resolve({ type, text: Buffer.concat(pieces).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
}

// The approved snapshot contains the visible text the operator reviewed.
function htmlText(html: string) {
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return html.replace(/<!--[^]*?-->/g, "").replace(/<(script|style|head|template|noscript|svg)\b[^>]*>[^]*?<\/\1\s*>/gi, "")
    .replace(/\s+/g, " ").replace(/<\/?(?:p|h[1-6]|li|section|article|div|tr|br)\b[^>]*>/gi, "\n\n").replace(/<[^>]*>/g, "")
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, entity: string) => {
      if (!entity.startsWith("#")) return entities[entity.toLowerCase()] ?? match;
      const n = entity[1].toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
    }).replace(/ *\n+ */g, "\n\n").trim();
}

export async function importSource(raw: string, allowed: string[], fetchPage = download) {
  let url = website(raw);
  const host = url.hostname;
  const signal = AbortSignal.timeout(4000);
  for (let hop = 0; hop <= 2; hop++) {
    if (url.hostname !== host || !allowed.includes(host) || url.search) throw new Error("URL is outside the approved import boundary");
    url.hash = "";
    const result = await fetchPage(url, signal);
    if (!result.location && typeof result.text === "string") {
      if (Buffer.byteLength(result.text) > LIMIT) throw new Error("Source exceeds 96 KiB");
      return { url: url.href, content: result.type === "text/html" ? htmlText(result.text) : result.text.trim() };
    }
    if (!result.location) break;
    url = website(new URL(result.location, url).href);
  }
  throw new Error("Source redirected too many times");
}
