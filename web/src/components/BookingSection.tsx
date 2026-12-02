import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { AuthUser } from "../services/authApi";
import {
  bookingApi,
  BookingRecord,
  BookingStatus,
  PackageComponentType,
  PackageQuoteResult,
  ServicePackageItem,
} from "../services/bookingApi";
import {
  ConsumableMaterial,
  CreativeSpace,
  ReusableEquipment,
} from "../services/catalogApi";

interface BookingSectionProps {
  user: AuthUser | null;
  accessToken: string;
  spaces: CreativeSpace[];
  consumables: ConsumableMaterial[];
  reloadKey: number;
  onBookingChanged: () => void;
}

const STATUS_BADGES: Record<BookingStatus, { bg: string; text: string; label: string }> = {
  PENDING_PAYMENT: { bg: "#78350f", text: "#fde68a", label: "PENDING_PAYMENT" },
  CONFIRMED: { bg: "#1e3a8a", text: "#bfdbfe", label: "CONFIRMED" },
  CHECKED_IN: { bg: "#065f46", text: "#a7f3d0", label: "CHECKED_IN" },
  COMPLETED: { bg: "#374151", text: "#e5e7eb", label: "COMPLETED" },
  CANCELLED: { bg: "#7f1d1d", text: "#fecaca", label: "CANCELLED" },
};

function getDefaultTimeRange() {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const yyyy = tomorrow.getFullYear();
  const mm = String(tomorrow.getMonth() + 1).padStart(2, "0");
  const dd = String(tomorrow.getDate()).padStart(2, "0");
  return {
    start: `${yyyy}-${mm}-${dd}T09:00`,
    end: `${yyyy}-${mm}-${dd}T12:00`,
  };
}

export function BookingSection({
  user,
  accessToken,
  spaces,
  consumables,
  reloadKey,
  onBookingChanged,
}: BookingSectionProps) {
  const defaultRange = useMemo(() => getDefaultTimeRange(), []);

  const [packages, setPackages] = useState<ServicePackageItem[]>([]);
  const [equipmentList, setEquipmentList] = useState<ReusableEquipment[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [bookingScope, setBookingScope] = useState<"customer" | "provider">("customer");

  // Form đặt chỗ
  const [bookingMode, setBookingMode] = useState<"SINGLE" | "PACKAGE">("SINGLE");
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>("");
  const [selectedPackageId, setSelectedPackageId] = useState<string>("");
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string>("");
  const [selectedConsumableId, setSelectedConsumableId] = useState<string>("");
  const [consumableQty, setConsumableQty] = useState<string>("1");
  const [startLocal, setStartLocal] = useState<string>(defaultRange.start);
  const [endLocal, setEndLocal] = useState<string>(defaultRange.end);

  const [quoteResult, setQuoteResult] = useState<PackageQuoteResult | null>(null);
  const [bookingNotice, setBookingNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form tạo gói Combo (PROVIDER / ADMIN)
  const [showCreatePkg, setShowCreatePkg] = useState(false);
  const [pkgName, setPkgName] = useState("");
  const [pkgDesc, setPkgDesc] = useState("");
  const [pkgHours, setPkgHours] = useState("3");
  const [pkgDiscount, setPkgDiscount] = useState("0.15");
  const [pkgSpaceId, setPkgSpaceId] = useState("");
  const [pkgEqId, setPkgEqId] = useState("");
  const [pkgMatId, setPkgMatId] = useState("");
  const [pkgNotice, setPkgNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const canManagePackages = user?.role === "PROVIDER" || user?.role === "ADMIN";

  const loadCatalogExtras = useCallback(() => {
    bookingApi
      .listPackages()
      .then((res) => setPackages(res.data))
      .catch(() => setPackages([]));

    bookingApi
      .listAllEquipment()
      .then((res) => setEquipmentList(res.equipment || []))
      .catch(() => setEquipmentList([]));
  }, []);

  const loadBookings = useCallback(() => {
    if (!accessToken) {
      setBookings([]);
      return;
    }
    bookingApi
      .listBookings(accessToken, bookingScope)
      .then((res) => setBookings(res.data))
      .catch(() => setBookings([]));
  }, [accessToken, bookingScope]);

  useEffect(() => {
    loadCatalogExtras();
  }, [loadCatalogExtras, reloadKey]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings, reloadKey]);

  useEffect(() => {
    if (!selectedSpaceId && spaces.length > 0) {
      setSelectedSpaceId(spaces[0].id);
    }
    if (!pkgSpaceId && spaces.length > 0) {
      const ownSpace = spaces.find((s) => s.providerId === user?.id) || spaces[0];
      setPkgSpaceId(ownSpace.id);
    }
  }, [spaces, selectedSpaceId, pkgSpaceId, user]);

  useEffect(() => {
    if (!selectedPackageId && packages.length > 0) {
      setSelectedPackageId(packages[0].id);
    }
  }, [packages, selectedPackageId]);

  const spaceEquipmentOptions = useMemo(
    () =>
      equipmentList.filter(
        (e) => e.spaceId === selectedSpaceId && e.conditionStatus === "GOOD"
      ),
    [equipmentList, selectedSpaceId]
  );

  const estimatedHours = useMemo(() => {
    const s = new Date(startLocal);
    const e = new Date(endLocal);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 0;
    return Math.max(0, Number(((e.getTime() - s.getTime()) / (1000 * 60 * 60)).toFixed(2)));
  }, [startLocal, endLocal]);

  const estimatedSingleTotal = useMemo(() => {
    const space = spaces.find((s) => s.id === selectedSpaceId);
    if (!space || estimatedHours <= 0) return 0;
    let total = Math.round(Number(space.hourlyRate) * estimatedHours);
    if (selectedEquipmentId) {
      const eq = equipmentList.find((e) => e.id === selectedEquipmentId);
      if (eq) total += Math.round(Number(eq.hourlyRentalFee) * estimatedHours);
    }
    if (selectedConsumableId) {
      const mat = consumables.find((c) => c.id === selectedConsumableId);
      if (mat) total += Math.round(Number(mat.unitPrice) * Math.max(1, Number(consumableQty || 1)));
    }
    return total;
  }, [
    spaces,
    selectedSpaceId,
    estimatedHours,
    selectedEquipmentId,
    equipmentList,
    selectedConsumableId,
    consumables,
    consumableQty,
  ]);

  async function handleQuotePackage() {
    if (!selectedPackageId) return;
    setBookingNotice(null);
    setQuoteResult(null);
    try {
      const res = await bookingApi.quotePackage(
        selectedPackageId,
        new Date(startLocal).toISOString(),
        new Date(endLocal).toISOString()
      );
      setQuoteResult(res.data);
    } catch (err) {
      setBookingNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Không thể kiểm tra báo giá gói",
      });
    }
  }

  async function handleCreateBooking(e: FormEvent) {
    e.preventDefault();
    if (!accessToken) {
      setBookingNotice({ ok: false, text: "Vui lòng đăng nhập ở khung phía trên để đặt chỗ." });
      return;
    }
    setBookingNotice(null);
    setSubmitting(true);

    try {
      const startIso = new Date(startLocal).toISOString();
      const endIso = new Date(endLocal).toISOString();

      const payload =
        bookingMode === "PACKAGE"
          ? {
              packageId: selectedPackageId,
              startTime: startIso,
              endTime: endIso,
            }
          : {
              spaceId: selectedSpaceId,
              startTime: startIso,
              endTime: endIso,
              equipmentIds: selectedEquipmentId ? [selectedEquipmentId] : undefined,
              consumables: selectedConsumableId
                ? [
                    {
                      consumableId: selectedConsumableId,
                      quantity: Math.max(1, Number(consumableQty || 1)),
                    },
                  ]
                : undefined,
            };

      const res = await bookingApi.createBooking(accessToken, payload);
      setBookingNotice({
        ok: true,
        text: `Đặt chỗ thành công (ID: ${res.data.id.slice(0, 8)}...) — Tổng: ${res.data.totalAmount.toLocaleString("vi-VN")} đ | Trạng thái: ${res.data.status}`,
      });
      setQuoteResult(null);
      loadBookings();
      onBookingChanged();
    } catch (err) {
      setBookingNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Đặt chỗ thất bại",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelBooking(bookingId: string) {
    if (!accessToken) return;
    if (!window.confirm("Xác nhận hủy đơn đặt chỗ này và giải phóng phòng/thiết bị?")) return;
    try {
      const res = await bookingApi.cancelBooking(accessToken, bookingId);
      setBookingNotice({ ok: true, text: res.message });
      loadBookings();
      onBookingChanged();
    } catch (err) {
      setBookingNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Không thể hủy đơn",
      });
    }
  }

  async function handleTransitionStatus(bookingId: string, nextStatus: BookingStatus) {
    if (!accessToken) return;
    try {
      await bookingApi.transitionStatus(accessToken, bookingId, nextStatus);
      setBookingNotice({
        ok: true,
        text: `Đã chuyển trạng thái đơn sang ${nextStatus} (State Pattern)`,
      });
      loadBookings();
      onBookingChanged();
    } catch (err) {
      setBookingNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Chuyển trạng thái thất bại",
      });
    }
  }

  async function handleCreatePackage(e: FormEvent) {
    e.preventDefault();
    if (!accessToken || !pkgSpaceId) return;
    setPkgNotice(null);

    const items: Array<{
      componentType: PackageComponentType;
      componentId: string;
      quantity: number;
    }> = [{ componentType: "SPACE", componentId: pkgSpaceId, quantity: 1 }];

    if (pkgEqId) {
      items.push({ componentType: "EQUIPMENT", componentId: pkgEqId, quantity: 1 });
    }
    if (pkgMatId) {
      items.push({ componentType: "CONSUMABLE", componentId: pkgMatId, quantity: 1 });
    }

    try {
      const res = await bookingApi.createPackage(accessToken, {
        name: pkgName,
        description: pkgDesc || undefined,
        durationHours: Math.max(1, Number(pkgHours || 3)),
        discountRate: Number(pkgDiscount || 0.15),
        items,
      });
      setPkgNotice({
        ok: true,
        text: `Đã tạo gói "${res.data.name}" (Tiết kiệm ${res.data.savings.toLocaleString("vi-VN")} đ)!`,
      });
      setPkgName("");
      setPkgDesc("");
      loadCatalogExtras();
    } catch (err) {
      setPkgNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Tạo gói combo thất bại",
      });
    }
  }

  return (
    <div style={{ marginTop: 32 }}>
      {/* ==================== PHẦN 1: GÓI DỊCH VỤ COMPOSITE ==================== */}
      <section style={{ marginBottom: 32 }}>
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
          <div>
            <h2 style={{ fontSize: 20, margin: 0 }}>
              Gói Dịch Vụ Trọn Gói — Composite Pattern ({packages.length})
            </h2>
            <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 2 }}>
              Gộp Phòng tối + Thiết bị + Vật tư qua giao diện chung `IBookableComponent`
            </div>
          </div>

          {canManagePackages && (
            <button
              type="button"
              onClick={() => {
                setShowCreatePkg((prev) => !prev);
                setPkgNotice(null);
              }}
              style={{
                padding: "8px 14px",
                borderRadius: 8,
                border: "1px solid #10b981",
                background: showCreatePkg ? "#10b981" : "#0f172a",
                color: showCreatePkg ? "#0f172a" : "#6ee7b7",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              {showCreatePkg ? "Đóng form tạo gói" : "+ Tạo Gói Combo mới"}
            </button>
          )}
        </div>

        {canManagePackages && showCreatePkg && (
          <form
            onSubmit={handleCreatePackage}
            style={{
              background: "#1e293b",
              border: "1px solid #10b981",
              borderRadius: 12,
              padding: 16,
              marginBottom: 18,
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
              gap: 10,
            }}
          >
            <input
              required
              placeholder="Tên gói Combo (VD: Gói Tráng Rọi 3 Giờ)"
              value={pkgName}
              onChange={(e) => setPkgName(e.target.value)}
              style={inputStyle}
            />
            <input
              placeholder="Mô tả ngắn gọn"
              value={pkgDesc}
              onChange={(e) => setPkgDesc(e.target.value)}
              style={inputStyle}
            />
            <select
              required
              value={pkgSpaceId}
              onChange={(e) => setPkgSpaceId(e.target.value)}
              style={inputStyle}
            >
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  Phòng: {s.name}
                </option>
              ))}
            </select>
            <select
              value={pkgEqId}
              onChange={(e) => setPkgEqId(e.target.value)}
              style={inputStyle}
            >
              <option value="">-- Kèm Thiết bị (tùy chọn) --</option>
              {equipmentList
                .filter((e) => e.spaceId === pkgSpaceId && e.conditionStatus === "GOOD")
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({Number(e.hourlyRentalFee).toLocaleString("vi-VN")} đ/h)
                  </option>
                ))}
            </select>
            <select
              value={pkgMatId}
              onChange={(e) => setPkgMatId(e.target.value)}
              style={inputStyle}
            >
              <option value="">-- Kèm Vật tư (tùy chọn) --</option>
              {consumables
                .filter((m) => m.stockQuantity > 0)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({Number(m.unitPrice).toLocaleString("vi-VN")} đ)
                  </option>
                ))}
            </select>
            <input
              type="number"
              min={1}
              max={24}
              value={pkgHours}
              onChange={(e) => setPkgHours(e.target.value)}
              placeholder="Số giờ chuẩn (VD: 3)"
              style={inputStyle}
            />
            <select
              value={pkgDiscount}
              onChange={(e) => setPkgDiscount(e.target.value)}
              style={inputStyle}
            >
              <option value="0.10">Chiết khấu 10%</option>
              <option value="0.15">Chiết khấu 15%</option>
              <option value="0.20">Chiết khấu 20%</option>
              <option value="0.25">Chiết khấu 25%</option>
            </select>
            <button
              type="submit"
              style={{
                padding: "10px 16px",
                borderRadius: 8,
                border: "none",
                background: "#10b981",
                color: "#0f172a",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Lưu Gói Combo
            </button>
          </form>
        )}

        {pkgNotice && (
          <div
            style={{
              marginBottom: 14,
              padding: "9px 14px",
              borderRadius: 8,
              fontSize: 13,
              background: pkgNotice.ok ? "#064e3b" : "#450a0a",
              border: `1px solid ${pkgNotice.ok ? "#10b981" : "#ef4444"}`,
              color: pkgNotice.ok ? "#a7f3d0" : "#fecaca",
            }}
          >
            {pkgNotice.text}
          </div>
        )}

        {packages.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: 14 }}>
            Chưa có gói dịch vụ nào. Đăng nhập vai trò PROVIDER để tạo gói combo đầu tiên.
          </p>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))",
              gap: 16,
            }}
          >
            {packages.map((pkg) => (
              <div
                key={pkg.id}
                style={{
                  background: "#1e293b",
                  border: "1px solid #334155",
                  borderRadius: 12,
                  padding: 18,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span
                    style={{
                      background: "#064e3b",
                      color: "#6ee7b7",
                      padding: "3px 10px",
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    COMBO {pkg.durationHours} GIỜ
                  </span>
                  {pkg.savings > 0 && (
                    <span style={{ fontSize: 12, color: "#4ade80", fontWeight: 700 }}>
                      Tiết kiệm {pkg.savings.toLocaleString("vi-VN")} đ
                    </span>
                  )}
                </div>

                <h3 style={{ margin: "10px 0 6px", fontSize: 17 }}>{pkg.name}</h3>
                {pkg.description && (
                  <p style={{ margin: "0 0 10px", fontSize: 13, color: "#94a3b8" }}>
                    {pkg.description}
                  </p>
                )}

                <div style={{ marginBottom: 10 }}>
                  <span
                    style={{
                      textDecoration: "line-through",
                      color: "#64748b",
                      fontSize: 13,
                      marginRight: 8,
                    }}
                  >
                    {pkg.originalPrice.toLocaleString("vi-VN")} đ
                  </span>
                  <strong style={{ color: "#fbbf24", fontSize: 17 }}>
                    {pkg.bundlePrice.toLocaleString("vi-VN")} đ
                  </strong>
                </div>

                <ul style={{ paddingLeft: 18, margin: "0 0 14px", fontSize: 12, color: "#cbd5e1" }}>
                  {pkg.components.map((c, idx) => (
                    <li key={`${c.componentId}-${idx}`} style={{ marginBottom: 3 }}>
                      [{c.componentType}] {c.name} × {c.quantity}
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  onClick={() => {
                    setBookingMode("PACKAGE");
                    setSelectedPackageId(pkg.id);
                    setQuoteResult(null);
                    setBookingNotice(null);
                  }}
                  style={{
                    width: "100%",
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: "1px solid #f59e0b",
                    background: "#0f172a",
                    color: "#fbbf24",
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: "pointer",
                  }}
                >
                  Chọn đặt gói này
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ==================== PHẦN 2: ĐẶT CHỖ NGUYÊN TỬ (GiST) ==================== */}
      <section
        style={{
          background: "#1e293b",
          border: "1px solid #f59e0b",
          borderRadius: 12,
          padding: 20,
          marginBottom: 28,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 16,
          }}
        >
          <div>
            <strong style={{ fontSize: 17, color: "#fbbf24" }}>
              Đặt Lịch Phòng Tối, Studio & Gói Dịch Vụ (PostgreSQL GiST Lock)
            </strong>
            <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 2 }}>
              Khóa chống trùng lịch đồng thời nhiều tài nguyên trong 1 giao dịch nguyên tử
            </div>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => {
                setBookingMode("SINGLE");
                setQuoteResult(null);
              }}
              style={{
                padding: "7px 14px",
                borderRadius: 8,
                border: "1px solid #475569",
                background: bookingMode === "SINGLE" ? "#f59e0b" : "#0f172a",
                color: bookingMode === "SINGLE" ? "#0f172a" : "#f8fafc",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              Đặt lẻ Phòng + Thiết bị
            </button>
            <button
              type="button"
              onClick={() => {
                setBookingMode("PACKAGE");
                setQuoteResult(null);
              }}
              style={{
                padding: "7px 14px",
                borderRadius: 8,
                border: "1px solid #475569",
                background: bookingMode === "PACKAGE" ? "#f59e0b" : "#0f172a",
                color: bookingMode === "PACKAGE" ? "#0f172a" : "#f8fafc",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              Đặt theo Gói Combo
            </button>
          </div>
        </div>

        <form
          onSubmit={handleCreateBooking}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: 12,
          }}
        >
          {bookingMode === "SINGLE" ? (
            <>
              <div>
                <label style={labelStyle}>Chọn Không gian</label>
                <select
                  required
                  value={selectedSpaceId}
                  onChange={(e) => {
                    setSelectedSpaceId(e.target.value);
                    setSelectedEquipmentId("");
                  }}
                  style={inputStyle}
                >
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({Number(s.hourlyRate).toLocaleString("vi-VN")} đ/h)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={labelStyle}>Thiết bị đi kèm (tùy chọn)</label>
                <select
                  value={selectedEquipmentId}
                  onChange={(e) => setSelectedEquipmentId(e.target.value)}
                  style={inputStyle}
                >
                  <option value="">-- Không thuê thêm thiết bị --</option>
                  {spaceEquipmentOptions.map((eq) => (
                    <option key={eq.id} value={eq.id}>
                      {eq.name} (+{Number(eq.hourlyRentalFee).toLocaleString("vi-VN")} đ/h)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={labelStyle}>Vật tư tiêu hao (tùy chọn)</label>
                <select
                  value={selectedConsumableId}
                  onChange={(e) => setSelectedConsumableId(e.target.value)}
                  style={inputStyle}
                >
                  <option value="">-- Không mua thêm vật tư --</option>
                  {consumables
                    .filter((m) => m.stockQuantity > 0)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({Number(m.unitPrice).toLocaleString("vi-VN")} đ | còn{" "}
                        {m.stockQuantity})
                      </option>
                    ))}
                </select>
              </div>

              {selectedConsumableId && (
                <div>
                  <label style={labelStyle}>Số lượng vật tư</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={consumableQty}
                    onChange={(e) => setConsumableQty(e.target.value)}
                    style={inputStyle}
                  />
                </div>
              )}
            </>
          ) : (
            <div>
              <label style={labelStyle}>Chọn Gói Combo (Composite)</label>
              <select
                required
                value={selectedPackageId}
                onChange={(e) => {
                  setSelectedPackageId(e.target.value);
                  setQuoteResult(null);
                }}
                style={inputStyle}
              >
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.bundlePrice.toLocaleString("vi-VN")} đ ({p.durationHours}h)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label style={labelStyle}>Thời gian bắt đầu</label>
            <input
              type="datetime-local"
              required
              value={startLocal}
              onChange={(e) => {
                setStartLocal(e.target.value);
                setQuoteResult(null);
              }}
              style={inputStyle}
            />
          </div>

          <div>
            <label style={labelStyle}>Thời gian kết thúc</label>
            <input
              type="datetime-local"
              required
              value={endLocal}
              onChange={(e) => {
                setEndLocal(e.target.value);
                setQuoteResult(null);
              }}
              style={inputStyle}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: 8 }}>
            {bookingMode === "PACKAGE" && (
              <button
                type="button"
                onClick={handleQuotePackage}
                style={{
                  padding: "9px 14px",
                  borderRadius: 8,
                  border: "1px solid #38bdf8",
                  background: "#0f172a",
                  color: "#38bdf8",
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                Kiểm tra khả dụng & Báo giá gói
              </button>
            )}

            <button
              type="submit"
              disabled={submitting}
              style={{
                padding: "10px 16px",
                borderRadius: 8,
                border: "none",
                background: "#f59e0b",
                color: "#0f172a",
                fontWeight: 700,
                cursor: submitting ? "wait" : "pointer",
              }}
            >
              {submitting
                ? "Đang khóa lịch..."
                : bookingMode === "SINGLE"
                  ? `Xác nhận Đặt (${estimatedSingleTotal.toLocaleString("vi-VN")} đ)`
                  : "Xác nhận Đặt Gói Combo"}
            </button>
          </div>
        </form>

        {quoteResult && (
          <div
            style={{
              marginTop: 14,
              padding: "12px 14px",
              borderRadius: 8,
              background: quoteResult.availability.available ? "#064e3b" : "#450a0a",
              border: `1px solid ${quoteResult.availability.available ? "#10b981" : "#ef4444"}`,
              fontSize: 13,
            }}
          >
            <strong>
              {quoteResult.availability.available
                ? `Khả dụng 100% (${quoteResult.hours} giờ) — Giá gói: ${quoteResult.bundleTotal.toLocaleString("vi-VN")} đ (Tiết kiệm ${quoteResult.savings.toLocaleString("vi-VN")} đ)`
                : `Không khả dụng: ${quoteResult.availability.reason}`}
            </strong>
          </div>
        )}

        {bookingNotice && (
          <div
            style={{
              marginTop: 14,
              padding: "10px 14px",
              borderRadius: 8,
              fontSize: 13,
              background: bookingNotice.ok ? "#064e3b" : "#450a0a",
              border: `1px solid ${bookingNotice.ok ? "#10b981" : "#ef4444"}`,
              color: bookingNotice.ok ? "#a7f3d0" : "#fecaca",
            }}
          >
            {bookingNotice.text}
          </div>
        )}
      </section>

      {/* ==================== PHẦN 3: QUẢN LÝ ĐƠN ĐẶT CHỖ (STATE PATTERN) ==================== */}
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
            Quản lý Đơn đặt chỗ & Vòng đời State Pattern ({bookings.length})
          </h2>

          {canManagePackages && (
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                onClick={() => setBookingScope("customer")}
                style={{
                  padding: "6px 12px",
                  borderRadius: 8,
                  border: "1px solid #475569",
                  background: bookingScope === "customer" ? "#38bdf8" : "#0f172a",
                  color: bookingScope === "customer" ? "#0f172a" : "#f8fafc",
                  fontWeight: 600,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Đơn tôi đã đặt
              </button>
              <button
                type="button"
                onClick={() => setBookingScope("provider")}
                style={{
                  padding: "6px 12px",
                  borderRadius: 8,
                  border: "1px solid #475569",
                  background: bookingScope === "provider" ? "#38bdf8" : "#0f172a",
                  color: bookingScope === "provider" ? "#0f172a" : "#f8fafc",
                  fontWeight: 600,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Đơn khách đặt tại Lab của tôi
              </button>
            </div>
          )}
        </div>

        {!user ? (
          <p style={{ color: "#94a3b8", fontSize: 14 }}>
            Vui lòng đăng nhập để xem và quản lý danh sách đơn đặt chỗ của bạn.
          </p>
        ) : bookings.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: 14 }}>
            Chưa có đơn đặt chỗ nào trong mục này.
          </p>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {bookings.map((b) => {
              const badge = STATUS_BADGES[b.status];
              const canCancel = b.allowedNextStatuses.includes("CANCELLED");
              const providerNextStatuses = canManagePackages
                ? b.allowedNextStatuses.filter((st) => st !== "CANCELLED")
                : [];

              return (
                <div
                  key={b.id}
                  style={{
                    background: "#1e293b",
                    border: "1px solid #334155",
                    borderRadius: 12,
                    padding: 16,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 12,
                  }}
                >
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <strong>{b.spaceName || "Không gian sáng tạo"}</strong>
                      <span
                        style={{
                          background: badge.bg,
                          color: badge.text,
                          padding: "2px 10px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        {badge.label}
                      </span>
                      {b.packageId && (
                        <span
                          style={{
                            background: "#312e81",
                            color: "#c7d2fe",
                            padding: "2px 8px",
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 600,
                          }}
                        >
                          Gói Combo
                        </span>
                      )}
                    </div>

                    <div style={{ fontSize: 13, color: "#cbd5e1", marginTop: 6 }}>
                      🕒 {new Date(b.startTime).toLocaleString("vi-VN")} →{" "}
                      {new Date(b.endTime).toLocaleString("vi-VN")} • Tổng:{" "}
                      <strong style={{ color: "#fbbf24" }}>
                        {b.totalAmount.toLocaleString("vi-VN")} đ
                      </strong>
                    </div>

                    {(b.equipmentItems.length > 0 || b.consumableItems.length > 0) && (
                      <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4 }}>
                        {b.equipmentItems.length > 0 && (
                          <span>
                            Thiết bị:{" "}
                            {b.equipmentItems
                              .map(
                                (e) =>
                                  `${e.equipmentName || e.equipmentId.slice(0, 6)} (${
                                    e.isActive ? "Đang khóa GiST" : "Đã nhả"
                                  })`
                              )
                              .join(", ")}{" "}
                          </span>
                        )}
                        {b.consumableItems.length > 0 && (
                          <span>
                            • Vật tư:{" "}
                            {b.consumableItems
                              .map(
                                (c) =>
                                  `${c.consumableName || c.consumableId.slice(0, 6)} ×${c.quantity}${
                                    c.isRestored ? " (Đã hoàn kho)" : ""
                                  }`
                              )
                              .join(", ")}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {providerNextStatuses.map((nextSt) => (
                      <button
                        key={nextSt}
                        type="button"
                        onClick={() => handleTransitionStatus(b.id, nextSt)}
                        style={{
                          padding: "7px 12px",
                          borderRadius: 8,
                          border: "1px solid #38bdf8",
                          background: "#0f172a",
                          color: "#38bdf8",
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        Chuyển → {nextSt}
                      </button>
                    ))}

                    {canCancel && (
                      <button
                        type="button"
                        onClick={() => handleCancelBooking(b.id)}
                        style={{
                          padding: "7px 12px",
                          borderRadius: 8,
                          border: "1px solid #ef4444",
                          background: "transparent",
                          color: "#fca5a5",
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        Hủy đơn (Nhả khóa)
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

const labelStyle = {
  display: "block",
  fontSize: 12,
  color: "#94a3b8",
  marginBottom: 4,
};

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