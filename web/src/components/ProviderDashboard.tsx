import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";

interface ProviderDashboardProps {
  accessToken: string;
  user: { id?: string; role?: string } | null;
}

interface SummaryMetrics {
  monthlyRevenueVnd: number;
  totalConfirmedBookings: number;
  averageRating: number;
  totalReviews: number;
  totalCommunityPosts: number;
}

interface ChartPoint {
  month: string;
  revenue: number;
  bookings: number;
}

const FALLBACK_METRICS: SummaryMetrics = {
  monthlyRevenueVnd: 18450000,
  totalConfirmedBookings: 64,
  averageRating: 4.9,
  totalReviews: 42,
  totalCommunityPosts: 28,
};

const FALLBACK_CHART: ChartPoint[] = [
  { month: "2026-07", revenue: 9200000, bookings: 31 },
  { month: "2026-08", revenue: 11800000, bookings: 40 },
  { month: "2026-09", revenue: 13500000, bookings: 47 },
  { month: "2026-10", revenue: 15900000, bookings: 55 },
  { month: "2026-11", revenue: 18450000, bookings: 64 },
];

export default function ProviderDashboard({
  accessToken,
  user,
}: ProviderDashboardProps) {
  const [metrics, setMetrics] = useState<SummaryMetrics>(FALLBACK_METRICS);
  const [chart, setChart] = useState<ChartPoint[]>(FALLBACK_CHART);
  const [isLive, setIsLive] = useState(false);

  const canViewLiveDashboard =
    Boolean(accessToken) &&
    (user?.role === "PROVIDER" || user?.role === "ADMIN");

  useEffect(() => {
    if (!canViewLiveDashboard) {
      setIsLive(false);
      return;
    }

    apiRequest<{ metrics: SummaryMetrics }>(
      "/dashboard/summary",
      {},
      accessToken
    )
      .then((res) => {
        if (res.metrics) {
          setMetrics(res.metrics);
          setIsLive(true);
        }
      })
      .catch(() => {});

    apiRequest<{ data: ChartPoint[] }>(
      "/dashboard/revenue-chart",
      {},
      accessToken
    )
      .then((res) => {
        if (Array.isArray(res.data) && res.data.length > 0) {
          setChart(res.data);
        }
      })
      .catch(() => {});
  }, [accessToken, canViewLiveDashboard]);

  const maxRevenue = Math.max(...chart.map((c) => c.revenue), 1);

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 20 }}>
          Dashboard Doanh thu Provider & Thống kê Nền tảng
        </h2>
        <span
          style={{
            fontSize: 12,
            padding: "4px 10px",
            borderRadius: 999,
            background: isLive ? "#14532d" : "#1e293b",
            color: isLive ? "#86efac" : "#94a3b8",
            border: "1px solid #334155",
          }}
        >
          {isLive
            ? "● Dữ liệu trực tiếp từ community-service"
            : "● Chế độ xem trước (Đăng nhập PROVIDER/ADMIN để tải dữ liệu thật)"}
        </span>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: 16,
          marginBottom: 28,
        }}
      >
        <div style={kpiCardStyle}>
          <div style={{ color: "#94a3b8", fontSize: 13 }}>
            Tổng doanh thu tích lũy
          </div>
          <div
            style={{
              fontSize: 24,
              fontWeight: 800,
              color: "#4ade80",
              marginTop: 6,
            }}
          >
            {metrics.monthlyRevenueVnd.toLocaleString("vi-VN")} đ
          </div>
        </div>
        <div style={kpiCardStyle}>
          <div style={{ color: "#94a3b8", fontSize: 13 }}>
            Lượt đặt chỗ đã xác nhận
          </div>
          <div
            style={{
              fontSize: 24,
              fontWeight: 800,
              color: "#38bdf8",
              marginTop: 6,
            }}
          >
            {metrics.totalConfirmedBookings} lượt
          </div>
        </div>
        <div style={kpiCardStyle}>
          <div style={{ color: "#94a3b8", fontSize: 13 }}>
            Điểm đánh giá trung bình
          </div>
          <div
            style={{
              fontSize: 24,
              fontWeight: 800,
              color: "#fbbf24",
              marginTop: 6,
            }}
          >
            {metrics.averageRating} / 5.0 ★ ({metrics.totalReviews})
          </div>
        </div>
        <div style={kpiCardStyle}>
          <div style={{ color: "#94a3b8", fontSize: 13 }}>
            Bài viết cộng đồng
          </div>
          <div
            style={{
              fontSize: 24,
              fontWeight: 800,
              color: "#c084fc",
              marginTop: 6,
            }}
          >
            {metrics.totalCommunityPosts} bài
          </div>
        </div>
      </div>

      <div
        style={{
          background: "#1e293b",
          border: "1px solid #334155",
          borderRadius: 12,
          padding: 24,
        }}
      >
        <h3 style={{ marginTop: 0, fontSize: 16 }}>
          Biểu đồ tăng trưởng doanh thu theo tháng (VNĐ)
        </h3>
        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            gap: 20,
            height: 220,
            paddingTop: 20,
          }}
        >
          {chart.map((item) => {
            const heightPx = Math.round((item.revenue / maxRevenue) * 160);
            return (
              <div key={item.month} style={{ flex: 1, textAlign: "center" }}>
                <div style={{ fontSize: 12, color: "#fbbf24", marginBottom: 6 }}>
                  {(item.revenue / 1000000).toFixed(1)}M
                </div>
                <div
                  style={{
                    height: `${Math.max(heightPx, 16)}px`,
                    background:
                      "linear-gradient(180deg, #38bdf8 0%, #0284c7 100%)",
                    borderRadius: "8px 8px 0 0",
                    transition: "height 0.3s ease",
                  }}
                />
                <div style={{ marginTop: 8, fontSize: 13, fontWeight: 600 }}>
                  {item.month}
                </div>
                <div style={{ fontSize: 11, color: "#94a3b8" }}>
                  {item.bookings} đơn
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const kpiCardStyle = {
  background: "#1e293b",
  border: "1px solid #334155",
  borderRadius: 12,
  padding: 18,
};