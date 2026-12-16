import { Client } from "pg";
import { randomBytes } from "node:crypto";
import { testURL } from "./env";
export async function temporary<T>(fn: (url: string) => Promise<T>) {
  const url = new URL(testURL());
  const client = new Client({ connectionString: url.href });
  const name = "mf_" + randomBytes(8).toString("hex") + "_test";
  await client.connect();
  try {
    await client.query("CREATE DATABASE " + name + " TEMPLATE template0");
    url.pathname = "/" + name;
    try {
      return await fn(url.href);
    } finally {
      await client.query("DROP DATABASE " + name + " WITH (FORCE)");
    }
  } finally {
    await client.end();
  }
}
export async function session<T>(url: string, fn: (c: Client) => Promise<T>) {
  const c = new Client({
    connectionString: url,
    statement_timeout: 30000,
    connectionTimeoutMillis: 5000,
  });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}
