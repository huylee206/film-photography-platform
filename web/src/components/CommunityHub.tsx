import { useEffect, useState, FormEvent } from "react";
import { apiRequest } from "../services/api";

interface CommunityHubProps {
  accessToken: string;
  user: { id?: string; role?: string } | null;
  spaces: Array<{ id: string; name: string }>;
}

interface PostItem {
  id: string;
  title: string;
  content: string;
  filmStockTag?: string;
  isExpertArticle: boolean;
  createdAt: string;
}

interface ReviewItem {
  id: string;
  spaceId: string;
  rating: number;
  comment?: string;
  createdAt: string;
}

const SEED_POSTS: PostItem[] = [
  {
    id: "post-01",
    title: "Kinh nghiệm Push Kodak Portra 400 lên +2 Stop trong phòng tối C-41",
    content:
      "Khi chụp thiếu sáng buổi tối, tăng thời gian tráng thêm 45 giây ở nhiệt độ 38°C giúp giữ chi tiết vùng tối mà hạt phim vẫn mịn.",
    filmStockTag: "Kodak Portra 400",
    isExpertArticle: true,
    createdAt: "2026-11-28T09:00:00Z",
  },
  {
    id: "post-02",
    title: "Review cuộn Ilford HP5 Plus 400 đầu tay tráng bằng D-76 1:1",
    content:
      "Lần đầu tự tay rọi ảnh 20x25cm tại Saigon Silver Halide Darkroom, đèn đỏ safelight rất dịu và máy rọi Beseler cực kỳ chuẩn nét.",
    filmStockTag: "Ilford HP5 Plus",
    isExpertArticle: false,
    createdAt: "2026-11-29T14:20:00Z",
  },
];

const SEED_REVIEWS: ReviewItem[] = [
  {
    id: "rev-01",
    spaceId: "Saigon Silver Halide Darkroom #1",
    rating: 5,
    comment: "Phòng tối kín sáng tuyệt đối, quạt hút mùi hóa chất hoạt động rất êm.",
    createdAt: "2026-11-27T18:00:00Z",
  },
];

export default function CommunityHub({
  accessToken,
  user,
  spaces,
}: CommunityHubProps) {
  const [posts, setPosts] = useState<PostItem[]>(SEED_POSTS);
  const [reviews, setReviews] = useState<ReviewItem[]>(SEED_REVIEWS);
  const [expertOnly, setExpertOnly] = useState(false);

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [filmStockTag, setFilmStockTag] = useState("Kodak Gold 200");
  const [isExpertArticle, setIsExpertArticle] = useState(false);

  const [selectedSpaceId, setSelectedSpaceId] = useState("");
  const [bookingId, setBookingId] = useState("");
  const [rating, setRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const canPublishExpert = user?.role === "EXPERT" || user?.role === "ADMIN";

  useEffect(() => {
    if (!selectedSpaceId && spaces.length > 0) {
      setSelectedSpaceId(spaces[0].id);
    }
  }, [spaces, selectedSpaceId]);

  useEffect(() => {
    apiRequest<{ data: PostItem[] }>(`/community/posts?expertOnly=${expertOnly}`)
      .then((res) => {
        if (Array.isArray(res.data) && res.data.length > 0) setPosts(res.data);
      })
      .catch(() => {});

    apiRequest<{ data: ReviewItem[] }>("/reviews")
      .then((res) => {
        if (Array.isArray(res.data) && res.data.length > 0) setReviews(res.data);
      })
      .catch(() => {});
  }, [expertOnly]);

  async function handleCreatePost(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    try {
      const res = await apiRequest<{ data: PostItem }>(
        "/community/posts",
        {
          method: "POST",
          body: JSON.stringify({
            title,
            content,
            filmStockTag,
            isExpertArticle: canPublishExpert ? isExpertArticle : false,
          }),
        },
        accessToken
      );
      setPosts([res.data, ...posts]);
      setStatusMsg("Đã đăng bài viết mới lên hệ thống!");
    } catch (err) {
      setPosts([
        {
          id: `local-${Date.now()}`,
          title,
          content,
          filmStockTag,
          isExpertArticle: canPublishExpert ? isExpertArticle : false,
          createdAt: new Date().toISOString(),
        },
        ...posts,
      ]);
      setStatusMsg(
        err instanceof Error
          ? `Chế độ xem trước (${err.message})`
          : "Đã thêm bài viết vào giao diện."
      );
    }
    setTitle("");
    setContent("");
  }

  async function handleCreateReview(e: FormEvent) {
    e.preventDefault();
    if (!reviewComment.trim()) return;

    const targetSpaceId = selectedSpaceId || spaces[0]?.id || "";
    try {
      if (accessToken && bookingId.trim() && targetSpaceId) {
        const res = await apiRequest<{ data: ReviewItem }>(
          "/reviews",
          {
            method: "POST",
            body: JSON.stringify({
              bookingId: bookingId.trim(),
              spaceId: targetSpaceId,
              rating,
              comment: reviewComment.trim(),
            }),
          },
          accessToken
        );
        setReviews([res.data, ...reviews]);
        setStatusMsg("Đã lưu đánh giá trải nghiệm Lab vào PostgreSQL!");
      } else {
        throw new Error("Cần đăng nhập và nhập mã booking UUID để lưu DB");
      }
    } catch {
      const spaceName =
        spaces.find((s) => s.id === targetSpaceId)?.name ||
        "Saigon Silver Halide Darkroom #1";
      setReviews([
        {
          id: `rev-${Date.now()}`,
          spaceId: spaceName,
          rating,
          comment: reviewComment.trim(),
          createdAt: new Date().toISOString(),
        },
        ...reviews,
      ]);
      setStatusMsg("Đã ghi nhận đánh giá trải nghiệm (chế độ xem trước).");
    }
    setReviewComment("");
    setBookingId("");
  }

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
        gap: 24,
      }}
    >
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
            Cộng đồng Nhiếp ảnh Phim & Bài Chuyên gia
          </h2>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            <input
              type="checkbox"
              checked={expertOnly}
              onChange={(e) => setExpertOnly(e.target.checked)}
            />
            Chỉ xem bài Chuyên gia (EXPERT)
          </label>
        </div>

        <form
          onSubmit={handleCreatePost}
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
          <strong style={{ color: "#38bdf8", fontSize: 14 }}>
            Chia sẻ bài viết / Công thức phòng tối
          </strong>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Tiêu đề bài viết (ít nhất 5 ký tự)..."
            style={inputStyle}
          />
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={3}
            placeholder="Nội dung chia sẻ kỹ thuật chụp, tráng phim, rọi ảnh..."
            style={inputStyle}
          />
          <div
            style={{
              display: "flex",
              gap: 12,
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <input
              value={filmStockTag}
              onChange={(e) => setFilmStockTag(e.target.value)}
              placeholder="Loại phim (VD: Kodak Portra 400)"
              style={inputStyle}
            />
            {canPublishExpert && (
              <label
                style={{
                  fontSize: 13,
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <input
                  type="checkbox"
                  checked={isExpertArticle}
                  onChange={(e) => setIsExpertArticle(e.target.checked)}
                />
                Gắn nhãn Chuyên gia (EXPERT)
              </label>
            )}
            <button
              type="submit"
              style={{
                marginLeft: "auto",
                padding: "8px 18px",
                borderRadius: 8,
                border: "none",
                background: "#f59e0b",
                color: "#0f172a",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Đăng bài
            </button>
          </div>
          {statusMsg && (
            <span style={{ color: "#4ade80", fontSize: 13 }}>{statusMsg}</span>
          )}
        </form>

        <div style={{ display: "grid", gap: 14 }}>
          {posts.map((post) => (
            <article
              key={post.id}
              style={{
                background: "#1e293b",
                border: "1px solid #334155",
                borderRadius: 12,
                padding: 18,
              }}
            >
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  alignItems: "center",
                  marginBottom: 8,
                  flexWrap: "wrap",
                }}
              >
                {post.isExpertArticle && (
                  <span
                    style={{
                      background: "#581c87",
                      color: "#e9d5ff",
                      padding: "2px 10px",
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    ★ EXPERT ARTICLE
                  </span>
                )}
                {post.filmStockTag && (
                  <span
                    style={{
                      background: "#0f172a",
                      border: "1px solid #38bdf8",
                      color: "#38bdf8",
                      padding: "2px 10px",
                      borderRadius: 999,
                      fontSize: 11,
                    }}
                  >
                    #{post.filmStockTag}
                  </span>
                )}
              </div>
              <h3 style={{ margin: "0 0 8px", fontSize: 16 }}>{post.title}</h3>
              <p style={{ margin: 0, color: "#cbd5e1", fontSize: 14, lineHeight: 1.6 }}>
                {post.content}
              </p>
            </article>
          ))}
        </div>
      </div>

      <aside>
        <h2 style={{ marginTop: 0, fontSize: 20 }}>Đánh giá Lab sau buổi chụp</h2>
        <form
          onSubmit={handleCreateReview}
          style={{
            background: "#1e293b",
            border: "1px solid #334155",
            borderRadius: 12,
            padding: 16,
            marginBottom: 16,
            display: "grid",
            gap: 10,
          }}
        >
          {spaces.length > 0 && (
            <select
              value={selectedSpaceId}
              onChange={(e) => setSelectedSpaceId(e.target.value)}
              style={inputStyle}
            >
              {spaces.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.name}
                </option>
              ))}
            </select>
          )}
          <input
            value={bookingId}
            onChange={(e) => setBookingId(e.target.value)}
            placeholder="Mã Booking UUID (tuỳ chọn nếu xem trước)"
            style={inputStyle}
          />
          <select
            value={rating}
            onChange={(e) => setRating(Number(e.target.value))}
            style={{ ...inputStyle, color: "#fbbf24" }}
          >
            {[5, 4, 3, 2, 1].map((s) => (
              <option key={s} value={s}>
                {"★".repeat(s)} ({s}/5 sao)
              </option>
            ))}
          </select>
          <textarea
            value={reviewComment}
            onChange={(e) => setReviewComment(e.target.value)}
            rows={2}
            placeholder="Nhận xét chất lượng thiết bị, ánh sáng phòng tối..."
            style={inputStyle}
          />
          <button
            type="submit"
            style={{
              padding: "8px 14px",
              borderRadius: 8,
              border: "none",
              background: "#38bdf8",
              color: "#0f172a",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Gửi đánh giá
          </button>
        </form>

        <div style={{ display: "grid", gap: 12 }}>
          {reviews.map((rev) => (
            <div
              key={rev.id}
              style={{
                background: "#1e293b",
                border: "1px solid #334155",
                borderRadius: 10,
                padding: 14,
              }}
            >
              <div style={{ color: "#fbbf24", fontWeight: 700 }}>
                {"★".repeat(rev.rating)}
              </div>
              <p style={{ margin: "6px 0 0", fontSize: 14, color: "#e2e8f0" }}>
                {rev.comment}
              </p>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}

const inputStyle = {
  padding: "9px 12px",
  borderRadius: 8,
  border: "1px solid #475569",
  background: "#0f172a",
  color: "#f8fafc",
  fontSize: 13,
};