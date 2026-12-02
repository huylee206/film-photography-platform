import { FormEvent, useEffect, useState } from "react";
import { authApi, AuthUser, UserRole } from "../services/authApi";

const ACCESS_KEY = "fpdp_access_token";
const REFRESH_KEY = "fpdp_refresh_token";

const ROLE_COLORS: Record<UserRole, { bg: string; text: string }> = {
  CUSTOMER: { bg: "#1e3a8a", text: "#bfdbfe" },
  PROVIDER: { bg: "#065f46", text: "#a7f3d0" },
  EXPERT: { bg: "#581c87", text: "#e9d5ff" },
  ADMIN: { bg: "#7f1d1d", text: "#fecaca" },
};

interface AuthPanelProps {
  onAuthChange?: (state: { user: AuthUser | null; accessToken: string }) => void;
}

export function AuthPanel({ onAuthChange }: AuthPanelProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string>("");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<Exclude<UserRole, "ADMIN">>("CUSTOMER");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rbacMessage, setRbacMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const savedAccess = localStorage.getItem(ACCESS_KEY);
    if (!savedAccess) return;

    authApi
      .getMe(savedAccess)
      .then((res) => {
        setUser(res.user);
        setAccessToken(savedAccess);
        onAuthChange?.({ user: res.user, accessToken: savedAccess });
      })
      .catch(() => {
        localStorage.removeItem(ACCESS_KEY);
        localStorage.removeItem(REFRESH_KEY);
        onAuthChange?.({ user: null, accessToken: "" });
      });
  }, [onAuthChange]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setRbacMessage(null);
    setLoading(true);

    try {
      const res =
        mode === "register"
          ? await authApi.register({ email, password, fullName, role })
          : await authApi.login({ email, password });

      localStorage.setItem(ACCESS_KEY, res.accessToken);
      localStorage.setItem(REFRESH_KEY, res.refreshToken);
      setAccessToken(res.accessToken);
      setUser(res.user);
      onAuthChange?.({ user: res.user, accessToken: res.accessToken });
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đăng nhập thất bại");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    if (refreshToken) {
      await authApi.logout(refreshToken).catch(() => {});
    }
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
    setUser(null);
    setAccessToken("");
    setRbacMessage(null);
    onAuthChange?.({ user: null, accessToken: "" });
  }

  async function handleTestProvider() {
    setRbacMessage(null);
    try {
      const res = await authApi.checkProviderZone(accessToken);
      setRbacMessage({ ok: true, text: `200 OK — ${res.message} (Role: ${res.role})` });
    } catch (err) {
      setRbacMessage({
        ok: false,
        text: `403 Forbidden — ${err instanceof Error ? err.message : "Bị từ chối"}`,
      });
    }
  }

  async function handleTestAdmin() {
    setRbacMessage(null);
    try {
      const res = await authApi.listUsersAdmin(accessToken);
      setRbacMessage({
        ok: true,
        text: `200 OK — Truy cập Admin thành công (Tổng ${res.total} tài khoản trong DB)`,
      });
    } catch (err) {
      setRbacMessage({
        ok: false,
        text: `403 Forbidden — ${err instanceof Error ? err.message : "Bị từ chối"}`,
      });
    }
  }

  if (user) {
    const badge = ROLE_COLORS[user.role];
    return (
      <section
        style={{
          background: "#1e293b",
          border: "1px solid #334155",
          borderRadius: 12,
          padding: 20,
          marginBottom: 24,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <strong style={{ fontSize: 17 }}>{user.fullName}</strong>
              <span
                style={{
                  background: badge.bg,
                  color: badge.text,
                  padding: "3px 10px",
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                {user.role}
              </span>
            </div>
            <div style={{ color: "#94a3b8", fontSize: 13, marginTop: 4 }}>
              {user.email} • Đã xác thực qua JWT (`identity-service`)
            </div>
          </div>

          <button
            onClick={handleLogout}
            style={{
              padding: "8px 14px",
              borderRadius: 8,
              border: "1px solid #ef4444",
              background: "transparent",
              color: "#fca5a5",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Đăng xuất
          </button>
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
          <button
            onClick={handleTestProvider}
            style={{
              padding: "7px 14px",
              borderRadius: 8,
              border: "1px solid #475569",
              background: "#0f172a",
              color: "#e2e8f0",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Kiểm tra quyền PROVIDER / ADMIN
          </button>
          <button
            onClick={handleTestAdmin}
            style={{
              padding: "7px 14px",
              borderRadius: 8,
              border: "1px solid #475569",
              background: "#0f172a",
              color: "#e2e8f0",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Kiểm tra quyền ADMIN (/api/v1/users)
          </button>
        </div>

        {rbacMessage && (
          <div
            style={{
              marginTop: 12,
              padding: "10px 14px",
              borderRadius: 8,
              fontSize: 13,
              background: rbacMessage.ok ? "#064e3b" : "#450a0a",
              border: `1px solid ${rbacMessage.ok ? "#10b981" : "#ef4444"}`,
              color: rbacMessage.ok ? "#a7f3d0" : "#fecaca",
            }}
          >
            {rbacMessage.text}
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      style={{
        background: "#1e293b",
        border: "1px solid #334155",
        borderRadius: 12,
        padding: 20,
        marginBottom: 24,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div>
          <strong style={{ fontSize: 16 }}>Xác thực tài khoản & Phân quyền (FPDP-11)</strong>
          <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 2 }}>
            Đăng nhập vai trò `PROVIDER` để mở bảng quản lý Không gian, Thiết bị & Vật tư
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            style={{
              padding: "6px 14px",
              borderRadius: 8,
              border: "1px solid #475569",
              background: mode === "login" ? "#f59e0b" : "#0f172a",
              color: mode === "login" ? "#0f172a" : "#f8fafc",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            style={{
              padding: "6px 14px",
              borderRadius: 8,
              border: "1px solid #475569",
              background: mode === "register" ? "#f59e0b" : "#0f172a",
              color: mode === "register" ? "#0f172a" : "#f8fafc",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Đăng ký
          </button>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}
      >
        {mode === "register" && (
          <input
            type="text"
            required
            placeholder="Họ và tên"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            style={inputStyle}
          />
        )}

        <input
          type="email"
          required
          placeholder="Email (VD: lab.owner@fpdp.vn)"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          style={inputStyle}
        />

        <input
          type="password"
          required
          minLength={8}
          placeholder="Mật khẩu (>= 8 ký tự)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          style={inputStyle}
        />

        {mode === "register" && (
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as Exclude<UserRole, "ADMIN">)}
            style={inputStyle}
          >
            <option value="CUSTOMER">CUSTOMER (Nhiếp ảnh gia)</option>
            <option value="PROVIDER">PROVIDER (Chủ Lab / Studio)</option>
            <option value="EXPERT">EXPERT (Chuyên gia Phim)</option>
          </select>
        )}

        <button
          type="submit"
          disabled={loading}
          style={{
            padding: "10px 16px",
            borderRadius: 8,
            border: "none",
            background: "#38bdf8",
            color: "#0f172a",
            fontWeight: 700,
            cursor: loading ? "wait" : "pointer",
          }}
        >
          {loading ? "Đang xử lý..." : mode === "register" ? "Tạo tài khoản" : "Đăng nhập JWT"}
        </button>

        <a
          href={authApi.googleLoginUrl}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "10px 14px",
            borderRadius: 8,
            border: "1px solid #475569",
            color: "#e2e8f0",
            textDecoration: "none",
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          Google OAuth 2.0
        </a>
      </form>

      {error && (
        <div
          style={{
            marginTop: 12,
            padding: "8px 12px",
            borderRadius: 8,
            background: "#450a0a",
            border: "1px solid #ef4444",
            color: "#fecaca",
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}
    </section>
  );
}

const inputStyle = {
  padding: "10px 12px",
  borderRadius: 8,
  border: "1px solid #475569",
  background: "#0f172a",
  color: "#f8fafc",
  fontSize: 14,
};