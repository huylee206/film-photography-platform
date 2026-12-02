import { Request } from "express";

export type UserRole = "CUSTOMER" | "PROVIDER" | "EXPERT" | "ADMIN";
export type SpaceType = "DARKROOM" | "ANALOG_STUDIO" | "HYBRID_LAB";

export interface AuthUserPayload {
  sub: string;
  email: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUserPayload;
}

export interface CreativeSpaceRecord {
  id: string;
  provider_id: string;
  name: string;
  space_type: SpaceType;
  description: string | null;
  address: string;
  hourly_rate: string;
  capacity: number;
  dimensions: string | null;
  lighting_spec: string | null;
  ventilation_spec: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface ReusableEquipmentRecord {
  id: string;
  space_id: string | null;
  name: string;
  category: string;
  serial_number: string | null;
  hourly_rental_fee: string;
  condition_status: string;
  created_at: Date;
}

export interface ConsumableMaterialRecord {
  id: string;
  provider_id: string;
  name: string;
  material_type: string;
  unit: string;
  unit_price: string;
  stock_quantity: number;
  created_at: Date;
}

export interface SpaceFilter {
  type?: SpaceType;
  q?: string;
  minPrice?: number;
  maxPrice?: number;
  minCapacity?: number;
  providerId?: string;
  includeInactive?: boolean;
}