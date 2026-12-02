import { FormEvent, useCallback, useEffect, useState } from "react";
import { AuthUser } from "../services/authApi";
import { bookingApi, BookingRecord } from "../services/bookingApi";
import {
  CreateVNPayResponse,
  paymentSessionApi,
  ServiceSessionItem,
} from "../services/paymentSessionApi";

interface PaymentSessionPanelProps {
  user: AuthUser | null;
  accessToken: string;
  reloadKey: number;
  onSessionChanged: () => void;
}

export function PaymentSessionPanel({
  user,
  accessToken,
  reloadKey,
  onSessionChanged,
}: PaymentSessionPanelProps) {
  const [pendingBookings, setPendingBookings] = useState<BookingRecord[]>([]);
  const [selectedBookingId, setSelectedBookingId] = useState<string>("");
  const [createdPayment, setCreatedPayment] = useState<CreateVNPayResponse | null>(null);
  const [loadingPay, setLoadingPay] = useState(false);
  const [payNotice, setPayNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [sessionScope, setSessionScope] = useState<"customer" | "provider">("customer");
  const [sessions, setSessions] = useState<ServiceSessionItem[]>([]);
  const [qrInput, setQrInput] = useState("");
  const [staffNotes, setStaffNotes] = useState("");
  const [loadingSession, setLoadingSession] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const isStaff = user?.role === "PROVIDER" || user?.role === "ADMIN";

  const loadData = useCallback(() => {
    if (!accessToken) {
      setPendingBookings([]);
      setSessions([]);
      return;
    }

    bookingApi
      .listBookings(accessToken, "customer")
      .then((res) => {
        const unpaid = res.data.filter((b) => b.status === "PENDING_PAYMENT");
        setPendingBookings(unpaid);
        setSelectedBookingId((prev) =>
          unpaid.some((u) => u.id === prev) ? prev : unpaid[0]?.id || ""
        );
      })
      .catch(() => setPendingBookings([]));

    paymentSessionApi
      .listSessions(accessToken, sessionScope)
      .then((res) => setSessions(res.data))
      .catch(() => setSessions([]));
  }, [accessToken, sessionScope]);

  useEffect(() => {
    loadData();
  }, [loadData, reloadKey]);

  async function handleCreateVNPay(e: FormEvent) {
    e.preventDefault();
    if (!accessToken || !selectedBookingId) return;
    setPayNotice(null);
    setLoadingPay(true);

    try {
      const res = await paymentSessionApi.createVNPayUrl(accessToken, selectedBookingId);
      setCreatedPayment(res.data);
      setPayNotice({
        ok: true,
        text: `Đã tạo giao dịch VNPay (${res.data.payment.transactionRef}) — Số tiền: ${res.data.payment.amount.toLocaleString("vi-VN")} đ.`,
      });
    } catch (err) {
      setPayNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Không thể tạo URL VNPay",
      });
    } finally {
      setLoadingPay(false);
    }
  }

  async function handleSimulateVNPay(responseCode: "00" | "24") {
    if (!accessToken || !createdPayment) return;
    setPayNotice(null);
    setLoadingPay(true);

    try {
      const res = await paymentSessionApi.simulateVNPayCallback(
        accessToken,
        createdPayment.payment.transactionRef,
        responseCode
      );

      if (res.data.payment.status === "SUCCEEDED") {
        const eventsText =
          res.data.eventsPublished.length > 0
            ? ` | Redis Events: ${res.data.eventsPublished.join(", ")}`
            : "";
        setPayNotice({
          ok: true,
          text: `${res.message} — Mã QR: ${res.data.qrToken || "Đã cấp"}${eventsText}`,
        });
        setCreatedPayment(null);
      } else {
        setPayNotice({
          ok: false,
          text: "Giao dịch VNPay đã bị hủy (mã 24). Đơn vẫn giữ ở trạng thái PENDING_PAYMENT.",
        });
      }

      loadData();
      onSessionChanged();
    } catch (err) {
      setPayNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Xử lý callback VNPay thất bại",
      });
    } finally {
      setLoadingPay(false);
    }
  }

  async function handleCheckIn() {
    if (!accessToken || !qrInput.trim()) return;
    setSessionNotice(null);
    setLoadingSession(true);

    try {
      const res = await paymentSessionApi.checkIn(accessToken, qrInput.trim());
      setSessionNotice({
        ok: true,
        text: `${res.message} (Trạng thái: ${res.data.session.bookingStatus})`,
      });
      loadData();
      onSessionChanged();
    } catch (err) {
      setSessionNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Check-in thất bại",
      });
    } finally {
      setLoadingSession(false);
    }
  }

  async function handleCheckOut() {
    if (!accessToken || !qrInput.trim()) return;
    setSessionNotice(null);
    setLoadingSession(true);

    try {
      const res = await paymentSessionApi.checkOut(accessToken, qrInput.trim(), staffNotes);
      const eventsText =
        res.data.eventsPublished.length > 0
          ? ` | Redis Events: ${res.data.eventsPublished.join(", ")}`
          : "";
      setSessionNotice({
        ok: true,
        text: `${res.message}${eventsText}`,
      });
      setStaffNotes("");
      loadData();
      onSessionChanged();
    } catch (err) {
      setSessionNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Check-out thất bại",
      });
    } finally {
      setLoadingSession(false);
    }
  }

  function handleCopyQr(token: string) {
    navigator.clipboard?.writeText(token).catch(() => {});
    setQrInput(token);
    setSessionNotice({ ok: true, text: `Đã sao chép & điền mã QR: ${token}` });
  }

  if (!user) {
    return null;
  }

  return (
    <div style={{ marginTop: 32 }}>
      {/* ==================== PHẦN 1: THANH TOÁN VNPAY SANDBOX ==================== */}
      <section
        style={{
          background: "#1e293b",
          border: "1px solid #38bdf8",
          borderRadius: 12,
          padding: 20,
          marginBottom: 24,
        }}
      >
        <div style={{ marginBottom: 14 }}>
          <strong style={{ fontSize: 17, color: "#38bdf8" }}>
            Thanh toán VNPay Sandbox — Strategy Pattern (FPDP-17 / FPDP-19)
          </strong>
          <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 2 }}>
            Ký HMAC-SHA512 → Đổi đơn sang `CONFIRMED` → Tự động cấp mã QR & phát sự kiện lên Redis
          </div>
        </div>

        {pendingBookings.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: 13, margin: 0 }}>
            Bạn không có đơn đặt chỗ nào đang chờ thanh toán (`PENDING_PAYMENT`). Hãy đặt một phòng ở khung phía trên để thử luồng VNPay.
          </p>
        ) : (
          <form
            onSubmit={handleCreateVNPay}
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(260px, 1fr) auto",
              gap: 12,
              alignItems: "center",
            }}
          >
            <select
              value={selectedBookingId}
              onChange={(e) => {
                setSelectedBookingId(e.target.value);
                setCreatedPayment(null);
              }}
              style={inputStyle}
            >
              {pendingBookings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.spaceName || "Phòng tối"} • {new Date(b.startTime).toLocaleString("vi-VN")} —{" "}
                  {b.totalAmount.toLocaleString("vi-VN")} đ
                </option>
              ))}
            </select>

            <button
              type="submit"
              disabled={loadingPay}
              style={{
                padding: "10px 18px",
                borderRadius: 8,
                border: "none",
                background: "#38bdf8",
                color: "#0f172a",
                fontWeight: 700,
                cursor: loadingPay ? "wait" : "pointer",
              }}
            >
              {loadingPay ? "Đang tạo..." : "Tạo liên kết VNPay Sandbox"}
            </button>
          </form>
        )}

        {createdPayment && (
          <div
            style={{
              marginTop: 14,
              padding: 14,
              borderRadius: 10,
              background: "#0f172a",
              border: "1px solid #334155",
            }}
          >
            <div style={{ fontSize: 13, color: "#e2e8f0", marginBottom: 10 }}>
              Mã giao dịch: <strong style={{ color: "#fbbf24" }}>{createdPayment.payment.transactionRef}</strong>{" "}
              • Số tiền:{" "}
              <strong>{createdPayment.payment.amount.toLocaleString("vi-VN")} đ</strong> • Cổng:{" "}
              <strong>{createdPayment.strategy}</strong>
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <a
                href={createdPayment.paymentUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  padding: "8px 14px",
                  borderRadius: 8,
                  border: "1px solid #38bdf8",
                  color: "#38bdf8",
                  textDecoration: "none",
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                Mở trang cổng VNPay Sandbox ↗
              </a>

              <button
                type="button"
                disabled={loadingPay}
                onClick={() => handleSimulateVNPay("00")}
                style={{
                  padding: "8px 14px",
                  borderRadius: 8,
                  border: "none",
                  background: "#10b981",
                  color: "#0f172a",
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: loadingPay ? "wait" : "pointer",
                }}
              >
                Xác nhận VNPay Thành công (Ký HMAC-SHA512)
              </button>

              <button
                type="button"
                disabled={loadingPay}
                onClick={() => handleSimulateVNPay("24")}
                style={{
                  padding: "8px 14px",
                  borderRadius: 8,
                  border: "1px solid #ef4444",
                  background: "transparent",
                  color: "#fca5a5",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: loadingPay ? "wait" : "pointer",
                }}
              >
                Giả lập Khách hủy thanh toán (Mã 24)
              </button>
            </div>
          </div>
        )}

        {payNotice && (
          <div
            style={{
              marginTop: 12,
              padding: "10px 14px",
              borderRadius: 8,
              fontSize: 13,
              background: payNotice.ok ? "#064e3b" : "#450a0a",
              border: `1px solid ${payNotice.ok ? "#10b981" : "#ef4444"}`,
              color: payNotice.ok ? "#a7f3d0" : "#fecaca",
            }}
          >
            {payNotice.text}
          </div>
        )}
      </section>

      {/* ==================== PHẦN 2: QUẦY CHECK-IN / CHECK-OUT QR (PROVIDER / ADMIN) ==================== */}
      {isStaff && (
        <section
          style={{
            background: "#1e293b",
            border: "1px solid #10b981",
            borderRadius: 12,
            padding: 20,
            marginBottom: 24,
          }}
        >
          <div style={{ marginBottom: 14 }}>
            <strong style={{ fontSize: 17, color: "#6ee7b7" }}>
              Quầy Quét Mã QR Check-in / Check-out Lab (PROVIDER / ADMIN)
            </strong>
            <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 2 }}>
              Quét hoặc dán `qrToken` của khách để chuyển trạng thái `CONFIRMED` → `CHECKED_IN` → `COMPLETED`
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: 12,
              marginBottom: 12,
            }}
          >
            <input
              placeholder="Nhập hoặc dán mã QR (VD: FPDP-QR-XXXX-YYYY)"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              style={inputStyle}
            />
            <input
              placeholder="Ghi chú bàn giao thiết bị/phòng tối khi Check-out (staffNotes)"
              value={staffNotes}
              onChange={(e) => setStaffNotes(e.target.value)}
              style={inputStyle}
            />
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={loadingSession || !qrInput.trim()}
              onClick={handleCheckIn}
              style={{
                padding: "9px 16px",
                borderRadius: 8,
                border: "none",
                background: "#38bdf8",
                color: "#0f172a",
                fontWeight: 700,
                fontSize: 13,
                cursor: loadingSession ? "wait" : "pointer",
              }}
            >
              Quét QR Check-in (→ CHECKED_IN)
            </button>

            <button
              type="button"
              disabled={loadingSession || !qrInput.trim()}
              onClick={handleCheckOut}
              style={{
                padding: "9px 16px",
                borderRadius: 8,
                border: "none",
                background: "#10b981",
                color: "#0f172a",
                fontWeight: 700,
                fontSize: 13,
                cursor: loadingSession ? "wait" : "pointer",
              }}
            >
              Quét QR Check-out & Bàn giao (→ COMPLETED)
            </button>
          </div>
        </section>
      )}

      {sessionNotice && (
        <div
          style={{
            marginBottom: 16,
            padding: "10px 14px",
            borderRadius: 8,
            fontSize: 13,
            background: sessionNotice.ok ? "#064e3b" : "#450a0a",
            border: `1px solid ${sessionNotice.ok ? "#10b981" : "#ef4444"}`,
            color: sessionNotice.ok ? "#a7f3d0" : "#fecaca",
          }}
        >
          {sessionNotice.text}
        </div>
      )}

      {/* ==================== PHẦN 3: DANH SÁCH VÉ QR PHIÊN SỬ DỤNG ==================== */}
      <section>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 14,
          }}
        >
          <h2 style={{ fontSize: 20, margin: 0 }}>
            Thẻ QR Phiên Sử Dụng — ServiceSession ({sessions.length})
          </h2>

          {isStaff && (
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                onClick={() => setSessionScope("customer")}
                style={{
                  padding: "6px 12px",
                  borderRadius: 8,
                  border: "1px solid #475569",
                  background: sessionScope === "customer" ? "#10b981" : "#0f172a",
                  color: sessionScope === "customer" ? "#0f172a" : "#f8fafc",
                  fontWeight: 600,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Vé QR của tôi
              </button>
              <button
                type="button"
                onClick={() => setSessionScope("provider")}
                style={{
                  padding: "6px 12px",
                  borderRadius: 8,
                  border: "1px solid #475569",
                  background: sessionScope === "provider" ? "#10b981" : "#0f172a",
                  color: sessionScope === "provider" ? "#0f172a" : "#f8fafc",
                  fontWeight: 600,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Phiên QR tại Lab của tôi
              </button>
            </div>
          )}
        </div>

        {sessions.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: 14 }}>
            Chưa có thẻ QR phiên sử dụng nào. Mã QR sẽ tự động sinh ra ngay sau khi thanh toán VNPay thành công.
          </p>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(330px, 1fr))",
              gap: 16,
            }}
          >
            {sessions.map((s) => (
              <div
                key={s.id}
                style={{
                  background: "#1e293b",
                  border: "1px solid #334155",
                  borderRadius: 12,
                  padding: 16,
                  display: "flex",
                  gap: 14,
                  alignItems: "center",
                }}
              >
                <div
                  style={{
                    background: "#ffffff",
                    padding: 6,
                    borderRadius: 8,
                    flexShrink: 0,
                  }}
                >
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=110x110&data=${encodeURIComponent(s.qrToken)}`}
                    alt={s.qrToken}
                    width={110}
                    height={110}
                    style={{ display: "block" }}
                  />
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 15 }}>{s.spaceName || "Phiên sử dụng Lab"}</strong>
                    <span
                      style={{
                        background:
                          s.bookingStatus === "COMPLETED"
                            ? "#374151"
                            : s.bookingStatus === "CHECKED_IN"
                              ? "#065f46"
                              : "#1e3a8a",
                        color: "#e2e8f0",
                        padding: "2px 8px",
                        borderRadius: 999,
                        fontSize: 11,
                        fontWeight: 700,
                      }}
                    >
                      {s.bookingStatus}
                    </span>
                  </div>

                  <div
                    style={{
                      fontFamily: "monospace",
                      fontSize: 12,
                      color: "#fbbf24",
                      marginTop: 6,
                      wordBreak: "break-all",
                    }}
                  >
                    {s.qrToken}
                  </div>

                  {s.startTime && s.endTime && (
                    <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4 }}>
                      🕒 {new Date(s.startTime).toLocaleString("vi-VN")} →{" "}
                      {new Date(s.endTime).toLocaleString("vi-VN")}
                    </div>
                  )}

                  {s.checkedInAt && (
                    <div style={{ fontSize: 12, color: "#6ee7b7", marginTop: 4 }}>
                      ✓ Check-in: {new Date(s.checkedInAt).toLocaleString("vi-VN")}
                    </div>
                  )}
                  {s.checkedOutAt && (
                    <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 2 }}>
                      ✓ Check-out: {new Date(s.checkedOutAt).toLocaleString("vi-VN")}
                    </div>
                  )}
                  {s.staffNotes && (
                    <div style={{ fontSize: 12, color: "#fde68a", marginTop: 4 }}>
                      Ghi chú Lab: {s.staffNotes}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopyQr(s.qrToken)}
                    style={{
                      marginTop: 10,
                      padding: "6px 10px",
                      borderRadius: 6,
                      border: "1px solid #475569",
                      background: "#0f172a",
                      color: "#38bdf8",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {isStaff ? "Đưa mã này lên quầy Quét" : "Sao chép mã QR"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

const inputStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  padding: "9px 12px",
  borderRadius: 8,
  border: "1px solid #475569",
  background: "#0f172a",
  color: "#f8fafc",
  fontSize: 13,
};