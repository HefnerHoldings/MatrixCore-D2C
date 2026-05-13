// Task #2191 — Cross-origin URL-resolving for video-anmeldelser.
//
// Når storefront kjører på et annet domene enn admin (f.eks.
// royaltan.no vs. admin.matrixcore.app), MÅ /objects/...-paths
// resolveres mot admin-origin (STOREFRONT_PUBLIC_URL), ikke mot
// request-host. Ellers ville en kunde-PUT fra storefront persistert
// en URL som peker til storefront-domenet og ikke kan spilles av i
// admin-vinduet.
//
// Vi tester `resolveObjectPublicUrl` direkte med en mock-request fra
// storefront-origin og bekrefter at output-URL-en bruker
// STOREFRONT_PUBLIC_URL når den er satt, og ellers faller tilbake til
// request-host.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { resolveObjectPublicUrl } from "./storefront-v1";

function mockReq(host: string, protocol: "http" | "https" = "https") {
  return {
    protocol,
    get(name: string): string | undefined {
      return name.toLowerCase() === "host" ? host : undefined;
    },
  };
}

test("resolveObjectPublicUrl: STOREFRONT_PUBLIC_URL overstyrer request-host (cross-origin)", () => {
  const prev = process.env.STOREFRONT_PUBLIC_URL;
  process.env.STOREFRONT_PUBLIC_URL = "https://admin.matrixcore.app";
  try {
    const req = mockReq("royaltan.no");
    const url = resolveObjectPublicUrl(req, "/objects/uploads/abc-123");
    assert.equal(url, "https://admin.matrixcore.app/objects/uploads/abc-123");
  } finally {
    if (prev === undefined) delete process.env.STOREFRONT_PUBLIC_URL;
    else process.env.STOREFRONT_PUBLIC_URL = prev;
  }
});

test("resolveObjectPublicUrl: faller tilbake til request-host når STOREFRONT_PUBLIC_URL ikke er satt", () => {
  const prev = process.env.STOREFRONT_PUBLIC_URL;
  delete process.env.STOREFRONT_PUBLIC_URL;
  try {
    const req = mockReq("admin.example.com");
    const url = resolveObjectPublicUrl(req, "/objects/foo");
    assert.equal(url, "https://admin.example.com/objects/foo");
  } finally {
    if (prev !== undefined) process.env.STOREFRONT_PUBLIC_URL = prev;
  }
});

test("resolveObjectPublicUrl: absolutte http(s)-URL-er passerer gjennom uendret", () => {
  const prev = process.env.STOREFRONT_PUBLIC_URL;
  process.env.STOREFRONT_PUBLIC_URL = "https://admin.matrixcore.app";
  try {
    const req = mockReq("royaltan.no");
    const url = resolveObjectPublicUrl(req, "https://cdn.example.com/v.mp4");
    assert.equal(url, "https://cdn.example.com/v.mp4");
  } finally {
    if (prev === undefined) delete process.env.STOREFRONT_PUBLIC_URL;
    else process.env.STOREFRONT_PUBLIC_URL = prev;
  }
});

test("resolveObjectPublicUrl: legger til ledende slash hvis path mangler det", () => {
  const prev = process.env.STOREFRONT_PUBLIC_URL;
  process.env.STOREFRONT_PUBLIC_URL = "https://admin.matrixcore.app";
  try {
    const req = mockReq("royaltan.no");
    const url = resolveObjectPublicUrl(req, "objects/bar");
    assert.equal(url, "https://admin.matrixcore.app/objects/bar");
  } finally {
    if (prev === undefined) delete process.env.STOREFRONT_PUBLIC_URL;
    else process.env.STOREFRONT_PUBLIC_URL = prev;
  }
});
