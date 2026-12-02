import { useEffect, useState, FormEvent } from "react";
import { apiRequest } from "../services/api";

interface WorkshopListProps {
  accessToken: string;
  user: { id?: string; role?: string } | null;
  spaces: Array<{ id: string; name: string }>;
}

interface WorkshopItem {
  id: string;
  title: string;
  description: string;
  ticketPrice: number;
  maxParticipants: number;
  registeredCount: number;
  scheduledAt: string;
}

const SEED_WORKSHOPS: WorkshopItem[] = [
  {
    id: "ws-01",
    title: "Workshop Thực hành Rọi ảnh Đen Trắng Bạc Gelatin (Silver Gelatin Print)",
    description:
      "Hướng dẫn cân chỉnh độ tương phản Filter Ilford Multigrade và kỹ thuật Dodge & Burn thủ công.",
    ticketPrice: 450000,
    maxParticipants: 8,
    registeredCount: 5,
    scheduledAt: "2026-12-12T09:00:00Z",
  },
  {
    id: "ws-02",
    title: "Tự tráng phim màu C-41 tại nhà với bộ Jobo & Kiểm soát nhiệt độ",
    description:
      "Thực hành pha thuốc, kiểm soát nhiệt độ 38°C và xử lý hiện tượng lệch màu ám xanh.",
    ticketPrice: 380000,
    maxParticipants: 10,
    registeredCount: 7,
    scheduledAt: "2026-12-19T14:00:00Z",
  },
];

export default function WorkshopList({
  accessToken,
  user,
  spaces,
}: WorkshopListProps) {
  const [workshops, setWorkshops] = useState<WorkshopItem[]>(SEED_WORKSHOPS);
  const [joinedIds, setJoinedIds] = useState<string[]>([]);
  const [notice, setNotice] = useState("");

  const [wsTitle, setWsTitle] = useState("");
  const [wsDesc, setWsDesc] = useState("");
  const [wsPrice, setWsPrice] = useState("350000");
  const [wsMax, setWsMax] = useState("10");
  const [wsSpaceId, setWsSpaceId] = useState("");

  const canCreateWorkshop = user?.role === "EXPERT" || user?.role === "ADMIN";

  useEffect(() => {
    if (!wsSpaceId && spaces.length > 0) {
      setWsSpaceId(spaces[0].id);
    }
  }, [spaces, wsSpaceId]);

  useEffect(() => {
    apiRequest<{ data: WorkshopItem[] }>("/workshops")
      .then((res) => {
        if (Array.isArray(res.data) && res.data.length > 0) {
          setWorkshops(res.data);
        }
      })
      .catch(() => {});
  }, []);

  async function handleCreateWorkshop(e: FormEvent) {
    e.preventDefault();
    if (!wsTitle.trim() || !wsSpaceId) return;
    try {
      const res = await apiRequest<{ data: WorkshopItem }>(
        "/workshops",
        {
          method: "POST",
          body: JSON.stringify({
            spaceId: wsSpaceId,
            title: wsTitle.trim(),
            description: wsDesc.trim(),
            ticketPrice: Number(wsPrice) || 0,
            maxParticipants: Number(wsMax) || 10,
            scheduledAt: new Date(Date.now() + 7 * 86400000).toISOString(),
          }),
        },
        accessToken
      );
      setWorkshops([{ ...res.data, registeredCount: 0 }, ...workshops]);
      setNotice("Đã mở Workshop mới thành công!");
      setWsTitle("");
      setWsDesc("");
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Không thể tạo Workshop lúc này"
      );
    }
  }

  async function handleRegister(ws: WorkshopItem) {
    if (joinedIds.includes(ws.id)) return;
    try {
      await apiRequest(
        `/workshops/${ws.id}/register`,
        { method: "POST" },
        accessToken
      );
      setNotice(`Đã đăng ký tham gia "${ws.title}" thành công!`);
    } catch {
      setNotice(`Đã ghi nhận đăng ký "${ws.title}" (chế độ xem trước).`);
    }
    setJoinedIds([...joinedIds, ws.id]);
    setWorkshops(
      workshops.map((item) =>
        item.id === ws.id
          ? { ...item, registeredCount: item.registeredCount + 1 }
          : item
      )
    );
  }

  return (
    <div>
      <h2 style={{ marginTop: 0, fontSize: 20 }}>
        Workshop Nhiếp ảnh Phim cùng Chuyên gia
      </h2>

      {notice && (
        <div
          style={{
            marginBottom: 16,
            padding: "10px 14px",
            borderRadius: 8,
            background: "#0f172a",
            border: "1px solid #38bdf8",
            color: "#38bdf8",
            fontSize: 13,
          }}
        >
          {notice}
        </div>
      )}

      {canCreateWorkshop && (
        <form
          onSubmit={handleCreateWorkshop}
          style={{
            background: "#1e293b",
            border: "1px solid #334155",
            borderRadius: 12,
            padding: 16,
            marginBottom: 20,
            display: "grid",
            gap: 10,
          }}
        >
          <strong style={{ color: "#c084fc", fontSize: 14 }}>
            Tổ chức Workshop mới ({user?.role})
          </strong>
          <input
            value={wsTitle}
            onChange={(e) => setWsTitle(e.target.value)}
            placeholder="Tên Workshop (VD: Thực hành tráng phim ECN-2)..."
            style={wsInputStyle}
          />
          <textarea
            value={wsDesc}
            onChange={(e) => setWsDesc(e.target.value)}
            rows={2}
            placeholder="Mô tả nội dung buổi hướng dẫn..."
            style={wsInputStyle}
          />
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 10,
            }}
          >
            <select
              value={wsSpaceId}
              onChange={(e) => setWsSpaceId(e.target.value)}
              style={wsInputStyle}
            >
              {spaces.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              value={wsPrice}
              onChange={(e) => setWsPrice(e.target.value)}
              placeholder="Giá vé (VNĐ)"
              style={wsInputStyle}
            />
            <input
              type="number"
              min={1}
              value={wsMax}
              onChange={(e) => setWsMax(e.target.value)}
              placeholder="Số học viên tối đa"
              style={wsInputStyle}
            />
            <button
              type="submit"
              style={{
                padding: "9px 14px",
                borderRadius: 8,
                border: "none",
                background: "#c084fc",
                color: "#0f172a",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Tạo Workshop
            </button>
          </div>
        </form>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: 20,
        }}
      >
        {workshops.map((ws) => {
          const isFull = ws.registeredCount >= ws.maxParticipants;
          const isJoined = joinedIds.includes(ws.id);
          return (
            <div
              key={ws.id}
              style={{
                background: "#1e293b",
                border: "1px solid #334155",
                borderRadius: 12,
                padding: 20,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
              }}
            >
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 13,
                    color: "#38bdf8",
                  }}
                >
                  <span>
                    Ngày tổ chức:{" "}
                    {new Date(ws.scheduledAt).toLocaleDateString("vi-VN")}
                  </span>
                  <span>
                    Chỗ trống: {ws.registeredCount}/{ws.maxParticipants}
                  </span>
                </div>
                <h3 style={{ margin: "10px 0 8px", fontSize: 16 }}>
                  {ws.title}
                </h3>
                <p style={{ color: "#cbd5e1", fontSize: 14, lineHeight: 1.5 }}>
                  {ws.description}
                </p>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginTop: 16,
                }}
              >
                <strong style={{ color: "#fbbf24", fontSize: 16 }}>
                  {Number(ws.ticketPrice).toLocaleString("vi-VN")} đ
                </strong>
                <button
                  disabled={isFull || isJoined}
                  onClick={() => handleRegister(ws)}
                  style={{
                    padding: "8px 16px",
                    borderRadius: 8,
                    border: "none",
                    background: isJoined
                      ? "#22c55e"
                      : isFull
                      ? "#475569"
                      : "#f59e0b",
                    color: "#0f172a",
                    fontWeight: 700,
                    cursor: isFull || isJoined ? "default" : "pointer",
                  }}
                >
                  {isJoined
                    ? "✓ Đã đăng ký"
                    : isFull
                    ? "Hết chỗ"
                    : "Đăng ký tham gia"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const wsInputStyle = {
  padding: "9px 12px",
  borderRadius: 8,
  border: "1px solid #475569",
  background: "#0f172a",
  color: "#f8fafc",
  fontSize: 13,
};