export type SpaceType = "DARKROOM" | "ANALOG_STUDIO" | "HYBRID_LAB";

export interface ReusableEquipment {
  id: string;
  spaceId: string | null;
  name: string;
  category: string;
  serialNumber: string | null;
  hourlyRentalFee: number;
  conditionStatus: string;
}

export interface CreativeSpace {
  id: string;
  providerId: string;
  name: string;
  spaceType: SpaceType;
  description: string | null;
  address: string;
  hourlyRate: number;
  capacity: number;
  dimensions: string | null;
  lightingSpec: string | null;
  ventilationSpec: string | null;
  isActive: boolean;
}

export interface CreativeSpaceDetail extends CreativeSpace {
  equipment: ReusableEquipment[];
}

export interface ConsumableMaterial {
  id: string;
  providerId: string;
  name: string;
  materialType: string;
  unit: string;
  unitPrice: number;
  stockQuantity: number;
  isLowStock: boolean;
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

export const catalogApi = {
  listSpaces(params: {
    type?: string;
    q?: string;
    maxPrice?: string;
    minCapacity?: string;
  }) {
    const query = new URLSearchParams();
    if (params.type && params.type !== "ALL") query.set("type", params.type);
    if (params.q && params.q.trim()) query.set("q", params.q.trim());
    if (params.maxPrice && params.maxPrice.trim()) query.set("maxPrice", params.maxPrice.trim());
    if (params.minCapacity && params.minCapacity.trim()) {
      query.set("minCapacity", params.minCapacity.trim());
    }
    const qs = query.toString();
    return apiRequest<{ source: string; data: CreativeSpace[]; total: number }>(
      `/spaces${qs ? `?${qs}` : ""}`
    );
  },

  getSpaceDetail(id: string) {
    return apiRequest<{ data: CreativeSpaceDetail }>(`/spaces/${id}`);
  },

  createSpace(
    accessToken: string,
    payload: {
      name: string;
      spaceType: SpaceType;
      address: string;
      hourlyRate: number;
      capacity: number;
      dimensions?: string;
      lightingSpec?: string;
      ventilationSpec?: string;
      description?: string;
    }
  ) {
    return apiRequest<{ data: CreativeSpace }>("/spaces", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    });
  },

  deleteSpace(accessToken: string, id: string) {
    return apiRequest<{ message: string }>(`/spaces/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  },

  createEquipment(
    accessToken: string,
    payload: {
      spaceId: string;
      name: string;
      category: string;
      serialNumber?: string;
      hourlyRentalFee: number;
      conditionStatus: "GOOD" | "MAINTENANCE" | "RETIRED";
    }
  ) {
    return apiRequest<{ data: ReusableEquipment }>("/resources/equipment", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    });
  },

  listConsumables() {
    return apiRequest<{ data: ConsumableMaterial[]; total: number }>("/resources/consumables");
  },

  createConsumable(
    accessToken: string,
    payload: {
      name: string;
      materialType: string;
      unit: string;
      unitPrice: number;
      stockQuantity: number;
    }
  ) {
    return apiRequest<{ data: ConsumableMaterial }>("/resources/consumables", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    });
  },
};