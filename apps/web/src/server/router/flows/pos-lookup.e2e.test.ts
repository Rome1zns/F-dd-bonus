import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema, type Db } from "@offerkit/db";
import {
  E2E_ENABLED,
  TEST_DB_URL,
  deleteTestKey,
  getTestDb,
  makeClient,
  mintTestKey,
  rawRequest,
} from "./_helpers";

let db: Db | undefined;
let token: string | undefined;
let prefix: string | undefined;

const TEST_PHONE_RAW = "87011234567";
const TEST_PHONE_NORMALIZED = "+77011234567";
const TEST_PHONE_FORMATTED = "+7 (701) 123-45-67";

beforeAll(async () => {
  if (!E2E_ENABLED || !TEST_DB_URL) return;
  ({ db } = await getTestDb(TEST_DB_URL));
  const minted = await mintTestKey(db);
  token = minted.token;
  prefix = minted.prefix;

  // Очищаем тестового клиента перед началом тестов, если он существовал
  await db.delete(schema.customer).where(eq(schema.customer.phone, TEST_PHONE_NORMALIZED));
}, 30_000);

afterAll(async () => {
  if (db) {
    await db.delete(schema.customer).where(eq(schema.customer.phone, TEST_PHONE_NORMALIZED));
    if (prefix) await deleteTestKey(db, prefix);
  }
});

describe.skipIf(!E2E_ENABLED)("POS Customer Lookup and Auto-Registration", () => {
  let createdCustomerId: string;
  let createdMemberId: string;

  it("Test 1: registers new customer with 87011234567 (normalizes to +77011234567, isNew: true, balance: 0, not frozen)", async () => {
    if (!token) throw new Error("setup failed");
    const client = makeClient(token);

    const result = await client.pos.lookup({ phone: TEST_PHONE_RAW });

    expect(result.customer.phone).toBe(TEST_PHONE_NORMALIZED);
    expect(result.customer.isNew).toBe(true);
    expect(result.customer.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(result.loyalty.memberId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(result.loyalty.balance).toBe(0);
    expect(result.loyalty.lifetimePoints).toBe(0);
    expect(result.loyalty.isFrozen).toBe(false);

    createdCustomerId = result.customer.id;
    createdMemberId = result.loyalty.memberId;
  });

  it("Test 2: repeat lookup for the same customer with +7 (701) 123-45-67 returns isNew: false, same id and balance", async () => {
    if (!token) throw new Error("setup failed");
    const client = makeClient(token);

    const result = await client.pos.lookup({ phone: TEST_PHONE_FORMATTED });

    expect(result.customer.phone).toBe(TEST_PHONE_NORMALIZED);
    expect(result.customer.isNew).toBe(false);
    expect(result.customer.id).toBe(createdCustomerId);
    expect(result.loyalty.memberId).toBe(createdMemberId);
    expect(result.loyalty.balance).toBe(0);
    expect(result.loyalty.lifetimePoints).toBe(0);
    expect(result.loyalty.isFrozen).toBe(false);
  });

  it("Test 3: throws BAD_REQUEST on invalid phone number format", async () => {
    if (!token) throw new Error("setup failed");
    const client = makeClient(token);

    // Проверка через типизированный SDK клиент
    await expect(client.pos.lookup({ phone: "invalid-phone" })).rejects.toThrow(
      /Invalid Kazakhstan phone number format/i,
    );

    await expect(client.pos.lookup({ phone: "+1234567890" })).rejects.toThrow(
      /Invalid Kazakhstan phone number format/i,
    );

    // Проверка через прямой HTTP запрос с кассовым заголовком x-api-key
    const res = await rawRequest(
      new Request("http://test.local/api/v1/pos/customers/lookup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": token,
        },
        body: JSON.stringify({ phone: "12345" }),
      }),
    );

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Invalid Kazakhstan phone number format");
  });

  it("Test 4: authenticates via x-api-key header directly (1C POS integration)", async () => {
    if (!token) throw new Error("setup failed");

    const res = await rawRequest(
      new Request("http://test.local/api/v1/pos/customers/lookup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": token,
        },
        body: JSON.stringify({ phone: TEST_PHONE_RAW }),
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.customer.id).toBe(createdCustomerId);
    expect(json.customer.phone).toBe(TEST_PHONE_NORMALIZED);
    expect(json.customer.isNew).toBe(false);
    expect(json.loyalty.memberId).toBe(createdMemberId);
    expect(json.loyalty.balance).toBe(0);
    expect(json.loyalty.isFrozen).toBe(false);
  });
});
