import { useState, FormEvent } from "react";
import { apiRequest } from "../services/api";

interface AiAssistantPanelProps {
  accessToken?: string;
}

interface SemanticSpaceResult {
  spaceId: string;
  name: string;
  spaceType: string;
  hourlyRate: number;
  similarityScore: number;
  highlights: string[];
}

interface RecipeStep {
  stage: string;
  duration: string;
  notes: string;
}

interface FilmRecipeResult {
  filmStock: string;
  developer: string;
  temperatureC: number;
  pushPullStops: number;
  steps: RecipeStep[];
  expertTip: string;
}

const QUICK_QUERIES = [
  "phòng tối rọi ảnh đen trắng máy beseler quận 1",
  "studio chụp chân dung medium format đèn profoto quận 5",
  "lab tráng phim màu C-41 có máy scan Noritsu quận 3",
];

export default function AiAssistantPanel({
  accessToken,
}: AiAssistantPanelProps) {
  const [searchQuery, setSearchQuery] = useState(QUICK_QUERIES[0]);
  const [searchResults, setSearchResults] = useState<SemanticSpaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchSource, setSearchSource] = useState<"LIVE" | "PREVIEW" | "">("");

  const [filmStock, setFilmStock] = useState("Ilford HP5 Plus 400");
  const [developer, setDeveloper] = useState("");
  const [pushPull, setPushPull] = useState(0);
  const [recipe, setRecipe] = useState<FilmRecipeResult | null>(null);
  const [loadingRecipe, setLoadingRecipe] = useState(false);
  const [recipeSource, setRecipeSource] = useState<"LIVE" | "PREVIEW" | "">("");

  async function runSemanticSearch(queryText: string) {
    if (!queryText.trim()) return;
    setSearching(true);
    try {
      const res = await apiRequest<{ results: SemanticSpaceResult[] }>(
        "/ai/semantic-search",
        {
          method: "POST",
          body: JSON.stringify({ query: queryText.trim(), top_k: 3 }),
        },
        accessToken
      );
      setSearchResults(res.results);
      setSearchSource("LIVE");
    } catch {
      setSearchResults([
        {
          spaceId: "sp-01",
          name: "Saigon Silver Halide Darkroom #1",
          spaceType: "DARKROOM",
          hourlyRate: 180000,
          similarityScore: 0.92,
          highlights: [
            "2 máy rọi Beseler 23CIII",
            "Đèn đỏ Ilford SL1",
            "Quạt hút mùi D-76/Fixer",
          ],
        },
        {
          spaceId: "sp-03",
          name: "Kodak C-41 & ECN-2 Hybrid Processing Lab",
          spaceType: "HYBRID_LAB",
          hourlyRate: 250000,
          similarityScore: 0.78,
          highlights: [
            "Tráng C-41 & ECN-2",
            "Máy scan Noritsu HS-1800",
            "Tủ hút khí độc hóa chất màu",
          ],
        },
      ]);
      setSearchSource("PREVIEW");
    } finally {
      setSearching(false);
    }
  }

  function handleSemanticSearch(e: FormEvent) {
    e.preventDefault();
    runSemanticSearch(searchQuery);
  }

  async function handleGenerateRecipe(e: FormEvent) {
    e.preventDefault();
    setLoadingRecipe(true);
    try {
      const res = await apiRequest<{ matchedRecipe: FilmRecipeResult }>(
        "/ai/film-recipe-rag",
        {
          method: "POST",
          body: JSON.stringify({
            film_stock: filmStock,
            developer: developer.trim() || undefined,
            push_pull_stops: pushPull,
          }),
        },
        accessToken
      );
      setRecipe(res.matchedRecipe);
      setRecipeSource("LIVE");
    } catch {
      setRecipe({
        filmStock,
        developer: developer.trim() || "Kodak D-76 (1+1)",
        temperatureC: filmStock.includes("HP5") ? 20 : 38,
        pushPullStops: pushPull,
        steps: [
          {
            stage: "1. Developer (Hiện hình)",
            duration: filmStock.includes("HP5") ? "11 phút" : "3 phút 15 giây",
            notes:
              pushPull === 0
                ? "Đảo nhẹ 30 giây đầu, sau đó đảo 4 lần mỗi phút."
                : `Điều chỉnh Push/Pull ${pushPull > 0 ? `+${pushPull}` : pushPull} stop theo công thức chuẩn.`,
          },
          {
            stage: "2. Stop Bath / Bleach",
            duration: filmStock.includes("HP5") ? "1 phút" : "4 phút 20 giây",
            notes: "Giữ ổn định nhiệt độ dung dịch trong suốt công đoạn.",
          },
          {
            stage: "3. Fixer (Định hình)",
            duration: "5 phút",
            notes: "Đảo liên tục phút đầu, kiểm tra phim trong hoàn toàn.",
          },
          {
            stage: "4. Final Wash (Rửa sạch)",
            duration: "10 phút",
            notes: "Rửa dưới vòi nước chảy nhẹ và tráng Photo-Flo chống đọng giọt.",
          },
        ],
        expertTip:
          "Giữ ổn định nhiệt độ bể nước và kiểm tra hạn sử dụng thuốc tráng trước khi đổ vào tank.",
      });
      setRecipeSource("PREVIEW");
    } finally {
      setLoadingRecipe(false);
    }
  }

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
        gap: 24,
      }}
    >
      {/* 1. Semantic Space Search */}
      <section
        style={{
          background: "#1e293b",
          border: "1px solid #334155",
          borderRadius: 12,
          padding: 20,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ color: "#c084fc", fontSize: 12, fontWeight: 700 }}>
            PGVECTOR SEMANTIC SEARCH
          </span>
          {searchSource && (
            <span style={{ fontSize: 11, color: "#94a3b8" }}>
              {searchSource === "LIVE" ? "● AI Service Live" : "● Chế độ xem trước"}
            </span>
          )}
        </div>

        <h3 style={{ margin: "6px 0 12px" }}>
          Tìm phòng tối & studio bằng ngôn ngữ tự nhiên
        </h3>

        <form
          onSubmit={handleSemanticSearch}
          style={{ display: "flex", gap: 8, marginBottom: 12 }}
        >
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Mô tả nhu cầu (VD: tìm lab tráng C-41 có máy scan Noritsu)..."
            style={aiInputStyle}
          />
          <button
            type="submit"
            disabled={searching}
            style={{
              padding: "10px 16px",
              borderRadius: 8,
              border: "none",
              background: "#c084fc",
              color: "#0f172a",
              fontWeight: 700,
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            {searching ? "Đang tìm..." : "Tìm AI"}
          </button>
        </form>

        <div
          style={{
            display: "flex",
            gap: 6,
            flexWrap: "wrap",
            marginBottom: 16,
          }}
        >
          {QUICK_QUERIES.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setSearchQuery(q);
                runSemanticSearch(q);
              }}
              style={{
                padding: "4px 10px",
                borderRadius: 999,
                border: "1px solid #475569",
                background: "#0f172a",
                color: "#cbd5e1",
                fontSize: 11,
                cursor: "pointer",
              }}
            >
              {q}
            </button>
          ))}
        </div>

        {searchResults.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: 13, margin: 0 }}>
            Nhập mô tả thiết bị, loại hóa chất hoặc khu vực để AI xếp hạng phòng tối phù hợp nhất.
          </p>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {searchResults.map((item) => (
              <div
                key={item.spaceId}
                style={{
                  background: "#0f172a",
                  border: "1px solid #334155",
                  borderRadius: 10,
                  padding: 14,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <strong>{item.name}</strong>
                  <span style={{ color: "#4ade80", fontSize: 12, fontWeight: 700 }}>
                    Độ khớp: {Math.round(item.similarityScore * 100)}%
                  </span>
                </div>
                <div style={{ color: "#fbbf24", fontSize: 13, margin: "4px 0" }}>
                  {Number(item.hourlyRate).toLocaleString("vi-VN")} đ/giờ •{" "}
                  {item.spaceType}
                </div>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>
                  {item.highlights.join(" • ")}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. Film Recipe RAG Assistant */}
      <section
        style={{
          background: "#1e293b",
          border: "1px solid #334155",
          borderRadius: 12,
          padding: 20,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ color: "#38bdf8", fontSize: 12, fontWeight: 700 }}>
            FILM RECIPE RAG ASSISTANT
          </span>
          {recipeSource && (
            <span style={{ fontSize: 11, color: "#94a3b8" }}>
              {recipeSource === "LIVE" ? "● AI Service Live" : "● Chế độ xem trước"}
            </span>
          )}
        </div>

        <h3 style={{ margin: "6px 0 12px" }}>
          Trợ lý Công thức Tráng phim Chuẩn hóa
        </h3>

        <form
          onSubmit={handleGenerateRecipe}
          style={{ display: "grid", gap: 10, marginBottom: 16 }}
        >
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <select
              value={filmStock}
              onChange={(e) => setFilmStock(e.target.value)}
              style={aiInputStyle}
            >
              <option value="Ilford HP5 Plus 400">
                Ilford HP5 Plus 400 (Đen trắng B&W)
              </option>
              <option value="Kodak Portra 400">
                Kodak Portra 400 (Phim màu C-41)
              </option>
              <option value="Cinestill 800T">
                Cinestill 800T (Tungsten C-41)
              </option>
            </select>

            <select
              value={pushPull}
              onChange={(e) => setPushPull(Number(e.target.value))}
              style={{ ...aiInputStyle, flex: "0 0 auto", color: "#fbbf24" }}
            >
              <option value={-1}>Pull -1 stop</option>
              <option value={0}>Box Speed (0 stop)</option>
              <option value={1}>Push +1 stop</option>
              <option value={2}>Push +2 stops</option>
            </select>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={developer}
              onChange={(e) => setDeveloper(e.target.value)}
              placeholder="Thuốc tráng tùy chọn (VD: Kodak D-76 1+1, Rodinal)..."
              style={aiInputStyle}
            />
            <button
              type="submit"
              disabled={loadingRecipe}
              style={{
                padding: "10px 16px",
                borderRadius: 8,
                border: "none",
                background: "#38bdf8",
                color: "#0f172a",
                fontWeight: 700,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {loadingRecipe ? "Đang tra cứu..." : "Lấy công thức"}
            </button>
          </div>
        </form>

        {recipe ? (
          <div
            style={{
              background: "#0f172a",
              border: "1px solid #334155",
              borderRadius: 10,
              padding: 14,
            }}
          >
            <div style={{ fontWeight: 700, color: "#38bdf8", marginBottom: 6 }}>
              {recipe.filmStock} • Thuốc: {recipe.developer} ({recipe.temperatureC}°C)
            </div>
            <ul
              style={{
                paddingLeft: 18,
                margin: "8px 0",
                fontSize: 13,
                lineHeight: 1.6,
                color: "#e2e8f0",
              }}
            >
              {recipe.steps.map((st) => (
                <li key={st.stage} style={{ marginBottom: 4 }}>
                  <strong>{st.stage}</strong> ({st.duration}): {st.notes}
                </li>
              ))}
            </ul>
            <div style={{ fontSize: 12, color: "#fbbf24", marginTop: 8 }}>
              Mẹo chuyên gia: {recipe.expertTip}
            </div>
          </div>
        ) : (
          <p style={{ color: "#94a3b8", fontSize: 13, margin: 0 }}>
            Chọn loại phim và mức Push/Pull để tra cứu thời gian tráng, nhiệt độ và quy trình từng bước.
          </p>
        )}
      </section>
    </div>
  );
}

const aiInputStyle = {
  flex: 1,
  padding: "9px 12px",
  borderRadius: 8,
  border: "1px solid #475569",
  background: "#0f172a",
  color: "#f8fafc",
  fontSize: 13,
};