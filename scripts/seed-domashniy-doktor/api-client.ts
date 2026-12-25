import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient, type Client } from "../../packages/sdk/src/index.ts";
import { mintApiKey } from "../../apps/web/src/lib/api-key.ts";

export interface SeedCliOptions {
  currency: "KZT" | "RUB";
  timezone: string;
  workspaceName: string;
  backdateDays: number;
  dryRun: boolean;
  baseUrl: string;
}

export function parseCliArgs(argv: string[]): SeedCliOptions {
  const opts: SeedCliOptions = {
    currency: "KZT",
    timezone: "Asia/Almaty",
    workspaceName: "Домашний Доктор",
    backdateDays: 28,
    dryRun: false,
    baseUrl: process.env["OFFERKIT_SEED_BASE_URL"] ?? "http://offerkit_web:3000",
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    const nextVal = () => {
      const eq = arg.indexOf("=");
      if (eq !== -1) return arg.slice(eq + 1);
      i++;
      return argv[i] ?? "";
    };
    if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--currency" || arg.startsWith("--currency=")) {
      const val = nextVal().toUpperCase();
      if (val !== "KZT" && val !== "RUB") {
        throw new Error(`Unsupported --currency=${val}; use KZT or RUB`);
      }
      opts.currency = val;
      if (val === "RUB" && !argv.some((a) => a.startsWith("--timezone"))) {
        opts.timezone = "Europe/Moscow";
      }
    } else if (arg === "--timezone" || arg.startsWith("--timezone=")) {
      opts.timezone = nextVal();
    } else if (arg === "--workspace-name" || arg.startsWith("--workspace-name=")) {
      opts.workspaceName = nextVal();
    } else if (arg === "--backdate-days" || arg.startsWith("--backdate-days=")) {
      const num = Number.parseInt(nextVal(), 10);
      if (!Number.isInteger(num) || num < 0 || num > 365) {
        throw new Error(`Invalid --backdate-days=${num}`);
      }
      opts.backdateDays = num;
    } else if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      opts.baseUrl = nextVal();
    }
  }
  return opts;
}

export function loadEnvIfMissing(envPath = "/app/.env"): void {
  try {
    const raw = readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // Env already supplied via container environment.
  }
}

const idempotencyStore = new AsyncLocalStorage<string | undefined>();

export function withIdempotency<T>(key: string, fn: () => Promise<T>): Promise<T> {
  return idempotencyStore.run(key, fn);
}

const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

function createRetryingFetch(): typeof fetch {
  return async (input, init) => {
    const idem = idempotencyStore.getStore();
    let delayMs = 200;
    for (let attempt = 0; attempt < 5; attempt++) {
      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      if (idem && !headers.has("idempotency-key")) {
        headers.set("idempotency-key", idem);
      }
      const res = await fetch(input, { ...init, headers });
      if (!RETRYABLE_STATUS.has(res.status) || attempt === 4) {
        return res;
      }
      await new Promise((r) => setTimeout(r, delayMs));
      delayMs *= 2;
    }
    throw new Error("Unreachable retry loop");
  };
}

export interface ApiSessionHandle {
  client: Client;
  cleanup: () => Promise<void>;
}

export async function openApiSession(baseUrl: string): Promise<ApiSessionHandle> {
  const staticKey = process.env["OFFERKIT_API_KEY"];
  if (staticKey) {
    return {
      client: createClient({ baseUrl, apiKey: staticKey, fetch: createRetryingFetch() }),
      cleanup: async () => {},
    };
  }

  const dbUrl = process.env["DATABASE_URL"];
  if (!dbUrl) {
    throw new Error("DATABASE_URL is required to mint ephemeral bootstrap API key");
  }
  const req = createRequire(path.resolve("/app/apps/web/package.json"));
  const { Pool } = req("pg") as {
    Pool: new (opts: { connectionString: string }) => {
      query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
      end: () => Promise<void>;
    };
  };

  const pool = new Pool({ connectionString: dbUrl });
  const minted = mintApiKey();
  const keyId = `dd_seed_${minted.prefix}`;
  await pool.query(
    `INSERT INTO api_key (id, name, prefix, hashed_secret, scopes, rate_limit_rps)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [keyId, "ephemeral-dd-seeder", minted.prefix, minted.hashedSecret, JSON.stringify(["*"]), 2000],
  );

  return {
    client: createClient({ baseUrl, apiKey: minted.token, fetch: createRetryingFetch() }),
    cleanup: async () => {
      try {
        await pool.query(`DELETE FROM api_key WHERE id = $1`, [keyId]);
      } finally {
        await pool.end();
      }
    },
  };
}
