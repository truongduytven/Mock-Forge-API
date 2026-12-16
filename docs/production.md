# Phát hành MockForge trên Neon và Vercel

Bản khởi tạo gồm [SQL 0000_mockforge](../drizzle/0000_mockforge.sql), [journal](../drizzle/meta/_journal.json), [snapshot](../drizzle/meta/0000_snapshot.json), [schema](../src/db/schema/index.ts) và [runner](../scripts/migrate.ts). Đây là hướng dẫn vận hành. Kiểm tra trạng thái thực tế bằng db:status trên đúng đích và log workflow của SHA phát hành.

## 1. Tách hạ tầng

Production chỉ lưu cấu hình và dữ liệu giả lập. DEV, UAT là môi trường logic của project trong cùng một lần triển khai. Không dùng database nghiệp vụ, kể cả bản sao có thông tin thật. Chọn gói dịch vụ và giới hạn sử dụng được chủ tài khoản phê duyệt.

1. Trong Neon tạo project dành riêng cho MockForge. Tạo branch production độc lập và database ví dụ mockforge_prod. Chọn region gần Vercel Functions. Mở Connect, chọn đúng branch, database và role. Ghi nhận host direct hiển thị trong console và tên database để đối chiếu độc lập.
2. Dùng role migration có quyền DDL trong database này, tạo schema drizzle, quản lý bảng, index và sequence của ứng dụng. Tạo role runtime riêng, không cấp CREATEDB, quyền quản trị hay quyền thay schema. Kiểm tra role không thừa kế quyền chủ sở hữu. Thiết lập quyền mặc định trước lần migrate đầu, dùng chủ database hoặc người quản trị có thẩm quyền. Thay các tên bên dưới theo môi trường. Đây là cấp quyền hạ tầng một lần, không phải SQL tạo bảng.
3. Chọn cùng branch và database, lấy URL **direct** của role migration và URL **pooled** của role runtime (thường có `-pooler` trong host). Giữ TLS theo chuỗi Neon cung cấp. Không thêm tùy chọn bỏ xác minh TLS. Runner chấp nhận host direct kết thúc .neon.tech và sslmode=require hoặc verify-full ở production. Xem [kết nối Neon](https://neon.com/docs/connect/connection-pooling).
4. Tạo target Development và Preview độc lập, dùng role và secret riêng. Không đặt URL production ở phạm vi All Environments. Với preview tự động, hoàn tất migration trên branch preview tương ứng trước khi cho phép build phụ thuộc schema đó. Test dùng PostgreSQL tạm trong CI.

```sql
-- Thực hiện bởi quản trị viên trong database riêng đã chọn.
GRANT CONNECT ON DATABASE mockforge_prod TO mockforge_runtime;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO mockforge_runtime;
GRANT USAGE, CREATE ON SCHEMA public TO mockforge_migrator;
ALTER DEFAULT PRIVILEGES FOR ROLE mockforge_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mockforge_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE mockforge_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO mockforge_runtime;
```

Chỉ dùng schema public dành riêng cho MockForge. Nếu bảng đã tồn tại trước khi thiết lập quyền mặc định, quản trị viên cần kiểm tra quyền trên các bảng và sequence hiện có. Không cấp runtime quyền ghi lịch sử drizzle. Pool trong [store](../src/db/store.ts) giới hạn 4 kết nối mỗi instance, chờ kết nối 6 giây, idle 10 giây. Xem [Vercel Node.js runtime](https://vercel.com/docs/functions/runtimes/node-js).

## 2. Cấu hình biến và bảo vệ phát hành

| Nơi cấu hình | Biến | Giá trị |
| --- | --- | --- |
| Vercel Production | DATABASE_URL | URL pooled, role runtime production |
| GitHub Environment production, secret | DATABASE_URL_DIRECT | URL direct, role DDL |
| GitHub Environment production, variable | EXPECTED_DB_HOST | Host direct đã duyệt, không giao thức, port hay password |
| GitHub Environment production, variable | EXPECTED_DB_NAME | Tên database thực tế |
| Workflow migration | DB_TARGET | production, gán tại bước migration |
| Development, Preview | DB_TARGET, DATABASE_URL_DIRECT, EXPECTED_DB_HOST, EXPECTED_DB_NAME | development hoặc preview và thông tin direct tương ứng trong job migration riêng |
| CI thông thường | TEST_DATABASE_URL | URL local, direct vào mockforge_test dùng một lần |

Không dùng NEXT_PUBLIC_ cho bí mật. Không in connection string, không lưu secret trong Git, ảnh hay artifact, không cấp secret production cho pull request. Ngoài Next, dotenv đọc biến tiến trình trước, sau đó .env.local rồi .env. Trong CI giá trị truyền có sẵn được giữ nguyên. Tách credential direct khỏi runtime và build Vercel.

Trong GitHub tạo Environment tên **production**, giới hạn deployment branch là main, bật required reviewers nếu có. Bảo vệ main, duyệt thay đổi workflow, lockfile, schema, SQL và metadata. [Workflow CI](../.github/workflows/ci.yml) dùng PostgreSQL 17 tạm và kiểm tra cài đặt theo lockfile, TypeScript, ESLint, Vitest, migration, production build, HTTP và Playwright. [Workflow migration](../.github/workflows/migrate-production.yml) chỉ khởi động thủ công, xác nhận SHA chính xác và kết quả CI push trên main, dùng concurrency riêng và không hủy job đang chạy. Tham khảo [cú pháp GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax).

Trong Vercel cấu hình Next.js, Node 22, thư mục gốc repository, install bằng pnpm install --frozen-lockfile và build bằng pnpm build. Tắt phát hành tự động từ push lên main cho đến khi có quy trình kiểm soát. Có thể ngắt tích hợp tự deploy, sau đó phát hành thủ công từ checkout sạch của SHA đã qua migration. Nếu dùng staged deployment, đảm bảo build lấy biến Production và chỉ gán domain sau khi đạt kiểm tra. Không dùng bản Preview kết nối database Preview làm bản Production. Đọc [môi trường Vercel](https://vercel.com/docs/deployments/environments) và [promote deployment](https://vercel.com/docs/deployments/promoting-a-deployment).

## 3. Vòng đời schema

| Lệnh | Hành vi |
| --- | --- |
| pnpm db:generate | Chạy Drizzle Kit ở máy phát triển sau khi sửa src/db/schema. Review SQL và commit cùng snapshot, journal, schema. |
| pnpm db:check | Kiểm tra file, chuỗi snapshot, journal và Drizzle Kit. Generate trên bản sao tạm để phát hiện drift. Migrate rồi đối chiếu trên PostgreSQL tạm. |
| pnpm db:status | Đọc file và drizzle.__drizzle_migrations. Đối chiếu thứ tự, timestamp, SHA-256 và liệt kê đã áp dụng, còn chờ. Không tạo schema hay bảng. |
| pnpm db:migrate | Áp dụng phần còn thiếu trên development, preview hoặc test được chọn. Chặn DB_TARGET=production. |
| pnpm db:migrate:prod | Chỉ dùng qua workflow main với target production và migration đã commit. |
| pnpm db:seed | Chủ động thêm insurance nếu chưa có ở development hoặc test. Chặn preview và production. |
| pnpm test:migrations | Tạo DB test riêng, chạy hai runner, fixture, chạy lại, nâng cấp, cố ý lỗi và xác minh rollback. |

Ví dụ phát triển sau khi cấu hình biến.

```sh
pnpm db:generate --name add_example
pnpm db:check
pnpm test:migrations
pnpm db:status
pnpm db:migrate
pnpm db:status
```

Dùng [quy trình generate của Drizzle](https://orm.drizzle.team/docs/drizzle-kit-generate) cho một lịch sử SQL duy nhất. Không sửa migration đã áp dụng. Không dùng push, tạo bảng bằng dashboard, seed tự động hoặc generate trên production. Không migrate trong postinstall, build, cold start, HTTP route hoặc mỗi lần Vercel Preview build. Với test, DB_TARGET=test chỉ dùng TEST_DATABASE_URL, không có mặc định từ DATABASE_URL.

## 4. Thứ tự phát hành

1. Duyệt SQL và kiểm tra CI của commit định phát hành trên main. Với thay đổi ảnh hưởng dữ liệu, xác nhận điểm khôi phục hoặc bản sao lưu đã kiểm thử, khả năng khôi phục trong thời gian yêu cầu và người phụ trách. Không chạy migration nếu target hoặc phương án khôi phục chưa rõ.
2. Mở GitHub Actions → **Migrate Neon production** → Run workflow, chọn main và nhập release_sha đầy đủ. Đối chiếu SHA, host direct, database và branch với console Neon trước khi duyệt job. DB_TARGET được truyền độc lập. Runner so host, path database, loại kết nối và tên database trả về từ current_database() trước khi ghi. Biến thiếu hoặc sai sẽ dừng. Bảo vệ bằng phân quyền của Environment vẫn cần thiết vì tên stage không chứng minh được danh tính branch nếu cấu hình sai cả host lẫn secret.
3. [Runner lịch sử](../scripts/history.ts) giữ [PostgreSQL advisory lock](https://www.postgresql.org/docs/17/functions-admin.html) trong cùng phiên direct với migrator. Chờ tối đa 30 giây để lấy lock, giới hạn mỗi statement 60 giây và chờ khóa SQL 10 giây. Drizzle áp dụng SQL còn thiếu theo thứ tự trong transaction PostgreSQL. Sau đó kiểm tra lịch sử, bảng, kiểu cột, NOT NULL, khóa, constraint và index chính theo snapshot. Nhả lock và đóng client trong finally. Khi không còn migration, runner bỏ qua DDL.
4. Kiểm tra bước db:status không còn pending. Workflow thành công đã áp dụng SQL, không thực thi lại bằng tay. Nếu lỗi, dừng phát hành và kiểm tra mục xử lý sự cố.
5. Phát hành đúng SHA lên Vercel Production sau khi migration đạt. Nếu không thể chặn auto deploy, dùng hai lần phát hành tương thích ngược. Lần đầu chỉ bổ sung schema và giữ code hoạt động với schema cũ, chạy migration, rồi lần sau mới cho code dùng schema mới. Tách bước bổ sung cột, backfill có thể chạy lại, chuyển đọc ghi và gỡ cột cũ thành các lần riêng.

## 5. Smoke test và sự cố

Dùng domain thật, tạo project giả mới có slug riêng như smoke-RELEASE (thay RELEASE bằng SHA ngắn chữ thường). Tạo DEV, GET /health trả 200 với JSON giả, rồi chủ động tạo resource customers. Kiểm tra cả quyền của runtime trên sequence log và khả năng ghi CRUD.

```sh
BASE=https://TEN-MIEN/mock/smoke-abc123/dev
curl -i "$BASE/health"
curl -i "$BASE/customers" --json '{"id":"smoke1","name":"Demo"}'
curl -i "$BASE/customers/smoke1"
curl -i -X PATCH "$BASE/customers/smoke1" --json '{"name":"Test"}'
curl -i -X DELETE "$BASE/customers/smoke1"
curl -i "$BASE/customers/smoke1"
```

Kỳ vọng lần lượt 200, 201, 200, 200, 204, 404. Xác minh log, version và status trong workspace. Đổi health sang 503 rồi gọi lại đúng URL. Nếu cần xác minh CORS, thêm origin test vào DEV và kiểm tra preflight trên trình duyệt. Chỉ dọn project smoke đã xác nhận đúng slug.

Nếu SQL lỗi, kiểm tra lịch sử và trạng thái thực tế, truy dấu migration bằng tên và SHA. Không tự sửa journal hoặc đánh dấu thành công. Nếu bước kiểm tra sau commit thất bại, DDL có thể đã commit. Khắc phục bằng migration mới sau khi thử trên branch cô lập. Không tự động DROP, TRUNCATE hay reset để chữa lỗi. Nếu code lỗi và schema còn tương thích, rollback ứng dụng về bản Vercel đã biết tốt. Khi cần phục hồi dữ liệu, ngừng ghi, khôi phục bản sao đã kiểm thử sang branch riêng, đối chiếu dữ liệu và lịch sử, xác nhận target rồi chuyển cả hai URL cho đúng môi trường theo quy trình duyệt.
