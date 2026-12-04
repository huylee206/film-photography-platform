export type UserRole = "CUSTOMER" | "PROVIDER" | "EXPERT" | "ADMIN";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string | null;
  phone?: string | null;
  role: UserRole;
  isVerified: boolean;
}

export interface AuthResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api/v1";

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Lỗi HTTP ${res.status}`);
  }
  return data as T;
}

export const authApi = {
  googleLoginUrl: `${API_BASE_URL}/auth/google`,

  register(payload: {
    email: string;
    password: string;
    fullName: string;
    role: Exclude<UserRole, "ADMIN">;
  }) {
    return apiRequest<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  login(payload: { email: string; password: string }) {
    return apiRequest<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getMe(accessToken: string) {
    return apiRequest<{ user: AuthUser }>("/users/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  },

  logout(refreshToken: string) {
    return apiRequest<{ message: string }>("/auth/logout", {
      method: "POST",
      body: JSON.stringify({ refreshToken }),
    });
  },

  checkProviderZone(accessToken: string) {
    return apiRequest<{ message: string; role: UserRole }>("/users/provider-zone", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  },

  listUsersAdmin(accessToken: string) {
    return apiRequest<{ data: Array<{ id: string; email: string; role: UserRole }>; total: number }>(
      "/users",
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
  },
};