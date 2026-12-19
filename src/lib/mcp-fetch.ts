function isIPv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  return parts.every(
    (p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255,
  );
}

function ipv4ToInt(ip: string): number {
  const p = ip.split(".").map(Number);
  return ((p[0] * 256 + p[1]) * 256 + p[2]) * 256 + p[3];
}

function inCidr(ip: string, base: string, bits: number): boolean {
  const mask = bits === 0 ? 0 : 0xffffffff - (2 ** (32 - bits) - 1);
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

function isPublicRoutableIPv4(ip: string): boolean {
  if (!isIPv4(ip)) return false;
  const privateRanges: Array<[string, number]> = [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
  ];
  return !privateRanges.some(([base, bits]) => inCidr(ip, base, bits));
}

function isPublicRoutableIPv6(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "::1" || h === "::") return false;
  if (h.startsWith("fe80:") || h.startsWith("fe90:") || h.startsWith("fea"))
    return false;
  if (h.startsWith("fc") || h.startsWith("fd")) return false;
  if (h.startsWith("ff")) return false;
  if (h.startsWith("::ffff:")) {
    const v4 = h.slice("::ffff:".length);
    return isPublicRoutableIPv4(v4);
  }
  return true;
}

function stripBrackets(host: string): string {
  return host.replace(/^\[|\]$/g, "");
}

function isIpLiteral(host: string): boolean {
  const h = stripBrackets(host);
  return isIPv4(h) || h.includes(":");
}

export function isPublicRoutableHost(host: string): boolean {
  const h = stripBrackets(host);
  if (isIPv4(h)) return isPublicRoutableIPv4(h);
  if (h.includes(":")) return isPublicRoutableIPv6(h);
  const lower = h.toLowerCase();
  if (lower === "localhost") return false;
  if (lower.endsWith(".localhost")) return false;
  if (lower.endsWith(".local")) return false;
  if (lower.endsWith(".internal")) return false;
  return true;
}

type DnsJson = { Answer?: Array<{ data: string; type: number }> };

async function resolveOnce(
  hostname: string,
  signal?: AbortSignal | null,
): Promise<string[]> {
  const headers = { accept: "application/dns-json" };
  const [a, aaaa] = await Promise.all([
    fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=A`,
      {
        headers,
        signal,
      },
    ).then((r) => {
      if (!r.ok) throw new TypeError("metadata DNS lookup failed");
      return r.json() as Promise<DnsJson>;
    }),
    fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=AAAA`,
      {
        headers,
        signal,
      },
    ).then((r) => {
      if (!r.ok) throw new TypeError("metadata DNS lookup failed");
      return r.json() as Promise<DnsJson>;
    }),
  ]);
  const addresses: string[] = [];
  for (const doc of [a, aaaa]) {
    for (const ans of doc.Answer ?? []) {
      if (ans.type === 1 || ans.type === 28)
        addresses.push(stripBrackets(ans.data));
    }
  }
  return addresses;
}

export async function fetchClientMetadataResource(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.protocol !== "https:") {
    throw new TypeError("CIMD transport requires an HTTPS URL");
  }
  if (url.username || url.password) {
    throw new TypeError("CIMD URL must not contain credentials");
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    throw new TypeError("CIMD transport supports only GET and HEAD");
  }
  req.signal?.throwIfAborted();

  const hostname = url.hostname;
  if (isIpLiteral(hostname)) {
    if (!isPublicRoutableHost(hostname)) {
      throw new TypeError(
        "metadata hostname must resolve only to public-routable addresses",
      );
    }
  } else {
    if (!isPublicRoutableHost(hostname)) {
      throw new TypeError(
        "metadata hostname must resolve only to public-routable addresses",
      );
    }
    const addresses = await resolveOnce(hostname, req.signal);
    if (addresses.length === 0) {
      throw new TypeError("metadata hostname returned no DNS addresses");
    }
    for (const addr of addresses) {
      if (!isPublicRoutableHost(addr)) {
        throw new TypeError(
          "metadata hostname must resolve only to public-routable addresses",
        );
      }
    }
  }

  return fetch(url.toString(), {
    method: req.method,
    headers: req.headers,
    signal: req.signal,
    redirect: "manual",
  });
}
