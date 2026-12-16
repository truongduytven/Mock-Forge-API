import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { temporary, session } from "../scripts/temporary";
import { run } from "../scripts/history";
export async function withServer(
  fn: (origin: string, restart: () => Promise<void>) => Promise<void>,
) {
  await temporary(async (url) => {
    await session(url, (c) => run(c));
    const socket = createServer().listen(0, "127.0.0.1");
    await once(socket, "listening");
    const address = socket.address();
    if (!address || typeof address === "string")
      throw Error("Không thể mở port");
    const port = address.port;
    const origin = "http://127.0.0.1:" + port;
    socket.close();
    await once(socket, "close");
    let child: ReturnType<typeof spawn>;
    async function stop() {
      if (child && child.exitCode === null && child.signalCode === null) {
        const done = once(child, "exit");
        child.kill("SIGTERM");
        await done;
      }
    }
    async function start() {
      await stop();
      child = spawn(
        process.execPath,
        [
          "node_modules/next/dist/bin/next",
          "start",
          "-H",
          "127.0.0.1",
          "-p",
          String(port),
        ],
        {
          env: {
            ...process.env,
            DATABASE_URL: url,
            DATABASE_URL_DIRECT: "",
            DB_TARGET: "test",
            NODE_ENV: "production",
          },
          stdio: "inherit",
        },
      );
      for (let i = 0; i < 100; i++) {
        if (child.exitCode !== null) throw Error("Cần chạy pnpm build trước");
        try {
          if ((await fetch(origin)).ok) return;
        } catch {}
        await sleep(150);
      }
      throw Error("Server không phản hồi");
    }
    try {
      await start();
      await fn(origin, start);
    } finally {
      await stop();
    }
  });
}
