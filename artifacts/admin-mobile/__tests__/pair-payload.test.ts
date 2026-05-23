// Smoke-test for QR-payload-parser. Sikrer at vi avviser ukjente
// payloads og aksepterer gyldige matrixcore-mobile-pair-strenger.

function parsePayload(data: string): unknown {
  try {
    const j = JSON.parse(data);
    if (j?.kind === "matrixcore-mobile-pair" && j?.token && j?.baseUrl && j?.tenantId) {
      return j;
    }
  } catch { /* not json */ }
  return null;
}

describe("pair payload parser", () => {
  it("accepts a well-formed payload", () => {
    const raw = JSON.stringify({
      v: 1,
      kind: "matrixcore-mobile-pair",
      token: "abc123abc123abc1",
      baseUrl: "https://admin.example.com",
      tenantId: "t1",
      userId: "u1",
      expiresAt: new Date().toISOString(),
    });
    expect(parsePayload(raw)).not.toBeNull();
  });

  it("rejects an unrelated QR", () => {
    expect(parsePayload("https://example.com")).toBeNull();
    expect(parsePayload("{}")).toBeNull();
    expect(parsePayload(JSON.stringify({ kind: "other", token: "x" }))).toBeNull();
  });
});
