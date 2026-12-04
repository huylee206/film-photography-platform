import { ReusableEquipment } from "./catalogApi";

export type BookingStatus =
  | "PENDING_PAYMENT"
  | "CONFIRMED"
  | "CHECKED_IN"
  | "COMPLETED"
  | "CANCELLED";

export type PackageComponentType = "SPACE" | "EQUIPMENT" | "CONSUMABLE";

export interface PackageComponentBreakdown {
  componentId: string;
  componentType: PackageComponentType;
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface ServicePackageItem {
  id: string;
  providerId: string;
  name: string;
  description: string | null;
  durationHours: number;
  originalPrice: number;
  bundlePrice: number;
  savings: number;
  isActive: boolean;
  components: PackageComponentBreakdown[];
}

export interface PackageQuoteResult {
  packageId: string;
  packageName: string;
  hours: number;
  originalTotal: number;
  bundleTotal: number;
  savings: number;
  currency: string;
  availability: {
    available: boolean;
    reason?: string;
    children?: Array<{
      componentId: string;
      componentType: string;
      name: string;
      available: boolean;
      reason?: string;
    }>;
  };
}

export interface BookingRecord {
  id: string;
  customerId: string;
  spaceId: string;
  spaceName?: string;
  packageId: string | null;
  startTime: string;
  endTime: string;
  totalAmount: number;
  status: BookingStatus;
  allowedNextStatuses: BookingStatus[];
  createdAt: string;
  equipmentItems: Array<{
    id: string;
    equipmentId: string;
    equipmentName?: string;
    fee: number;
    isActive: boolean;
  }>;
  consumableItems: Array<{
    id: string;
    consumableId: string;
    consumableName?: string;
    quantity: number;
    unitPrice: number;
    isRestored: boolean;
  }>;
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

export const bookingApi = {
  listAllEquipment() {
    return apiRequest<{ equipment: ReusableEquipment[] }>("/resources");
  },

  listPackages() {
    return apiRequest<{ pattern: string; data: ServicePackageItem[]; total: number }>("/packages");
  },

  createPackage(
    accessToken: string,
    payload: {
      name: string;
      description?: string;
      durationHours: number;
      discountRate: number;
      items: Array<{
        componentType: PackageComponentType;
        componentId: string;
        quantity: number;
      }>;
    }
  ) {
    return apiRequest<{ data: ServicePackageItem }>("/packages", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    });
  },

  quotePackage(packageId: string, startTime: string, endTime: string) {
    return apiRequest<{ data: PackageQuoteResult }>(`/packages/${packageId}/quote`, {
      method: "POST",
      body: JSON.stringify({ startTime, endTime }),
    });
  },

  createBooking(
    accessToken: string,
    payload: {
      spaceId?: string;
      packageId?: string;
      startTime: string;
      endTime: string;
      equipmentIds?: string[];
      consumables?: Array<{ consumableId: string; quantity: number }>;
    }
  ) {
    return apiRequest<{ concurrencyControl: string; data: BookingRecord }>("/bookings", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    });
  },

  listBookings(accessToken: string, scope?: "customer" | "provider" | "all") {
    const query = scope && scope !== "customer" ? `?scope=${scope}` : "";
    return apiRequest<{ data: BookingRecord[]; total: number }>(`/bookings${query}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  },

  cancelBooking(accessToken: string, bookingId: string) {
    return apiRequest<{ message: string; data: BookingRecord }>(`/bookings/${bookingId}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  },

  transitionStatus(accessToken: string, bookingId: string, status: BookingStatus) {
    return apiRequest<{ data: BookingRecord }>(`/bookings/${bookingId}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ status }),
    });
  },
};