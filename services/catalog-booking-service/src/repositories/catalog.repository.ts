import { pool } from "../config/db";
import {
  ConsumableMaterialRecord,
  CreativeSpaceRecord,
  ReusableEquipmentRecord,
  SpaceFilter,
  SpaceType,
} from "../types/catalog.types";

export class CatalogRepository {
  // ==================== CREATIVE SPACES ====================
  async findSpaces(filter: SpaceFilter): Promise<CreativeSpaceRecord[]> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (!filter.includeInactive) {
      conditions.push("is_active = TRUE");
    }
    if (filter.type) {
      values.push(filter.type);
      conditions.push(`space_type = $${values.length}`);
    }
    if (filter.providerId) {
      values.push(filter.providerId);
      conditions.push(`provider_id = $${values.length}`);
    }
    if (filter.minPrice !== undefined) {
      values.push(filter.minPrice);
      conditions.push(`hourly_rate >= $${values.length}`);
    }
    if (filter.maxPrice !== undefined) {
      values.push(filter.maxPrice);
      conditions.push(`hourly_rate <= $${values.length}`);
    }
    if (filter.minCapacity !== undefined) {
      values.push(filter.minCapacity);
      conditions.push(`capacity >= $${values.length}`);
    }
    if (filter.q) {
      values.push(`%${filter.q}%`);
      const idx = values.length;
      conditions.push(
        `(name ILIKE $${idx} OR address ILIKE $${idx} OR COALESCE(description, '') ILIKE $${idx} OR COALESCE(lighting_spec, '') ILIKE $${idx})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const res = await pool.query<CreativeSpaceRecord>(
      `SELECT id, provider_id, name, space_type, description, address, hourly_rate,
              capacity, dimensions, lighting_spec, ventilation_spec, is_active,
              created_at, updated_at
       FROM catalog_booking.creative_spaces
       ${whereClause}
       ORDER BY created_at DESC`,
      values
    );
    return res.rows;
  }

  async findSpaceById(id: string): Promise<CreativeSpaceRecord | null> {
    const res = await pool.query<CreativeSpaceRecord>(
      `SELECT id, provider_id, name, space_type, description, address, hourly_rate,
              capacity, dimensions, lighting_spec, ventilation_spec, is_active,
              created_at, updated_at
       FROM catalog_booking.creative_spaces
       WHERE id = $1`,
      [id]
    );
    return res.rows[0] || null;
  }

  async createSpace(params: {
    providerId: string;
    name: string;
    spaceType: SpaceType;
    description?: string;
    address: string;
    hourlyRate: number;
    capacity: number;
    dimensions?: string;
    lightingSpec?: string;
    ventilationSpec?: string;
  }): Promise<CreativeSpaceRecord> {
    const res = await pool.query<CreativeSpaceRecord>(
      `INSERT INTO catalog_booking.creative_spaces (
         provider_id, name, space_type, description, address,
         hourly_rate, capacity, dimensions, lighting_spec, ventilation_spec
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, provider_id, name, space_type, description, address, hourly_rate,
                 capacity, dimensions, lighting_spec, ventilation_spec, is_active,
                 created_at, updated_at`,
      [
        params.providerId,
        params.name,
        params.spaceType,
        params.description || null,
        params.address,
        params.hourlyRate,
        params.capacity,
        params.dimensions || null,
        params.lightingSpec || null,
        params.ventilationSpec || null,
      ]
    );
    return res.rows[0];
  }

  async updateSpace(
    id: string,
    patch: Partial<{
      name: string;
      spaceType: SpaceType;
      description: string;
      address: string;
      hourlyRate: number;
      capacity: number;
      dimensions: string;
      lightingSpec: string;
      ventilationSpec: string;
      isActive: boolean;
    }>
  ): Promise<CreativeSpaceRecord | null> {
    const columnMap: Record<string, string> = {
      name: "name",
      spaceType: "space_type",
      description: "description",
      address: "address",
      hourlyRate: "hourly_rate",
      capacity: "capacity",
      dimensions: "dimensions",
      lightingSpec: "lighting_spec",
      ventilationSpec: "ventilation_spec",
      isActive: "is_active",
    };

    const sets: string[] = [];
    const values: unknown[] = [];

    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined && columnMap[key]) {
        values.push(value);
        sets.push(`${columnMap[key]} = $${values.length}`);
      }
    }

    if (sets.length === 0) {
      return this.findSpaceById(id);
    }

    sets.push("updated_at = NOW()");
    values.push(id);

    const res = await pool.query<CreativeSpaceRecord>(
      `UPDATE catalog_booking.creative_spaces
       SET ${sets.join(", ")}
       WHERE id = $${values.length}
       RETURNING id, provider_id, name, space_type, description, address, hourly_rate,
                 capacity, dimensions, lighting_spec, ventilation_spec, is_active,
                 created_at, updated_at`,
      values
    );
    return res.rows[0] || null;
  }

  async softDeleteSpace(id: string): Promise<boolean> {
    const res = await pool.query(
      `UPDATE catalog_booking.creative_spaces
       SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1`,
      [id]
    );
    return (res.rowCount || 0) > 0;
  }

  // ==================== REUSABLE EQUIPMENT ====================
  async findEquipment(filter: {
    spaceId?: string;
    category?: string;
    conditionStatus?: string;
  }): Promise<ReusableEquipmentRecord[]> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (filter.spaceId) {
      values.push(filter.spaceId);
      conditions.push(`space_id = $${values.length}`);
    }
    if (filter.category) {
      values.push(filter.category);
      conditions.push(`category = $${values.length}`);
    }
    if (filter.conditionStatus) {
      values.push(filter.conditionStatus);
      conditions.push(`condition_status = $${values.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const res = await pool.query<ReusableEquipmentRecord>(
      `SELECT id, space_id, name, category, serial_number, hourly_rental_fee,
              condition_status, created_at
       FROM catalog_booking.reusable_equipment
       ${whereClause}
       ORDER BY created_at DESC`,
      values
    );
    return res.rows;
  }

  async findEquipmentById(id: string): Promise<ReusableEquipmentRecord | null> {
    const res = await pool.query<ReusableEquipmentRecord>(
      `SELECT id, space_id, name, category, serial_number, hourly_rental_fee,
              condition_status, created_at
       FROM catalog_booking.reusable_equipment
       WHERE id = $1`,
      [id]
    );
    return res.rows[0] || null;
  }

  async createEquipment(params: {
    spaceId: string;
    name: string;
    category: string;
    serialNumber?: string;
    hourlyRentalFee: number;
    conditionStatus: string;
  }): Promise<ReusableEquipmentRecord> {
    const res = await pool.query<ReusableEquipmentRecord>(
      `INSERT INTO catalog_booking.reusable_equipment (
         space_id, name, category, serial_number, hourly_rental_fee, condition_status
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, space_id, name, category, serial_number, hourly_rental_fee,
                 condition_status, created_at`,
      [
        params.spaceId,
        params.name,
        params.category,
        params.serialNumber || null,
        params.hourlyRentalFee,
        params.conditionStatus,
      ]
    );
    return res.rows[0];
  }

  async updateEquipment(
    id: string,
    patch: Partial<{
      name: string;
      category: string;
      serialNumber: string;
      hourlyRentalFee: number;
      conditionStatus: string;
    }>
  ): Promise<ReusableEquipmentRecord | null> {
    const columnMap: Record<string, string> = {
      name: "name",
      category: "category",
      serialNumber: "serial_number",
      hourlyRentalFee: "hourly_rental_fee",
      conditionStatus: "condition_status",
    };

    const sets: string[] = [];
    const values: unknown[] = [];

    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined && columnMap[key]) {
        values.push(value);
        sets.push(`${columnMap[key]} = $${values.length}`);
      }
    }

    if (sets.length === 0) {
      return this.findEquipmentById(id);
    }

    values.push(id);
    const res = await pool.query<ReusableEquipmentRecord>(
      `UPDATE catalog_booking.reusable_equipment
       SET ${sets.join(", ")}
       WHERE id = $${values.length}
       RETURNING id, space_id, name, category, serial_number, hourly_rental_fee,
                 condition_status, created_at`,
      values
    );
    return res.rows[0] || null;
  }

  async deleteEquipment(id: string): Promise<boolean> {
    const res = await pool.query(
      `DELETE FROM catalog_booking.reusable_equipment WHERE id = $1`,
      [id]
    );
    return (res.rowCount || 0) > 0;
  }

  // ==================== CONSUMABLE MATERIALS ====================
  async findConsumables(filter: {
    providerId?: string;
    materialType?: string;
    inStockOnly?: boolean;
  }): Promise<ConsumableMaterialRecord[]> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (filter.providerId) {
      values.push(filter.providerId);
      conditions.push(`provider_id = $${values.length}`);
    }
    if (filter.materialType) {
      values.push(filter.materialType);
      conditions.push(`material_type = $${values.length}`);
    }
    if (filter.inStockOnly) {
      conditions.push("stock_quantity > 0");
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const res = await pool.query<ConsumableMaterialRecord>(
      `SELECT id, provider_id, name, material_type, unit, unit_price,
              stock_quantity, created_at
       FROM catalog_booking.consumable_materials
       ${whereClause}
       ORDER BY created_at DESC`,
      values
    );
    return res.rows;
  }

  async findConsumableById(id: string): Promise<ConsumableMaterialRecord | null> {
    const res = await pool.query<ConsumableMaterialRecord>(
      `SELECT id, provider_id, name, material_type, unit, unit_price,
              stock_quantity, created_at
       FROM catalog_booking.consumable_materials
       WHERE id = $1`,
      [id]
    );
    return res.rows[0] || null;
  }

  async createConsumable(params: {
    providerId: string;
    name: string;
    materialType: string;
    unit: string;
    unitPrice: number;
    stockQuantity: number;
  }): Promise<ConsumableMaterialRecord> {
    const res = await pool.query<ConsumableMaterialRecord>(
      `INSERT INTO catalog_booking.consumable_materials (
         provider_id, name, material_type, unit, unit_price, stock_quantity
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, provider_id, name, material_type, unit, unit_price,
                 stock_quantity, created_at`,
      [
        params.providerId,
        params.name,
        params.materialType,
        params.unit,
        params.unitPrice,
        params.stockQuantity,
      ]
    );
    return res.rows[0];
  }

  async updateConsumable(
    id: string,
    patch: Partial<{
      name: string;
      materialType: string;
      unit: string;
      unitPrice: number;
      stockQuantity: number;
    }>
  ): Promise<ConsumableMaterialRecord | null> {
    const columnMap: Record<string, string> = {
      name: "name",
      materialType: "material_type",
      unit: "unit",
      unitPrice: "unit_price",
      stockQuantity: "stock_quantity",
    };

    const sets: string[] = [];
    const values: unknown[] = [];

    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined && columnMap[key]) {
        values.push(value);
        sets.push(`${columnMap[key]} = $${values.length}`);
      }
    }

    if (sets.length === 0) {
      return this.findConsumableById(id);
    }

    values.push(id);
    const res = await pool.query<ConsumableMaterialRecord>(
      `UPDATE catalog_booking.consumable_materials
       SET ${sets.join(", ")}
       WHERE id = $${values.length}
       RETURNING id, provider_id, name, material_type, unit, unit_price,
                 stock_quantity, created_at`,
      values
    );
    return res.rows[0] || null;
  }

  async deleteConsumable(id: string): Promise<boolean> {
    const res = await pool.query(
      `DELETE FROM catalog_booking.consumable_materials WHERE id = $1`,
      [id]
    );
    return (res.rowCount || 0) > 0;
  }
}