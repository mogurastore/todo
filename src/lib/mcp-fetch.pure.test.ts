import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchClientMetadataResource, isPublicRoutableHost } from "./mcp-fetch";

describe("isPublicRoutableHost", () => {
  it("accepts public addresses and hostnames", () => {
    for (const host of [
      "8.8.8.8",
      "11.0.0.1",
      "172.32.0.1",
      "100.128.0.1",
      "example.com",
      "sub.example.com",
      "2606:4700:4700::1111",
      "[2606:4700:4700::1111]",
      "::ffff:8.8.8.8",
    ]) {
      expect(isPublicRoutableHost(host)).toBe(true);
    }
  });

  it("rejects private and reserved IPv4 addresses", () => {
    for (const host of [
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "127.0.0.1",
      "169.254.169.254",
      "0.0.0.0",
      "100.64.0.1",
      "198.18.0.1",
      "224.0.0.1",
      "192.0.2.1",
    ]) {
      expect(isPublicRoutableHost(host)).toBe(false);
    }
  });

  it("rejects local hostnames", () => {
    for (const host of [
      "localhost",
      "LOCALHOST",
      "foo.localhost",
      "printer.local",
      "service.internal",
    ]) {
      expect(isPublicRoutableHost(host)).toBe(false);
    }
  });

  it("rejects non-routable IPv6 addresses", () => {
    for (const host of [
      "::1",
      "::",
      "[::1]",
      "fe80::1",
      "fc00::1",
      "fd12::1",
      "ff02::1",
      "::ffff:10.0.0.1",
    ]) {
      expect(isPublicRoutableHost(host)).toBe(false);
    }
  });
});

describe("fetchClientMetadataResource", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFetch(
    handler: (url: string) => Response,
  ): ReturnType<typeof vi.fn> {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        return handler(url);
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  function stubDns(
    answersA: Array<{ data: string; type: number }>,
  ): ReturnType<typeof vi.fn> {
    return stubFetch((url) => {
      if (url.includes("cloudflare-dns.com")) {
        const type = new URL(url).searchParams.get("type");
        return new Response(
          JSON.stringify({
            Answer: type === "A" ? answersA : [],
          }),
          { headers: { "content-type": "application/dns-json" } },
        );
      }
      return new Response("metadata");
    });
  }

  it("rejects non-HTTPS URLs", async () => {
    await expect(
      fetchClientMetadataResource("http://example.com/meta"),
    ).rejects.toThrow("requires an HTTPS URL");
  });

  it("rejects URLs with credentials", async () => {
    await expect(
      fetchClientMetadataResource("https://user:pass@example.com/meta"),
    ).rejects.toThrow("must not contain credentials");
  });

  it("rejects methods other than GET and HEAD", async () => {
    await expect(
      fetchClientMetadataResource("https://example.com/meta", {
        method: "POST",
      }),
    ).rejects.toThrow("only GET and HEAD");
  });

  it("rejects an aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchClientMetadataResource("https://8.8.8.8/meta", {
        signal: controller.signal,
      }),
    ).rejects.toThrow();
  });

  it("rejects a private IP literal without fetching", async () => {
    const fetchMock = stubFetch(() => new Response("metadata"));
    await expect(
      fetchClientMetadataResource("https://192.168.1.1/meta"),
    ).rejects.toThrow("public-routable");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a local hostname without fetching", async () => {
    const fetchMock = stubFetch(() => new Response("metadata"));
    await expect(
      fetchClientMetadataResource("https://printer.local/meta"),
    ).rejects.toThrow("public-routable");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches a public IP literal directly with manual redirect", async () => {
    const fetchMock = stubFetch(() => new Response("metadata"));
    const res = await fetchClientMetadataResource("https://8.8.8.8/meta");
    expect(await res.text()).toBe("metadata");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: "GET",
      redirect: "manual",
    });
  });

  it("fetches a hostname that resolves to a public address", async () => {
    stubDns([{ data: "93.184.216.34", type: 1 }]);
    const res = await fetchClientMetadataResource("https://example.com/meta");
    expect(await res.text()).toBe("metadata");
  });

  it("rejects a hostname that resolves to a private address", async () => {
    stubDns([{ data: "10.0.0.1", type: 1 }]);
    await expect(
      fetchClientMetadataResource("https://example.com/meta"),
    ).rejects.toThrow("public-routable");
  });

  it("rejects a hostname with no DNS addresses", async () => {
    stubDns([]);
    await expect(
      fetchClientMetadataResource("https://example.com/meta"),
    ).rejects.toThrow("no DNS addresses");
  });

  it("rejects when the DNS lookup fails", async () => {
    stubFetch((url) => {
      if (url.includes("cloudflare-dns.com")) {
        return new Response("error", { status: 500 });
      }
      return new Response("metadata");
    });
    await expect(
      fetchClientMetadataResource("https://example.com/meta"),
    ).rejects.toThrow("DNS lookup failed");
  });
});
