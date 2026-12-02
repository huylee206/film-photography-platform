import { useCallback, useEffect, useState } from "react";
import { AuthUser } from "./services/authApi";
import { AuthPanel } from "./components/AuthPanel";
import { CatalogManager } from "./components/CatalogManager";
import {
  catalogApi,
  ConsumableMaterial,
  CreativeSpace,
  CreativeSpaceDetail,
} from "./services/catalogApi";
import { BookingSection } from "./components/BookingSection";
import { PaymentSessionPanel } from "./components/PaymentSessionPanel";
import AiAssistantPanel from "./components/AiAssistantPanel";
import CommunityHub from "./components/CommunityHub";
import WorkshopList from "./components/WorkshopList";
import ProviderDashboard from "./components/ProviderDashboard";

const MICROSERVICES = [
  { name: "API Gateway (Nginx)", port: ":4000", status: "Active" },
  { name: "Identity Service", port: ":4001", status: "Active" },
  { name: "Catalog & Booking", port: ":4002", status: "Active" },
  { name: "Community Service", port: ":4003", status: "Active" },
  { name: "AI Service (FastAPI)", port: ":8000", status: "Active" },
];

type MainTab = "CATALOG" | "AI_ASSISTANT" | "COMMUNITY" | "WORKSHOPS" | "DASHBOARD";

export default function App() {
  const [activeTab, setActiveTab] = useState<MainTab>("CATALOG");
  const [auth, setAuth] = useState<{ user: AuthUser | null; accessToken: string }>({
    user: null,
    accessToken: "",
  });
  const [spaces, setSpaces] = useState<CreativeSpace[]>([]);
  const [consumables, setConsumables] = useState<ConsumableMaterial[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<CreativeSpaceDetail | null>(null);
  const [loadingSpaces, setLoadingSpaces] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  // Bộ lọc tìm kiếm đa tiêu chí
  const [filterType, setFilterType] = useState<string>("ALL");
  const [searchText, setSearchText] = useState<string>("");
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [minCapacity, setMinCapacity] = useState<string>("");

  const triggerReload = useCallback(() => {
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    setLoadingSpaces(true);
    catalogApi
      .listSpaces({
        type: filterType === "ALL" ? undefined : filterType,
        q: searchText.trim() || undefined,
        maxPrice: maxPrice.trim() || undefined,
        minCapacity: minCapacity.trim() || undefined,
      })
      .then((res) => setSpaces(res.data))
      .catch(() => setSpaces([]))
      .finally(() => setLoadingSpaces(false));

    catalogApi
      .listConsumables()
      .then((res) => setConsumables(res.data))
      .catch(() => setConsumables([]));
  }, [filterType, searchText, maxPrice, minCapacity, reloadKey]);

  async function handleInspectSpace(spaceId: string) {
    if (selectedDetail?.id === spaceId) {
      setSelectedDetail(null);
      return;
    }
    try {
      const res = await catalogApi.getSpaceDetail(spaceId);
      setSelectedDetail(res.data);
    } catch {
      setSelectedDetail(null);
    }
  }

  async function handleDeleteSpace(spaceId: string) {
    if (!auth.accessToken) return;
    try {
      await catalogApi.deleteSpace(auth.accessToken, spaceId);
      if (selectedDetail?.id === spaceId) setSelectedDetail(null);
      triggerReload();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Không thể ngừng hoạt động không gian");
    }
  }

  const canManageCatalog =
    auth.user?.role === "PROVIDER" || auth.user?.role === "ADMIN";

  return (
    <div style={{ maxWidth: 1120, margin: "0 auto", padding: "32px 20px" }}>
      <header style={{ marginBottom: 24 }}>
        <h1 style={{ margin: "0 0 8px", fontSize: 30 }}>
          Film Photography Creative Space & Analog Lab Platform
        </h1>
        <p style={{ margin: 0, color: "#94a3b8" }}>
          Nền tảng quản lý không gian sáng tạo, phòng tối tráng rọi phim analog, trợ lý AI, cộng đồng & workshop
        </p>
      </header>

      <AuthPanel onAuthChange={setAuth} />

      <nav style={{ display: "flex", gap: 10, marginBottom: 24, flexWrap: "wrap" }}>
        {[
          { id: "CATALOG", label: "Không gian, Vật tư & Đặt lịch" },
          { id: "AI_ASSISTANT", label: "AI Search & Công thức Phim" },
          { id: "COMMUNITY", label: "Cộng đồng & Đánh giá" },
          { id: "WORKSHOPS", label: "Workshop Chuyên gia" },
          { id: "DASHBOARD", label: "Dashboard Doanh thu" },
        ].map((nav) => (
          <button
            key={nav.id}
            onClick={() => setActiveTab(nav.id as MainTab)}
            style={{
              padding: "9px 16px",
              borderRadius: 8,
              border: "1px solid #334155",
              background: activeTab === nav.id ? "#38bdf8" : "#1e293b",
              color: activeTab === nav.id ? "#0f172a" : "#f8fafc",
              fontWeight: 700,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {nav.label}
          </button>
        ))}
      </nav>

      {activeTab === "CATALOG" && (
        <>
          {canManageCatalog && (
            <CatalogManager
              accessToken={auth.accessToken}
              spaces={spaces}
              onCatalogUpdated={triggerReload}
            />
          )}

          <section
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
              gap: 12,
              marginBottom: 28,
            }}
          >
            {MICROSERVICES.map((svc) => (
              <div
                key={svc.name}
                style={{
                  background: "#1e293b",
                  border: "1px solid #334155",
                  borderRadius: 10,
                  padding: "12px 14px",
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: "#e2e8f0" }}>{svc.name}</div>
                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 12 }}>
                  <span style={{ color: "#38bdf8" }}>{svc.port}</span>
                  <span style={{ color: "#4ade80" }}>● {svc.status}</span>
                </div>
              </div>
            ))}
          </section>

          <section
            style={{
              background: "#1e293b",
              border: "1px solid #334155",
              borderRadius: 12,
              padding: 16,
              marginBottom: 20,
            }}
          >
            <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
              {["ALL", "DARKROOM", "ANALOG_STUDIO", "HYBRID_LAB"].map((tab) => (
                <button
                  key={tab}
                  onClick={() => setFilterType(tab)}
                  style={{
                    padding: "7px 14px",
                    borderRadius: 8,
                    border: "1px solid #334155",
                    background: filterType === tab ? "#f59e0b" : "#0f172a",
                    color: filterType === tab ? "#0f172a" : "#f8fafc",
                    fontWeight: 600,
                    fontSize: 13,
                    cursor: "pointer",
                  }}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                gap: 10,
              }}
            >
              <input
                placeholder="Tìm tên phòng, địa chỉ, safelight..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                style={filterInputStyle}
              />
              <input
                type="number"
                min={0}
                placeholder="Giá tối đa / giờ (VD: 250000)"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                style={filterInputStyle}
              />
              <input
                type="number"
                min={1}
                placeholder="Sức chứa tối thiểu (người)"
                value={minCapacity}
                onChange={(e) => setMinCapacity(e.target.value)}
                style={filterInputStyle}
              />
            </div>
          </section>

          <h2 style={{ fontSize: 20, marginBottom: 14 }}>
            Không gian Sáng tạo ({spaces.length})
          </h2>

          {loadingSpaces ? (
            <p style={{ color: "#94a3b8" }}>Đang tải danh sách không gian từ PostgreSQL...</p>
          ) : spaces.length === 0 ? (
            <p style={{ color: "#94a3b8" }}>Không tìm thấy phòng tối hoặc studio nào khớp bộ lọc.</p>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
                gap: 20,
                marginBottom: 32,
              }}
            >
              {spaces.map((space) => {
                const isExpanded = selectedDetail?.id === space.id;
                const isOwnerOrAdmin =
                  auth.user?.role === "ADMIN" || auth.user?.id === space.providerId;

                return (
                  <div
                    key={space.id}
                    style={{
                      background: "#1e293b",
                      border: isExpanded ? "1px solid #f59e0b" : "1px solid #334155",
                      borderRadius: 12,
                      padding: 20,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span
                        style={{
                          background: space.spaceType === "DARKROOM" ? "#7f1d1d" : "#1e3a8a",
                          color: "#fecaca",
                          padding: "3px 10px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                        }}
                      >
                        {space.spaceType}
                      </span>
                      <strong style={{ color: "#fbbf24" }}>
                        {Number(space.hourlyRate).toLocaleString("vi-VN")} đ/giờ
                      </strong>
                    </div>

                    <h3 style={{ margin: "12px 0 6px" }}>{space.name}</h3>
                    <div style={{ fontSize: 13, color: "#94a3b8", marginBottom: 8 }}>
                      📍 {space.address} • 👥 Tối đa {space.capacity} người
                    </div>

                    <ul style={{ paddingLeft: 18, color: "#cbd5e1", fontSize: 13, lineHeight: 1.6 }}>
                      {space.dimensions && <li>Kích thước: {space.dimensions}</li>}
                      {space.lightingSpec && <li>Ánh sáng: {space.lightingSpec}</li>}
                      {space.ventilationSpec && <li>Thông gió: {space.ventilationSpec}</li>}
                    </ul>

                    <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
                      <button
                        onClick={() => handleInspectSpace(space.id)}
                        style={{
                          padding: "7px 12px",
                          borderRadius: 8,
                          border: "1px solid #475569",
                          background: "#0f172a",
                          color: "#38bdf8",
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        {isExpanded ? "Ẩn thiết bị đi kèm" : "Xem thiết bị đi kèm"}
                      </button>

                      {isOwnerOrAdmin && (
                        <button
                          onClick={() => handleDeleteSpace(space.id)}
                          style={{
                            padding: "7px 12px",
                            borderRadius: 8,
                            border: "1px solid #ef4444",
                            background: "transparent",
                            color: "#fca5a5",
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Ngừng hoạt động
                        </button>
                      )}
                    </div>

                    {isExpanded && selectedDetail && (
                      <div
                        style={{
                          marginTop: 14,
                          paddingTop: 12,
                          borderTop: "1px solid #334155",
                          fontSize: 13,
                        }}
                      >
                        <strong style={{ color: "#fbbf24" }}>
                          Thiết bị tái sử dụng trong phòng ({selectedDetail.equipment.length}):
                        </strong>
                        {selectedDetail.equipment.length === 0 ? (
                          <div style={{ color: "#94a3b8", marginTop: 6 }}>
                            Chưa có thiết bị nào được gắn cho phòng này.
                          </div>
                        ) : (
                          <ul style={{ paddingLeft: 18, marginTop: 6, color: "#e2e8f0" }}>
                            {selectedDetail.equipment.map((eq) => (
                              <li key={eq.id} style={{ marginBottom: 4 }}>
                                <strong>{eq.name}</strong> ({eq.category}) —{" "}
                                {Number(eq.hourlyRentalFee).toLocaleString("vi-VN")} đ/giờ{" "}
                                <span style={{ color: eq.conditionStatus === "GOOD" ? "#4ade80" : "#facc15" }}>
                                  [{eq.conditionStatus}]
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <section>
            <h2 style={{ fontSize: 20, marginBottom: 14 }}>
              Kho Vật tư & Hóa chất Tráng Rọi ({consumables.length})
            </h2>
            {consumables.length === 0 ? (
              <p style={{ color: "#94a3b8" }}>
                Chưa có vật tư tiêu hao nào. Hãy đăng nhập bằng tài khoản PROVIDER để thêm thuốc tráng hoặc giấy ảnh.
              </p>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                  gap: 14,
                }}
              >
                {consumables.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      background: "#1e293b",
                      border: "1px solid #334155",
                      borderRadius: 10,
                      padding: 16,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 11, color: "#38bdf8", fontWeight: 700 }}>
                        {item.materialType}
                      </span>
                      {item.isLowStock && (
                        <span
                          style={{
                            background: "#7f1d1d",
                            color: "#fecaca",
                            padding: "2px 8px",
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 700,
                          }}
                        >
                          Sắp hết hàng
                        </span>
                      )}
                    </div>
                    <div style={{ fontWeight: 700, marginTop: 8 }}>{item.name}</div>
                    <div style={{ fontSize: 13, color: "#cbd5e1", marginTop: 6 }}>
                      {Number(item.unitPrice).toLocaleString("vi-VN")} đ / {item.unit} • Tồn kho:{" "}
                      <strong>{item.stockQuantity}</strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <BookingSection
            user={auth.user}
            accessToken={auth.accessToken}
            spaces={spaces}
            consumables={consumables}
            reloadKey={reloadKey}
            onBookingChanged={triggerReload}
          />

          <PaymentSessionPanel
            user={auth.user}
            accessToken={auth.accessToken}
            reloadKey={reloadKey}
            onSessionChanged={triggerReload}
          />
        </>
      )}

      {activeTab === "AI_ASSISTANT" && (
        <AiAssistantPanel accessToken={auth.accessToken} />
      )}

      {activeTab === "COMMUNITY" && (
        <CommunityHub
          accessToken={auth.accessToken}
          user={auth.user}
          spaces={spaces}
        />
      )}

      {activeTab === "WORKSHOPS" && (
        <WorkshopList
          accessToken={auth.accessToken}
          user={auth.user}
          spaces={spaces}
        />
      )}

      {activeTab === "DASHBOARD" && (
        <ProviderDashboard accessToken={auth.accessToken} user={auth.user} />
      )}
    </div>
  );
}

const filterInputStyle = {
  padding: "8px 12px",
  borderRadius: 8,
  border: "1px solid #475569",
  background: "#0f172a",
  color: "#f8fafc",
  fontSize: 13,
};