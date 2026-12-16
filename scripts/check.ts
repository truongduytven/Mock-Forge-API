import {
  cpSync,
  mkdtempSync,
  rmSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { files, run } from "./history";
import { temporary, session } from "./temporary";
import assert from "node:assert/strict";
async function main() {
  const dir = mkdtempSync(".check-");
  try {
    const count = files().length;
    assert.equal(readdirSync("drizzle/meta").length, count + 1);
    let prev = "00000000-0000-0000-0000-000000000000";
    for (const f of readdirSync("drizzle/meta")
      .filter((s) => s.endsWith("_snapshot.json"))
      .sort()) {
      const snap = JSON.parse(readFileSync("drizzle/meta/" + f, "utf8"));
      assert.equal(snap.prevId, prev);
      prev = snap.id;
    }
    execFileSync("pnpm", ["exec", "drizzle-kit", "check"], {
      stdio: "inherit",
    });
    cpSync("drizzle", dir, { recursive: true });
    execFileSync(
      "pnpm",
      [
        "exec",
        "drizzle-kit",
        "generate",
        "--dialect=postgresql",
        "--schema=src/db/schema/index.ts",
        "--out=" + dir,
        "--name=drift",
      ],
      { stdio: "inherit", timeout: 30000 },
    );
    assert.equal(files(dir).length, count, "Schema thay đổi, cần db:generate");
    await temporary((url) => session(url, (c) => run(c)));
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
