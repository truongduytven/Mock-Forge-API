import { connect, target } from "./env";
import { run, pending, files } from "./history";
import { execFileSync } from "node:child_process";
async function main() {
  const action = process.argv[2];
  if (!["status", "production", "migrate"].includes(action))
    throw Error("Lệnh không hợp lệ");
  const t = target(action);
  if (
    action === "production" &&
    (execFileSync("git", ["status", "--porcelain", "--", "drizzle"]).length ||
      !execFileSync("git", ["ls-files", "drizzle"]).length)
  )
    throw Error("Chỉ dùng migration đã commit");
  console.log(t.stage, t.host, t.db);
  const c = await connect(t);
  try {
    if (action === "status") {
      const left = await pending(c);
      console.log(
        "Đã áp dụng",
        files()
          .map((x) => x.name)
          .filter((x) => !left.includes(x)),
        "Còn chờ",
        left,
      );
    } else await run(c);
  } finally {
    await c.end();
  }
}
main().catch((e) => {
  console.error(
    "Migration dừng",
    e.code ||
      (/^[A-ZĐÀ-Ỹ]/.test(e.message) && !e.message.includes("://")
        ? e.message.split("\n")[0]
        : "Kiểm tra kết nối và lịch sử"),
  );
  process.exitCode = 1;
});
