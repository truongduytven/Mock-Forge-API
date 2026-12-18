import { addResource, makeProject, makeRoute } from "../src/lib/model";
import { test, expect, type Page } from "@playwright/test";
const photo = async (page: Page, name: string) => {
  await page.waitForTimeout(230);
  await page.screenshot({ path: "test-results/" + name + ".png" });
};
const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first().click();
const status = (page: Page) => page.getByLabel("HTTP status", { exact: true });
async function change(page: Page, n: number) {
  await status(page).fill(String(n));
  await status(page).press("Escape");
  await expect(status(page)).toHaveValue(String(n));
}
test("Tạo từ JSON, thử nháp, lưu và xử lý hai phiên", async ({
  page,
  browser,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/admin", async (route) => {
    await new Promise((r) => setTimeout(r, 180));
    await route.continue();
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "API đầu tiên của bạn" }),
  ).toBeVisible();
  await photo(page, "empty");
  await page.getByLabel("Path", { exact: true }).fill("/hello");
  const payload = {
    name: "Đỗ An",
    active: false,
    value: 0,
    list: [null, 'a"b'],
  };
  await page.evaluate(
    (v) => navigator.clipboard.writeText(JSON.stringify(v, null, 2)),
    payload,
  );
  await click(page, "Dán JSON");
  await expect(page.locator(".cm-content")).toContainText("Đỗ An");
  await photo(page, "edit");
  await click(page, "Lưu");
  await expect(page.locator("footer")).toContainText("Đã lưu");
  await click(page, "Sao chép URL");
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toMatch(/\/mock\/sandbox\/dev\/hello$/);
  const first = await request.get(url);
  expect(first.status()).toBe(200);
  expect(await first.json()).toEqual(payload);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
  });
  await click(page, "Sao chép URL");
  const fallback = page.getByRole("dialog", { name: "Sao chép nội dung" });
  await expect(fallback.getByRole("textbox")).toHaveValue(url);
  await fallback.getByRole("button", { name: "Đóng" }).click();
  await page.evaluate(() => Reflect.deleteProperty(navigator, "clipboard"));
  await change(page, 422);
  await page.getByLabel("Đích gửi thử").click();
  await page.getByRole("option", { name: "Thử bản nháp" }).click();
  await click(page, "Gửi thử");
  await expect(page.locator(".trace")).toContainText("422");
  expect((await request.get(url)).status()).toBe(200);
  const writes: Record<string, unknown>[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/api/admin") && req.method() === "POST")
      writes.push(req.postDataJSON());
  });
  await page.keyboard.press("Control+s");
  await expect.poll(async () => (await request.get(url)).status()).toBe(422);
  expect(writes.map((r) => r.action)).toEqual(["updateConfig"]);
  expect(writes[0]).not.toHaveProperty("project");
  expect(writes[0].patch).toMatchObject({
    cases: [{ fields: { status: 422 } }],
  });
  await page.getByLabel("Đích gửi thử").click();
  await page.getByRole("option", { name: "Gọi URL đã lưu" }).click();
  await click(page, "Gửi thử");
  await expect(page.locator(".trace")).not.toContainText("Nháp");
  await page.locator("footer button").click();
  await expect(page.locator(".log").first()).toContainText("422");
  await photo(page, "history");
  await click(page, "Thu gọn");
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 860 },
  });
  const other = await ctx.newPage();
  await other.goto(process.env.MOCK_TEST_ORIGIN!);
  await expect(status(other)).toHaveValue("422");
  await change(page, 503);
  await click(page, "Lưu");
  await expect.poll(async () => (await request.get(url)).status()).toBe(503);
  await change(other, 409);
  await click(other, "Lưu");
  await expect(other.getByRole("dialog")).toContainText("Xung đột phiên bản");
  await photo(other, "conflict");
  await click(other, "Mở bản mới");
  await other
    .getByRole("dialog", { name: "Bỏ bản nháp?" })
    .getByRole("button", { name: "Hủy" })
    .click();
  await click(other, "Giữ bản nháp");
  await expect(status(other)).toHaveValue("409");
  await ctx.close();
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText('{"x": }');
  await expect(page.getByText(/JSON sai ở dòng/)).toBeVisible();
  await photo(page, "invalid");
  expect(errors).toEqual([]);
});
test("Mẫu, tỷ lệ, khóa và màn hẹp", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.goto("/");
  await click(page, "Thao tác nhanh");
  await page.getByRole("menuitem", { name: "Mở project mẫu" }).click();
  await expect(page.getByLabel("Path", { exact: true })).toHaveValue("/claims");
  await click(page, "Gửi thử");
  await expect(page.locator(".trace")).toContainText("201");
  await photo(page, "demo");
  await page.getByTitle("/quotes", { exact: true }).click();
  await expect(page.getByText("Tổng 100% / 100%")).toBeVisible();
  await photo(page, "weights");
  await page.getByLabel("Tỷ lệ Thành công").fill("79");
  await click(page, "Lưu");
  await expect(page.locator("main [role=alert]")).toContainText("100%");
  await page.getByLabel("Tỷ lệ Thành công").fill("80");
  await click(page, "Cài đặt project và API key");
  await click(page, "Xóa project");
  const deletion = page.getByRole("dialog", { name: "Xóa project?" });
  await expect(deletion.getByRole("button", { name: "Hủy" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(deletion).toHaveCount(0);
  await page.getByRole("tab", { name: "API key" }).click();
  await click(page, "Cấp khóa mới");
  await expect(page.getByText("Chỉ hiển thị lần này")).toBeVisible();
  const key = await page.locator(".modal>code").innerText();
  await page.getByRole("tab", { name: "Project", exact: true }).click();
  await page.getByLabel("Quyền project").click();
  await page.getByRole("option", { name: "API Key" }).click();
  await click(page, "Xong");
  await click(page, "Lưu");
  const permission = page.getByRole("dialog", { name: "Đổi quyền gọi API?" });
  await permission.getByRole("button", { name: "Đổi quyền" }).click();
  await expect(page.locator("footer")).toContainText("Đã lưu");
  await page.getByLabel("X-Mock-Key", { exact: true }).fill(key);
  await click(page, "Gửi thử");
  await expect(page.locator(".trace")).toContainText("/quotes");
  await expect(page.locator(".trace")).not.toContainText("401");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    key,
  );
  await photo(page, "key");
  await page.getByLabel("Giao diện").click();
  await page.getByRole("option", { name: "Tối" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await photo(page, "dark");
  await page
    .getByLabel("Path", { exact: true })
    .fill("/long/" + "customer-data-".repeat(18));
  for (const width of [1024, 768, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await photo(page, "width-" + width);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByRole("tab", { name: "Thử", exact: true }).click();
    await expect(page.getByLabel("X-Mock-Key", { exact: true })).toHaveValue(
      key,
    );
    await page.getByRole("tab", { name: "Soạn", exact: true }).click();
    await expect(page.getByLabel("Path", { exact: true })).toHaveValue(/long/);
  }
});

test("Nhập OpenAPI giữ endpoint đã lưu, chặn mở bản sao khi còn nháp", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await click(page, "Thao tác nhanh");
  await page.getByRole("menuitem", { name: "Mở project mẫu" }).click();
  await expect(page.getByLabel("Path", { exact: true })).toHaveValue("/claims");
  const post = async (data: object) => {
    const response = await request.post("/api/admin", {
      headers: { Origin: process.env.MOCK_TEST_ORIGIN! },
      data,
    });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const id = (await post({ action: "list" })).find(
    (x: { slug: string }) => x.slug === "insurance",
  ).id;
  const project = await post({ action: "get", id });
  async function upload(doc: object) {
    await click(page, "Thao tác nhanh");
    await page.getByRole("menuitem", { name: "Nhập và xuất" }).click();
    await page
      .locator('input[type="file"]')
      .setInputFiles({
        name: "demo.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(doc)),
      });
  }
  await upload({
    openapi: "3.0.0",
    paths: { "/claims": { post: {} }, "/imported": { get: {} } },
  });
  await expect(page.getByText(/Giữ nguyên endpoint trùng/)).toBeVisible();
  await click(page, "Nhập vào nháp");
  await page
    .getByRole("dialog", { name: "Nhập vào bản nháp?" })
    .getByRole("button", { name: "Nhập vào nháp" })
    .click();
  await expect(page.getByLabel("Path", { exact: true })).toHaveValue(
    "/imported",
  );
  await upload({ schemaVersion: 1, project });
  await expect(page.getByRole("button", { name: "Mở bản sao" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await click(page, "Lưu");
  await expect(page.locator("footer")).toContainText("Đã lưu");
  const saved = await post({ action: "get", id });
  expect(saved.routes.slice(0, -1)).toEqual(project.routes);
  expect(saved.routes.at(-1).path).toBe("/imported");
  expect(saved.envs).toEqual(project.envs);
});

test("Xóa thư mục khi lọc giữ nguyên endpoint, kịch bản và dữ liệu CRUD", async ({
  page,
  request,
}) => {
  const p = makeProject("folder-test");
  addResource(p, "/orders", [{ id: "one", amount: 100 }]);
  p.routes.push({ ...makeRoute(p, "/health"), folder: "Other" });
  const admin = async (data: object) => {
    const res = await request.post("/api/admin", {
      headers: { Origin: process.env.MOCK_TEST_ORIGIN! },
      data,
    });
    expect(res.ok()).toBe(true);
    return res.json();
  };
  const original = await admin({ action: "save", project: p });
  await page.addInitScript(
    (id) => localStorage.setItem("mf.project", id),
    p.id,
  );
  await page.goto("/");
  const search = page.getByPlaceholder("Tìm endpoint");
  await search.fill("GET /orders/:id");
  const actions = (name: string) =>
    page.getByRole("button", { name: "Thao tác thư mục " + name, exact: true });
  const remove = async () => {
    await actions("orders").click();
    await page.getByRole("menuitem", { name: "Xóa thư mục" }).click();
  };
  const dialog = page.getByRole("dialog", { name: "Xóa thư mục?" });
  await remove();
  await expect(dialog).toContainText("6 endpoint");
  await dialog.getByRole("button", { name: "Hủy" }).click();
  await expect(search).toHaveValue("GET /orders/:id");
  await remove();
  await dialog.getByRole("button", { name: "Xóa thư mục" }).click();
  await expect(actions("orders")).toHaveCount(0);
  await expect(search).toHaveValue("");
  await expect(actions("Other")).toBeVisible();
  await expect(page.locator(".tree code")).toHaveCount(7);
  const patch = page.waitForRequest(
    (req) =>
      req.url().endsWith("/api/admin") &&
      req.postDataJSON().action === "updateProject",
  );
  await click(page, "Lưu");
  expect((await patch).postDataJSON().patch.routes).toEqual(
    p.routes.slice(0, 6).map(({ id }) => ({ id, fields: { folder: "" } })),
  );
  await expect(page.locator("footer")).toContainText("Đã lưu");
  const saved = await admin({ action: "get", id: p.id });
  expect(saved.envs).toEqual(original.envs);
  expect(saved.routes).toEqual(
    original.routes.map((r: { folder: string }) =>
      r.folder === "orders" ? { ...r, folder: "" } : r,
    ),
  );
  await page.reload();
  await expect(page.locator(".tree code")).toHaveCount(7);
  await expect(actions("orders")).toHaveCount(0);
  await actions("Other").click();
  await page.getByRole("menuitem", { name: "Đổi tên" }).click();
  const input = page.getByRole("textbox", { name: "Tên thư mục" });
  await input.fill("Theo dõi");
  await input.press("Enter");
  await actions("Theo dõi").click();
  await page.getByRole("menuitem", { name: "Tạo endpoint" }).click();
  await page.getByLabel("Path", { exact: true }).fill("/ready");
  await click(page, "Lưu");
  await expect(page.locator("footer")).toContainText("Đã lưu");
  const updated = await admin({ action: "get", id: p.id });
  expect(updated.routes.slice(-2).map((r: { folder: string }) => r.folder)).toEqual(["Theo dõi", "Theo dõi"]);
});
