export interface PaymentItem {
  id: string;
  bookingId: string;
  provider: string;
  transactionRef: string;
  amount: number;
  status: string;
  paidAt: string | null;
  createdAt: string;
}

export interface CreateVNPayResponse {
  strategy: string;
  payment: PaymentItem;
  paymentUrl: string;
}

export interface SimulateVNPayResponse {
  alreadyProcessed: boolean;
  payment: PaymentItem;
  bookingStatus: string;
  qrToken?: string;
  eventsPublished: string[];
}

export interface ServiceSessionItem {
  id: string;
  bookingId: string;
  qrToken: string;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  staffNotes: string | null;
  bookingStatus: string;
  customerId?: string;
  spaceId?: string;
  spaceName?: string;
  startTime?: string;
  endTime?: string;
  createdAt: string;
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

export const paymentSessionApi = {
  createVNPayUrl(accessToken: string, bookingId: string) {
    return apiRequest<{ data: CreateVNPayResponse }>("/payments/vnpay-create", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ bookingId }),
    });
  },

  simulateVNPayCallback(
    accessToken: string,
    transactionRef: string,
    responseCode: "00" | "24" = "00"
  ) {
    return apiRequest<{ message: string; data: SimulateVNPayResponse }>(
      "/payments/vnpay-sandbox-simulate",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ transactionRef, responseCode }),
      }
    );
  },

  listSessions(accessToken: string, scope: "customer" | "provider" | "all" = "customer") {
    const query = scope !== "customer" ? `?scope=${scope}` : "";
    return apiRequest<{ data: ServiceSessionItem[]; total: number }>(`/sessions${query}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  },

  checkIn(accessToken: string, qrToken: string) {
    return apiRequest<{
      message: string;
      data: { session: ServiceSessionItem; eventPublished: boolean };
    }>("/sessions/check-in", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ qrToken }),
    });
  },

  checkOut(accessToken: string, qrToken: string, staffNotes?: string) {
    return apiRequest<{
      message: string;
      data: { session: ServiceSessionItem; eventsPublished: string[] };
    }>("/sessions/check-out", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        qrToken,
        staffNotes: staffNotes?.trim() ? staffNotes.trim() : undefined,
      }),
    });
  },
};