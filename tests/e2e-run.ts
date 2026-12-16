import { spawnSync } from "node:child_process";
import { withServer } from "./server";
withServer(async (origin) => {
  const result = spawnSync("pnpm", ["exec", "playwright", "test"], {
    stdio: "inherit",
    env: { ...process.env, MOCK_TEST_ORIGIN: origin },
  });
  if (result.status !== 0) throw Error("Playwright không đạt");
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
