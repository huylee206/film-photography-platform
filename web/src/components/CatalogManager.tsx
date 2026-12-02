import { FormEvent, useEffect, useState } from "react";
import { catalogApi, CreativeSpace, SpaceType } from "../services/catalogApi";

interface CatalogManagerProps {
  accessToken: string;
  spaces: CreativeSpace[];
  onCatalogUpdated: () => void;
}

export function CatalogManager({
  accessToken,
  spaces,
  onCatalogUpdated,
}: CatalogManagerProps) {
  const [activeTab, setActiveTab] = useState<"space" | "equipment" | "consumable">("space");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Form 1: CreativeSpace
  const [spaceName, setSpaceName] = useState("");
  const [spaceType, setSpaceType] = useState<SpaceType>("DARKROOM");
  const [address, setAddress] = useState("");
  const [hourlyRate, setHourlyRate] = useState("180000");
  const [capacity, setCapacity] = useState("3");
  const [dimensions, setDimensions] = useState("");
  const [lightingSpec, setLightingSpec] = useState("");
  const [ventilationSpec, setVentilationSpec] = useState("");

  // Form 2: ReusableEquipment
  const [eqSpaceId, setEqSpaceId] = useState("");
  const [eqName, setEqName] = useState("");
  const [eqCategory, setEqCategory] = useState("ENLARGER");
  const [eqSerial, setEqSerial] = useState("");
  const [eqFee, setEqFee] = useState("50000");
  const [eqStatus, setEqStatus] = useState<"GOOD" | "MAINTENANCE" | "RETIRED">("GOOD");

  // Form 3: ConsumableMaterial
  const [matName, setMatName] = useState("");
  const [matType, setMatType] = useState("DEVELOPER_CHEM");
  const [matUnit, setMatUnit] = useState("bộ 1L");
  const [matPrice, setMatPrice] = useState("45000");
  const [matStock, setMatStock] = useState("10");

  useEffect(() => {
    if (!eqSpaceId && spaces.length > 0) {
      setEqSpaceId(spaces[0].id);
    }
  }, [spaces, eqSpaceId]);

  async function handleCreateSpace(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setLoading(true);
    try {
      const res = await catalogApi.createSpace(accessToken, {
        name: spaceName,
        spaceType,
        address,
        hourlyRate: Number(hourlyRate),
        capacity: Number(capacity),
        dimensions: dimensions || undefined,
        lightingSpec: lightingSpec || undefined,
        ventilationSpec: ventilationSpec || undefined,
      });
      setNotice({ ok: true, text: `Đã tạo không gian "${res.data.name}" thành công!` });
      setSpaceName("");
      setAddress("");
      setDimensions("");
      setLightingSpec("");
      setVentilationSpec("");
      onCatalogUpdated();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : "Tạo không gian thất bại" });
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateEquipment(e: FormEvent) {
    e.preventDefault();
    if (!eqSpaceId) {
      setNotice({ ok: false, text: "Vui lòng tạo ít nhất 1 không gian trước khi thêm thiết bị." });
      return;
    }
    setNotice(null);
    setLoading(true);
    try {
      const res = await catalogApi.createEquipment(accessToken, {
        spaceId: eqSpaceId,
        name: eqName,
        category: eqCategory,
        serialNumber: eqSerial || undefined,
        hourlyRentalFee: Number(eqFee),
        conditionStatus: eqStatus,
      });
      setNotice({ ok: true, text: `Đã thêm thiết bị "${res.data.name}" thành công!` });
      setEqName("");
      setEqSerial("");
      onCatalogUpdated();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : "Thêm thiết bị thất bại" });
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateConsumable(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setLoading(true);
    try {
      const res = await catalogApi.createConsumable(accessToken, {
        name: matName,
        materialType: matType,
        unit: matUnit,
        unitPrice: Number(matPrice),
        stockQuantity: Number(matStock),
      });
      setNotice({ ok: true, text: `Đã thêm vật tư "${res.data.name}" thành công!` });
      setMatName("");
      onCatalogUpdated();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : "Thêm vật tư thất bại" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <section
      style={{
        background: "#1e293b",
        border: "1px solid #0ea5e9",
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
          <strong style={{ fontSize: 16, color: "#38bdf8" }}>
            Quản lý Catalog Phòng tối, Thiết bị & Vật tư (PROVIDER / ADMIN)
          </strong>
          <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 2 }}>
            Xác thực SOA qua `identity-service` → lưu trực tiếp schema `catalog_booking`
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {(
            [
              ["space", "+ Thêm Phòng"],
              ["equipment", "+ Thêm Thiết bị"],
              ["consumable", "+ Thêm Vật tư"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setActiveTab(key);
                setNotice(null);
              }}
              style={{
                padding: "7px 14px",
                borderRadius: 8,
                border: "1px solid #475569",
                background: activeTab === key ? "#0ea5e9" : "#0f172a",
                color: activeTab === key ? "#0f172a" : "#f8fafc",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "space" && (
        <form onSubmit={handleCreateSpace} style={gridStyle}>
          <input
            required
            placeholder="Tên phòng (VD: Phòng Tối Ilford #03)"
            value={spaceName}
            onChange={(e) => setSpaceName(e.target.value)}
            style={inputStyle}
          />
          <select
            value={spaceType}
            onChange={(e) => setSpaceType(e.target.value as SpaceType)}
            style={inputStyle}
          >
            <option value="DARKROOM">DARKROOM (Phòng tối)</option>
            <option value="ANALOG_STUDIO">ANALOG_STUDIO (Studio phim)</option>
            <option value="HYBRID_LAB">HYBRID_LAB (Lab hỗn hợp)</option>
          </select>
          <input
            required
            placeholder="Địa chỉ (VD: Quận 3, TP.HCM)"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            style={inputStyle}
          />
          <input
            required
            type="number"
            min={0}
            placeholder="Giá/giờ (VND)"
            value={hourlyRate}
            onChange={(e) => setHourlyRate(e.target.value)}
            style={inputStyle}
          />
          <input
            required
            type="number"
            min={1}
            placeholder="Sức chứa (người)"
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            style={inputStyle}
          />
          <input
            placeholder="Kích thước (VD: 5m x 4m)"
            value={dimensions}
            onChange={(e) => setDimensions(e.target.value)}
            style={inputStyle}
          />
          <input
            placeholder="Ánh sáng (VD: Safelight SL1 + Beseler 23C)"
            value={lightingSpec}
            onChange={(e) => setLightingSpec(e.target.value)}
            style={inputStyle}
          />
          <input
            placeholder="Thông gió (VD: Quạt hút 2 chiều 400m3/h)"
            value={ventilationSpec}
            onChange={(e) => setVentilationSpec(e.target.value)}
            style={inputStyle}
          />
          <button type="submit" disabled={loading} style={submitBtnStyle}>
            {loading ? "Đang lưu..." : "Lưu Không gian mới"}
          </button>
        </form>
      )}

      {activeTab === "equipment" && (
        <form onSubmit={handleCreateEquipment} style={gridStyle}>
          <select
            required
            value={eqSpaceId}
            onChange={(e) => setEqSpaceId(e.target.value)}
            style={inputStyle}
          >
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                Phòng: {s.name}
              </option>
            ))}
          </select>
          <input
            required
            placeholder="Tên thiết bị (VD: Máy rọi Beseler 23C)"
            value={eqName}
            onChange={(e) => setEqName(e.target.value)}
            style={inputStyle}
          />
          <select
            value={eqCategory}
            onChange={(e) => setEqCategory(e.target.value)}
            style={inputStyle}
          >
            <option value="ENLARGER">ENLARGER (Máy rọi)</option>
            <option value="MEDIUM_FORMAT_CAMERA">MEDIUM_FORMAT_CAMERA</option>
            <option value="SCANNER">SCANNER (Máy scan phim)</option>
            <option value="LIGHT_METER">LIGHT_METER (Đo sáng)</option>
            <option value="LIGHTING">LIGHTING (Đèn studio)</option>
          </select>
          <input
            placeholder="Số Serial (VD: BSL-2026-01)"
            value={eqSerial}
            onChange={(e) => setEqSerial(e.target.value)}
            style={inputStyle}
          />
          <input
            required
            type="number"
            min={0}
            placeholder="Phí thuê/giờ (VND)"
            value={eqFee}
            onChange={(e) => setEqFee(e.target.value)}
            style={inputStyle}
          />
          <select
            value={eqStatus}
            onChange={(e) =>
              setEqStatus(e.target.value as "GOOD" | "MAINTENANCE" | "RETIRED")
            }
            style={inputStyle}
          >
            <option value="GOOD">GOOD (Sẵn sàng)</option>
            <option value="MAINTENANCE">MAINTENANCE (Đang bảo trì)</option>
            <option value="RETIRED">RETIRED (Ngừng dùng)</option>
          </select>
          <button type="submit" disabled={loading} style={submitBtnStyle}>
            {loading ? "Đang lưu..." : "Lưu Thiết bị mới"}
          </button>
        </form>
      )}

      {activeTab === "consumable" && (
        <form onSubmit={handleCreateConsumable} style={gridStyle}>
          <input
            required
            placeholder="Tên vật tư (VD: Giấy ảnh Ilford RC 8x10)"
            value={matName}
            onChange={(e) => setMatName(e.target.value)}
            style={inputStyle}
          />
          <select
            value={matType}
            onChange={(e) => setMatType(e.target.value)}
            style={inputStyle}
          >
            <option value="DEVELOPER_CHEM">DEVELOPER_CHEM (Thuốc tráng)</option>
            <option value="FIXER_CHEM">FIXER_CHEM (Thuốc hãm)</option>
            <option value="PHOTO_PAPER">PHOTO_PAPER (Giấy rọi ảnh)</option>
            <option value="FILM_ROLL">FILM_ROLL (Cuộn phim)</option>
          </select>
          <input
            required
            placeholder="Đơn vị tính (VD: xấp 10 tờ / bộ 1L)"
            value={matUnit}
            onChange={(e) => setMatUnit(e.target.value)}
            style={inputStyle}
          />
          <input
            required
            type="number"
            min={0}
            placeholder="Đơn giá (VND)"
            value={matPrice}
            onChange={(e) => setMatPrice(e.target.value)}
            style={inputStyle}
          />
          <input
            required
            type="number"
            min={0}
            placeholder="Số lượng tồn kho"
            value={matStock}
            onChange={(e) => setMatStock(e.target.value)}
            style={inputStyle}
          />
          <button type="submit" disabled={loading} style={submitBtnStyle}>
            {loading ? "Đang lưu..." : "Lưu Vật tư mới"}
          </button>
        </form>
      )}

      {notice && (
        <div
          style={{
            marginTop: 12,
            padding: "9px 14px",
            borderRadius: 8,
            fontSize: 13,
            background: notice.ok ? "#064e3b" : "#450a0a",
            border: `1px solid ${notice.ok ? "#10b981" : "#ef4444"}`,
            color: notice.ok ? "#a7f3d0" : "#fecaca",
          }}
        >
          {notice.text}
        </div>
      )}
    </section>
  );
}

const gridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
  gap: 10,
};

const inputStyle = {
  padding: "9px 12px",
  borderRadius: 8,
  border: "1px solid #475569",
  background: "#0f172a",
  color: "#f8fafc",
  fontSize: 13,
};

const submitBtnStyle = {
  padding: "10px 16px",
  borderRadius: 8,
  border: "none",
  background: "#10b981",
  color: "#0f172a",
  fontWeight: 700,
  cursor: "pointer",
};