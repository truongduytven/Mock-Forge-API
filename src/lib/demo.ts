import {
  makeProject,
  makeEnv,
  makeRoute,
  makeCase,
  addResource,
  type Condition,
} from "./model";
export function demo() {
  const p = makeProject("insurance");
  p.name = "Insurance";
  p.envs.push(makeEnv("uat"));
  const claims = makeRoute(p, "/claims", "POST"),
    quotes = makeRoute(p, "/quotes");
  claims.sample.body = JSON.stringify(
    { policyNo: "HD-001", amount: 1250000 },
    null,
    2,
  );
  p.routes = [claims, quotes];
  const policy = (op: Condition["op"], value = ""): Condition => ({
    source: "body",
    key: "policyNo",
    op,
    value,
    typed: false,
  });
  for (const e of p.envs) {
    const a = makeCase("Bảo trì", "maintenance", 503, {
      code: "MAINTENANCE",
      message: "Thử lại sau",
    });
    a.headers = [{ key: "Retry-After", value: "30", on: true }];
    a.conditions = [
      { ...policy("=", "maintenance"), source: "headers", key: "X-Demo-Mode" },
    ];
    const b = makeCase("Thiếu mã", "required", 422, {
      code: "POLICY_REQUIRED",
      errors: [{ field: "policyNo", message: "Vui lòng nhập mã hợp đồng" }],
    });
    b.conditions = [policy("thiếu"), policy("null"), policy("rỗng")];
    b.all = false;
    const d = makeCase("Trùng hồ sơ", "duplicate", 409, {
      code: "DUPLICATE_CLAIM",
    });
    d.conditions = [policy("=", "HD-DUP")];
    const l = makeCase("Từ chối nghiệp vụ", "locked", 200, {
      success: false,
      code: "E001",
      message: "Hợp đồng đang bị khóa",
    });
    l.conditions = [policy("=", "HD-LOCK")];
    const ok = makeCase("Thành công", "success", 201, {
      id: "{{uuid}}",
      policyNo: "{{body.policyNo}}",
      amount: "{{body.amount}}",
      status: "PENDING",
    });
    ok.template = true;
    ok.min = ok.max = 350;
    ok.defaults = { "body.policyNo": "HD-DEMO", "body.amount": 0 };
    Object.assign(claims.configs[e.id], {
      override: true,
      cases: [
        a,
        b,
        d,
        l,
        ok,
        makeCase("Lỗi máy chủ", "server-error", 500, { code: "SERVER_ERROR" }),
      ],
      fallback: ok.id,
    });
    const q = quotes.configs[e.id];
    q.override = true;
    q.mode = "random";
    q.cases = [
      makeCase("Thành công", "success", 200, { premium: 120000 }),
      makeCase("Thiếu dữ liệu", "invalid", 422, { code: "INVALID" }),
      makeCase("Dịch vụ bận", "busy", 503, { code: "BUSY" }),
    ];
    q.cases.forEach((x, i) => (x.weight = [8000, 1500, 500][i]));
    q.fallback = q.cases[0].id;
  }
  addResource(p, "/customers", [
    { id: "1", name: "Nguyễn An", city: "Huế" },
    { id: "2", name: "Trần Bình", city: "Đà Nẵng" },
  ]);
  for (const r of p.routes.filter((r) => r.resource))
    for (const c of Object.values(r.configs)) {
      c.override = true;
      c.cases.push(
        makeCase("Lỗi máy chủ", "server-error", 500, { code: "SERVER_ERROR" }),
      );
    }
  return p;
}
