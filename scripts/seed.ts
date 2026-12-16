import { connect, target } from "./env";
import { demo } from "../src/lib/demo";
import { save, pool } from "../src/db/store";
async function main() {
  const t = target("seed");
  const client = await connect(t);
  await client.end();
  process.env.DATABASE_URL = t.url;
  try {
    const p = await save(demo(), true);
    console.log(p.slug, p.version);
  } finally {
    await pool().end();
  }
}
main().catch(() => {
  console.error("Không thể seed, kiểm tra target dev/test và migration");
  process.exitCode = 1;
});
