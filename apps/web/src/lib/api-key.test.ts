import { describe, expect, it } from "vitest";
import { mintApiKey, parseApiKeyHeader } from "./api-key";

describe("parseApiKeyHeader", () => {
  it("returns null for null or empty string", () => {
    expect(parseApiKeyHeader(null)).toBeNull();
    expect(parseApiKeyHeader("")).toBeNull();
    expect(parseApiKeyHeader("   ")).toBeNull();
  });

  it("parses valid Bearer token", () => {
    const rawKey = `offerkit_${"a".repeat(12)}_${"b".repeat(40)}`;
    const parsed = parseApiKeyHeader(`Bearer ${rawKey}`);
    expect(parsed).toEqual({
      prefix: "a".repeat(12),
      secret: "b".repeat(40),
    });
  });

  it("parses valid direct x-api-key token without Bearer prefix", () => {
    const rawKey = `offerkit_${"c".repeat(12)}_${"d".repeat(40)}`;
    const parsed = parseApiKeyHeader(rawKey);
    expect(parsed).toEqual({
      prefix: "c".repeat(12),
      secret: "d".repeat(40),
    });
  });

  it("parses token with surrounding whitespace", () => {
    const rawKey = `offerkit_${"x".repeat(12)}_${"y".repeat(40)}`;
    const parsed = parseApiKeyHeader(`  ${rawKey}  `);
    expect(parsed).toEqual({
      prefix: "x".repeat(12),
      secret: "y".repeat(40),
    });
  });

  it("rejects token with invalid prefix length or secret length", () => {
    expect(parseApiKeyHeader(`offerkit_short_secret`)).toBeNull();
    expect(parseApiKeyHeader(`offerkit_${"a".repeat(11)}_${"b".repeat(40)}`)).toBeNull();
    expect(parseApiKeyHeader(`offerkit_${"a".repeat(12)}_${"b".repeat(39)}`)).toBeNull();
  });

  it("rejects non-offerkit tokens", () => {
    expect(parseApiKeyHeader(`other_${"a".repeat(12)}_${"b".repeat(40)}`)).toBeNull();
    expect(parseApiKeyHeader("Basic 12345")).toBeNull();
    expect(parseApiKeyHeader("Bearer ")).toBeNull();
  });

  it("roundtrips with mintApiKey", () => {
    process.env["BETTER_AUTH_SECRET"] = "test-secret-123456789012345678901234567890";
    const minted = mintApiKey();
    const fromDirect = parseApiKeyHeader(minted.token);
    expect(fromDirect).toEqual({
      prefix: minted.prefix,
      secret: minted.token.split("_")[2],
    });

    const fromBearer = parseApiKeyHeader(`Bearer ${minted.token}`);
    expect(fromBearer).toEqual({
      prefix: minted.prefix,
      secret: minted.token.split("_")[2],
    });
  });
});
