import "server-only";

import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import { addAbortListener } from "node:events";
import { request as http, type IncomingMessage } from "node:http";
import { request as https } from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 4;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export class PostingAccessError extends Error {
  constructor(readonly reason: "blocked" | "unavailable" | "restricted") {
    super(reason);
  }
}

function publicAddress(address: string): boolean {
  const ip = ipaddr.parse(address);
  // Only globally scoped unicast IPv6; do not accept mapped/transition space.
  if (ip instanceof ipaddr.IPv6) {
    return ip.range() === "unicast" && ip.match(ipaddr.IPv6.parse("2000::"), 3);
  }
  return ip.range() === "unicast";
}

async function requestPage(url: URL, signal: AbortSignal) {
  const { hostname } = url;
  if (!["http:", "https:"].includes(url.protocol) || url.port || url.username || url.password ||
      !hostname.includes(".") || isIP(hostname) || hostname.startsWith("[") ||
      /\.(?:localhost|local|internal|test|invalid|example|onion|home\.arpa)\.?$/i.test(hostname)) {
    throw new PostingAccessError("restricted");
  }
  signal.throwIfAborted();
  const cancelled = Promise.withResolvers<never>();
  using abort = addAbortListener(signal, () => cancelled.reject(signal.reason));
  const addresses: LookupAddress[] = await Promise.race([
    lookup(hostname, { all: true, order: "ipv4first" }),
    cancelled.promise,
  ]);
  signal.throwIfAborted();
  const [target] = addresses;
  if (!target || addresses.some(({ address }) => !publicAddress(address))) {
    throw new PostingAccessError("restricted");
  }

  const { promise, resolve, reject } = Promise.withResolvers<IncomingMessage>();
  const request = url.protocol === "https:" ? https : http;
  // The hostname is still used for TLS verification and Host, but the
  // socket only connects to the address we just checked. No second DNS lookup.
  request(url, {
    agent: false,
    family: target.family,
    lookup: (_hostname, _options, callback) => callback(null, target.address, target.family),
    headers: { Accept: "text/html, application/json;q=0.9", "Accept-Encoding": "identity" },
    signal,
  }, resolve).once("error", reject).end();
  return promise;
}

export async function readPublicPage(link: string, signal: AbortSignal, kind: "html" | "json" = "html") {
  let url = new URL(link);
  for (let hop = 0; ; hop++) {
    const response = await requestPage(url, signal);
    const status = response.statusCode ?? 0;
    const location = response.headers.location;
    if (REDIRECTS.has(status) && location) {
      response.destroy();
      if (hop === MAX_REDIRECTS) throw new PostingAccessError("unavailable");
      url = new URL(location, url);
      continue;
    }
    const type = response.headers["content-type"] ?? "";
    const expected = kind === "html" ? /^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i : /^application\/json(?:;|$)/i;
    if (status < 200 || status >= 300 || !expected.test(type) ||
        Number(response.headers["content-length"]) > MAX_BYTES) {
      response.destroy();
      throw new PostingAccessError([401, 403, 429].includes(status) ? "blocked" : "unavailable");
    }
    const charset = type.match(/;\s*charset\s*=\s*["']?([\w-]+)/i)?.[1];
    let decoder: TextDecoder;
    try { decoder = new TextDecoder(charset); } catch { decoder = new TextDecoder(); }
    let text = "";
    let bytes = 0;
    for await (const chunk of response as AsyncIterable<Buffer>) {
      bytes += chunk.length;
      if (bytes > MAX_BYTES) {
        response.destroy();
        throw new PostingAccessError("unavailable");
      }
      text += decoder.decode(chunk, { stream: true });
    }
    return { url, text: text + decoder.decode() };
  }
}
