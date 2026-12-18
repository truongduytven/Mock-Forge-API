# MockForge

Tạo URL HTTP cho web, React Native, Bruno và Postman. Một endpoint có thể trả nhiều kịch bản hoặc đọc ghi dữ liệu giả trên PostgreSQL. Thay đổi kịch bản, status hay delay và bấm **Lưu** để các client dùng cùng URL nhận hành vi mới.

> Workspace dùng chung. Mọi người có đường dẫn đều có thể sửa cấu hình và thay đổi quyền gọi API. Chỉ sử dụng dữ liệu giả.

Không có đăng nhập. Bất kỳ ai truy cập được cũng có thể đọc dữ liệu, xóa project, cấp hoặc thu hồi khóa và đặt lại quyền public. API key chỉ mô phỏng quyền gọi URL mock tại thời điểm request. Workspace, cấu hình, dữ liệu CRUD và log không riêng tư. Không dùng credential thật, thông tin khách hàng, request production hay database nghiệp vụ.

## Mở lại cụm cục bộ đã khởi tạo

Nếu thư mục làm việc đã có cả `.mockforge-pg/data/PG_VERSION` và `.env.local`, dữ liệu mẫu nằm trên một cụm PostgreSQL 17 riêng chỉ lắng nghe loopback ở cổng 56579. Các tệp này được loại khỏi Git và Vercel. Tại thư mục gốc dự án, kiểm tra trạng thái và bật lại sau khi khởi động máy bằng các lệnh sau.

```sh
pg_ctl -D "$PWD/.mockforge-pg/data" status || pg_ctl -D "$PWD/.mockforge-pg/data" -l "$PWD/.mockforge-pg/server.log" -o "-p 56579 -k '$PWD/.mockforge-pg' -h 127.0.0.1" start
pnpm db:status
pnpm dev -H 127.0.0.1
```

Nếu server đang chạy trên cổng 3000, mở thẳng [MockForge](http://127.0.0.1:3000). Khi muốn dừng hẳn, dừng tiến trình Next.js rồi chạy `pg_ctl -D "$PWD/.mockforge-pg/data" stop -m fast`. Với bản clone mới, làm theo mục tiếp theo.

## Chạy cục bộ

Dùng Node.js 22.13+ (đã thử với 22.23), pnpm 10.34.5 và PostgreSQL 17. Dùng một cụm riêng hoặc database riêng dành cho MockForge. Máy đã có PostgreSQL chạy cục bộ và role của bạn có quyền tạo database có thể dùng các lệnh sau.

```sh
corepack enable
pnpm install --frozen-lockfile
createdb mockforge_dev
createdb mockforge_test
cp -n .env.example .env.local
```

Điền các biến trong `.env.local`. Thay USER, PASSWORD và port cho đúng máy. Encode ký tự đặc biệt trong từng thành phần URL.

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/mockforge_dev
DATABASE_URL_DIRECT=postgresql://USER:PASSWORD@127.0.0.1:5432/mockforge_dev
DB_TARGET=development
EXPECTED_DB_HOST=127.0.0.1
EXPECTED_DB_NAME=mockforge_dev
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/mockforge_test
```

Next.js đọc biến runtime. Các script ngoài Next dùng dotenv, ưu tiên biến có sẵn của tiến trình, sau đó `.env.local` và `.env`, không mở rộng ký tự trong secret CI. Drizzle Kit generate chỉ đọc schema, không dùng URL. Trên Neon, dùng URL pooled cho ứng dụng và direct riêng cho migration theo [quy trình phát hành](docs/production.md).

```sh
pnpm db:status
pnpm db:migrate
pnpm db:status
pnpm dev -H 127.0.0.1
```

Mở [workspace cục bộ](http://127.0.0.1:3000). Chọn method, nhập path như `/products`, dán JSON, chọn status và bấm **Lưu**. Project Sandbox và DEV được tạo cùng lần lưu đầu. Nhấp biểu tượng sao chép cạnh path để lấy URL với params mẫu. Nhấp dòng URL để xem đầy đủ. Dùng **Gửi thử** và chọn **Thử bản nháp** để mô phỏng mà không ghi dữ liệu hoặc **Gọi URL đã lưu** để gọi HTTP thật. Client thử dừng sau 15 giây. Nếu server trả 504, khung phản hồi vẫn hiện status HTTP và body nhận được.

Bấm **Mở project mẫu** trên màn đầu hoặc trong menu **Thao tác nhanh**. Có thể chạy `pnpm db:seed` ở development hoặc `DB_TARGET=test pnpm db:seed` ở test. Seed giữ nguyên project có slug insurance nếu đã tồn tại. Không có seed tự động.

## Gọi API mẫu

Các lệnh sau dùng project mẫu ban đầu. Biến BASE không có dấu gạch chéo ở cuối.

```sh
BASE=http://127.0.0.1:3000/mock/insurance/dev
curl -i "$BASE/claims" --json '{"policyNo":"HD-001","amount":1250000}'
curl -i "$BASE/claims" --json '{}'
curl -i "$BASE/claims" --json '{"policyNo":null}'
curl -i "$BASE/claims" --json '{"policyNo":""}'
curl -i "$BASE/claims" --json '{"policyNo":"HD-DUP"}'
curl -i "$BASE/claims" --json '{"policyNo":"HD-LOCK"}'
curl -i "$BASE/claims" -H 'X-Demo-Mode: maintenance' --json '{}'
curl -i "$BASE/claims" -H 'X-Mock-Scenario: server-error' --json '{}'
curl -i "$BASE/claims" -H 'X-Mock-Scenario: success' --json '{}'
curl -i "$BASE/quotes"
curl -i "${BASE%/dev}/uat/claims" --json '{}'
```

| Request | Kết quả |
| --- | --- |
| HD-001 | 201 sau 350 ms, UUID, amount kiểu number và PENDING |
| policyNo thiếu, null hoặc rỗng | 422 POLICY_REQUIRED |
| HD-DUP | 409 DUPLICATE_CLAIM |
| HD-LOCK | 200 với mã nghiệp vụ E001 |
| X-Demo-Mode bằng maintenance | 503 và Retry-After bằng 30, kể cả khi thiếu policyNo |
| Ép server-error / success | 500 / 201 với HD-DEMO và amount bằng 0 khi thiếu |
| GET quotes | 80% trả 200, 15% trả 422, 5% trả 503 |

Muốn giữ lỗi cho cả nhóm, ghim kịch bản **Lỗi máy chủ** trong DEV rồi lưu. Tháo ghim và lưu để dùng lại chế độ cũ. UAT có cấu hình riêng. Nút thanh trượt cạnh chế độ cho bật X-Mock-Scenario hoặc chọn fallback. Ghi đè bằng header chỉ ảnh hưởng một lần gọi.

### Web, điện thoại và công cụ API

- Web dùng base URL theo mẫu `https://TEN-MIEN/mock/insurance/dev`. Trong Cài đặt → Môi trường, nhập origin web đầy đủ gồm scheme và port nếu có, không có path. Khai báo header cần dùng. Preflight kiểm tra cả origin, method theo route và danh sách header. CORS không thay thế kiểm tra khóa.
- Với React Native đặt base URL vào cấu hình client. Android Emulator thường dùng `http://10.0.2.2:3000/mock/insurance/dev`. Trên điện thoại thật dùng IP LAN của máy chạy server hoặc tên miền HTTPS được phép. Localhost trên điện thoại trỏ về điện thoại. Ưu tiên HTTPS khi client chặn HTTP.
- Chỉ khi được phép trên mạng tin cậy, chạy `pnpm build` rồi `pnpm start -H 0.0.0.0 -p 3000` và giới hạn firewall cho máy thử. Lệnh từ máy kia có dạng `curl -i http://192.168.1.10:3000/mock/insurance/dev/claims --json '{}'`. Thay IP bằng IP máy chủ. Mở cổng này cũng mở quyền chỉnh sửa workspace.
- Trong Bruno giải nén collection, mở thư mục có bruno.json, chọn environment MockForge và sửa baseUrl. Trong Postman nhập JSON collection và sửa biến baseUrl. Dùng biến MOCK_API_KEY khi cần. Trong khung thử có menu sao chép URL, cURL, fetch và Axios với params, query, header và body đang nhập.

```js
const baseUrl = "https://TEN-MIEN/mock/insurance/dev"
const response = await fetch(baseUrl + "/claims", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ policyNo: "HD-001", amount: 1250000 })
})
console.log(response.status, await response.json())
```

### Chọn response

1. Tìm route theo method và path, ưu tiên đoạn tĩnh rồi đến `:id`. Bỏ dấu / cuối. HEAD và OPTIONS có thể khai báo riêng. Preflight chạy trước rule. Trả 404 nếu không có path, 405 kèm Allow nếu sai method.
2. Kiểm tra X-Mock-Key nếu policy yêu cầu. Khi đã lưu project hoặc endpoint, cấp khóa trong Cài đặt → API key, sao chép ngay rồi bật policy ở đúng phạm vi và lưu. Endpoint kế thừa dùng khóa project. Endpoint ghi đè API Key chỉ dùng khóa riêng. Thu hồi khóa cuối khiến phạm vi còn bắt buộc khóa trả 401. Authorization vẫn dùng cho nghiệp vụ. Ví dụ gọi `curl -i "$BASE/quotes" -H "X-Mock-Key: $MOCK_API_KEY"`.
3. Nếu bật, X-Mock-Scenario chọn slug đang bật trước cả ghim. Sai slug trả 400. Sau đó xét ghim, rule từ trên xuống, nhóm ngẫu nhiên hoặc fallback theo chế độ. Rule cần ít nhất một điều kiện. Mỗi kịch bản có một nhóm AND hoặc OR. Bật **Kiểu JSON** để so sánh với 0 hoặc false thay vì chuỗi. Hỗ trợ path, query, headers và body như `items[0].sku`. Với chuỗi, phép lớn hơn và nhỏ hơn dùng thứ tự từ điển.
4. Trọng số lưu bằng phần vạn. Mỗi request rút độc lập một số từ 0 đến 9999. Trong mẫu, 0–7999 trả 200, 8000–9499 trả 422, còn lại trả 503. Số lần thành công sau 100 request có thể khác 80. Chỉ nút Chia đều mới phân phối lại tỷ lệ.
5. Body JSON giữ nguyên kiểu gốc. Chọn Text và đặt Content-Type application/json nếu cần cố ý trả JSON hỏng. HEAD, 204, 205, 304 không có body. Các header điều khiển kết nối, cookie, CORS, điều hướng và nội dung chủ động bị giới hạn. Response có no-store, nosniff và CSP sandbox.
6. Bật Template và dùng `{{params.id}}`, `{{query.page}}`, `{{headers.x-correlation-id}}`, `{{env.currency}}`, `{{body.customer.name}}`, `{{uuid}}`, `{{now}}`, `{{faker.name}}`, `{{faker.email}}`, `{{faker.city}}` hoặc `{{faker.number}}`. Trong JSON, placeholder đứng một mình trong chuỗi sẽ giữ kiểu dữ liệu gốc. Mục Nâng cao hỗ trợ seed cho Faker và UUID. now luôn là thời gian thực. Khai báo dự phòng dạng `{"body.amount":0}`. Biến thiếu và không có dự phòng trả 422. Biến env do người dùng định nghĩa, không có truy cập biến hệ thống.
7. Mở lịch sử để xem metadata, phiên bản và lý do chọn. Poll mỗi 3 giây khi tab hiện. Tối đa 500 dòng mỗi môi trường. Bật ghi trích đoạn trong cài đặt nếu muốn replay với body đã che (tối đa 2048 ký tự mỗi phía, bỏ qua text thô). Replay cần kiểm tra và gửi lại thủ công. Bộ lọc nhạy cảm không loại bỏ được mọi bí mật trong văn bản tự do.

Phím Cmd/Ctrl + S lưu, Cmd/Ctrl + Enter gửi thử, Cmd/Ctrl + K tìm endpoint. Kéo vạch chia để chỉnh độ rộng, nhấp đúp để khôi phục. Trình duyệt chỉ ghi nhớ lựa chọn workspace, kích thước và theme. Bản nháp ở bộ nhớ và mất nếu xác nhận rời trang. Nếu hai người lưu cùng phiên bản, người sau thấy 409 và có thể xem khác biệt, giữ nháp hoặc mở phiên bản mới. Cài đặt cho khôi phục snapshot gần nhất vào nháp. Dữ liệu CRUD, log và khóa không nằm trong snapshot. Xóa project xóa cả lịch sử liên quan.

Mở menu **⋯** cạnh tên thư mục để tạo endpoint trong thư mục, đổi tên hoặc xóa thư mục. Sau khi xác nhận xóa, tất cả endpoint trong thư mục chuyển về nhóm gốc, kể cả những mục đang bị ẩn khi tìm kiếm. Kịch bản và dữ liệu CRUD vẫn được giữ nguyên. Bấm **Lưu** để áp dụng thay đổi.

## CRUD

Chọn **Tạo resource CRUD**, nhập một object hoặc mảng JSON và dùng nguyên mẫu hoặc sinh tối đa 200 dòng với Faker. Bấm Lưu tạo 6 route. Mỗi môi trường có dataset gốc và dữ liệu riêng. Reset trong Cài đặt → Endpoint có yêu cầu xác nhận. Khi kịch bản tùy chỉnh thắng, kể cả HTTP 2xx, không có thao tác CRUD.

```sh
curl -i "$BASE/customers" --json '{"id":"demo42","name":"Lan","city":"Huế"}'
curl -i "$BASE/customers/demo42"
curl -i -X PATCH "$BASE/customers/demo42" --json '{"city":"Đà Nẵng"}'
curl -i -X PUT "$BASE/customers/demo42" --json '{"name":"Mai"}'
curl -i "$BASE/customers?page=1&limit=10&q=Mai&sort=-id&name=Mai"
curl -i -X DELETE "$BASE/customers/demo42"
curl -i "$BASE/customers/demo42"
curl -i "$BASE/customers" -H 'X-Mock-Scenario: server-error' --json '{"id":"skip"}'
```

GET danh sách trả mảng 200, mặc định page 1, limit 20, tối đa 100. q tìm trong JSON. Lọc bằng tên field, sort có dấu trừ để giảm dần. Chỉ dùng id hoặc field của bản ghi mẫu đầu, khi không có mẫu thì dùng dòng hiện có đầu tiên. POST sinh UUID nếu thiếu id và trả 201. ID là số nguyên an toàn hoặc chuỗi 1–120 chữ ASCII, số, gạch dưới hay gạch nối. ID trùng trả 409. PUT thay nội dung, PATCH gộp ở cấp đầu, cả hai giữ id và trả 200. DELETE trả 204. ID không tồn tại trả 404.

## Dữ liệu, giới hạn và trao đổi

```mermaid
erDiagram
  projects ||--o{ environments : contains
  projects ||--o{ endpoints : routes
  projects ||--o{ config_revisions : versions
  projects ||--o{ mock_api_keys : scopes
  endpoints o|--o{ mock_api_keys : overrides
  environments ||--o{ request_logs : receives
  environments ||--o{ resources : fixtures
  resources ||--o{ resource_records : stores
  usage_counters {
    text bucket PK
    int minute PK
    int count
  }
```

projects.data là tài liệu JSONB có phiên bản, chứa thư mục, environment, mẫu request, cấu hình theo cặp route/environment, thứ tự rule, trọng số và body raw. Hai bảng environments và endpoints giữ khóa ngoại và ràng buộc duy nhất. Payload cấu hình được kiểm tra bằng Zod và kiểm tra tham chiếu, sau đó lưu cùng các bảng liên quan trong transaction có khóa và version. Tối đa 5 snapshot. Không giữ connection khi chờ delay.

### Cập nhật từng phần

Giao diện gửi `POST /api/admin` với `id`, `version` và `patch` cho project đã có. Mỗi lần lưu thành công trả `id` và `version` mới. Server kiểm tra version trong transaction và trả 409 nếu dữ liệu đã đổi.

- `updateConfig` cập nhật một cặp endpoint và môi trường. `patch` gồm `route` (ID), `index` (vị trí endpoint từ 0), `env` (ID), `fields` cho cấu hình chung và `cases` cho từng kịch bản. Mỗi phần tử của `cases` gồm `id` và `fields`. Khi thêm, xóa hoặc sắp xếp, dùng `order` chứa danh sách ID sau thay đổi. Đổi status chỉ cần gửi trường `status` của kịch bản đó.
- `updateProject` gộp các thay đổi nhiều phần trong cùng một lần lưu. `patch` gồm `fields` của project, `routes`, `envs` (các mục `id` và `fields`) và `configs` (các thay đổi như `updateConfig`). Dùng `routeOrder` hoặc `envOrder` để thay đổi danh sách ID. Các dữ liệu mẫu không đổi được giữ nguyên.
- `save` vẫn nhận project đầy đủ để tạo mới và tương thích với client cũ. `createProtected` tiếp tục cấp khóa khi tạo project cần API key.


Giới hạn ứng dụng gồm 60 project, 750 KB cấu hình mỗi project, 12 môi trường, 200 route, 50 kịch bản mỗi cấu hình, 500 dòng mỗi resource và môi trường, 16 KiB mỗi dòng. Kiểm tra ngân sách 16 MiB dữ liệu CRUD mỗi project khi ghi qua mock. Payload quản trị tối đa 1 MB, request mock 128 KiB. Bộ đếm PostgreSQL dùng chung giới hạn 360 lần gọi quản lý và 1200 lần gọi mock mỗi phút trên workspace. Quota của dịch vụ triển khai có thể thấp hơn.

**Nhập và xuất** hỗ trợ file MockForge schemaVersion 1. Lưu các thay đổi đang soạn trước khi mở bản sao. Import tạo bản sao có slug riêng, giữ kịch bản, thứ tự, body, headers, delay và fixture. Không chuyển khóa, log hay dữ liệu CRUD đang chạy. Nếu nhập project bắt buộc khóa, xác nhận cấp khóa mới trong cùng giao dịch khi lưu và sao chép từng khóa trước khi đóng hộp thoại. Chỉ dùng mẫu giả có thể công khai. Postman và Bruno giữ request mẫu, chỉ định dạng MockForge giữ đầy đủ logic server.

OpenAPI 3.x JSON/YAML và Swagger 2.0 được chuyển thành route, param, request mẫu và một kịch bản theo mỗi status cụ thể. Hỗ trợ ví dụ JSON đầu tiên, schema đơn giản và tham chiếu nội bộ giới hạn độ sâu. Không tải URL ngoài. Màn xem trước nêu phần bỏ qua và mẫu cần duyệt. Chỉ thêm endpoint mới. Endpoint trùng method và mẫu đường dẫn được bỏ qua, kể cả khi tên tham số khác nhau. Các endpoint cũ, kịch bản và dữ liệu mẫu vẫn được giữ nguyên khi file thiếu mục cũ. Nếu tất cả đều trùng, nút nhập bị vô hiệu hóa. Không tái tạo security, callbacks, headers phản hồi, mọi biến thể media type hoặc schema phức hợp.

## Kiểm thử

Dùng TEST_DATABASE_URL direct riêng trên localhost hoặc 127.0.0.1, tên kết thúc bằng _test, không có query string. Role test cần CREATEDB để tạo và dọn database ngẫu nhiên riêng cho từng suite. Test không lấy URL runtime làm dự phòng. Các suite HTTP và Playwright khởi chạy Next production với port loopback tạm, cần build trước.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm db:check
pnpm test:migrations
pnpm build
pnpm test:http
pnpm exec playwright install chromium
pnpm test:e2e
```

Ảnh kiểm thử nằm ở `test-results/*.png`. Xem [migration và phát hành](docs/production.md) để chạy trên Neon và Vercel.
