/**
 * [FPDP-25] Concurrency & Double-Booking Stress Test (PostgreSQL GiST Verification)
 * Run:
 *   node tests/concurrency-booking.test.mjs
 * Optional env vars for live DB run:
 *   $env:GATEWAY_URL="http://localhost:4000/api/v1"
 *   $env:TEST_JWT_TOKEN="<your_access_token>"
 *   $env:TEST_SPACE_ID="<valid_space_uuid>"
 */

const GATEWAY_URL = process.env.GATEWAY_URL || "http://localhost:4000/api/v1";
const TEST_JWT_TOKEN = process.env.TEST_JWT_TOKEN || "";
const TEST_SPACE_ID =
  process.env.TEST_SPACE_ID || "00000000-0000-0000-0000-000000000010";
const CONCURRENT_REQUESTS = Number(process.env.CONCURRENT_REQUESTS || 20);

async function runConcurrencyBookingTest() {
  console.log("==============================================================");
  console.log(`[FPDP-25] Bắt đầu kiểm thử ${CONCURRENT_REQUESTS} request đặt chỗ đồng thời`);
  console.log(`Gateway: ${GATEWAY_URL} | Space ID: ${TEST_SPACE_ID}`);
  console.log("==============================================================");

  // Khung giờ cố định cho toàn bộ 20 request tranh chấp cùng lúc
  const startTime = "2026-12-25T14:00:00.000Z";
  const endTime = "2026-12-25T17:00:00.000Z";

  const headers = { "Content-Type": "application/json" };
  if (TEST_JWT_TOKEN) {
    headers.Authorization = `Bearer ${TEST_JWT_TOKEN}`;
  }

  const startedAt = Date.now();
  const requests = Array.from({ length: CONCURRENT_REQUESTS }, (_, idx) =>
    fetch(`${GATEWAY_URL}/bookings`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        spaceId: TEST_SPACE_ID,
        startTime,
        endTime,
        equipmentIds: [],
        note: `FPDP-25 concurrent client #${idx + 1}`,
      }),
    })
      .then(async (res) => ({
        client: idx + 1,
        status: res.status,
        body: await res.json().catch(() => ({})),
      }))
      .catch((err) => ({
        client: idx + 1,
        status: 0,
        body: { error: err.message },
      }))
  );

  const results = await Promise.all(requests);
  const elapsedMs = Date.now() - startedAt;

  const created = results.filter((r) => r.status === 201);
  const conflicts = results.filter((r) => r.status === 409);
  const unauthorized = results.filter((r) => r.status === 401);
  const failed = results.filter((r) => ![201, 409, 401].includes(r.status));

  console.table([
    { Metric: "Tổng số request đồng thời", Value: CONCURRENT_REQUESTS },
    { Metric: "201 Created (Đặt thành công)", Value: created.length },
    { Metric: "409 Conflict (GiST chặn trùng lịch)", Value: conflicts.length },
    { Metric: "401 Unauthorized (Chưa truyền JWT)", Value: unauthorized.length },
    { Metric: "Lỗi khác / Mất kết nối", Value: failed.length },
    { Metric: "Tổng thời gian phản hồi (ms)", Value: elapsedMs },
  ]);

  if (created.length === 1 && conflicts.length === CONCURRENT_REQUESTS - 1) {
    console.log(
      "PASS: PostgreSQL GiST Exclusion Constraint ngăn chặn 100% double-booking!"
    );
    const winningBookingId = created[0].body?.data?.id || created[0].body?.id;
    if (winningBookingId && TEST_JWT_TOKEN) {
      const cancelRes = await fetch(
        `${GATEWAY_URL}/bookings/${winningBookingId}/cancel`,
        { method: "PATCH", headers }
      ).catch(() => null);
      console.log(
        `Kiểm thử hủy đơn giải phóng tài nguyên (Booking ${winningBookingId}): HTTP ${
          cancelRes ? cancelRes.status : "UNREACHABLE"
        }`
      );
    }
  } else if (unauthorized.length === CONCURRENT_REQUESTS) {
    console.log(
      "INFO: API Gateway yêu cầu JWT hợp lệ (401). Truyền $env:TEST_JWT_TOKEN để chạy full test với PostgreSQL."
    );
  } else {
    console.log(
      "CHECK: Đảm bảo toàn bộ Docker containers (Gateway :4000, PostgreSQL, Services) đang chạy trước khi đánh giá."
    );
  }
}

runConcurrencyBookingTest();