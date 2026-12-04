import { pool } from "../config/db";
import { PackageComponentType } from "../domain/bookable.composite";

export interface ServicePackageRecord {
  id: string;
  provider_id: string;
  name: string;
  description: string | null;
  bundle_price: string;
  duration_hours: number;
  is_active: boolean;
  created_at: Date;
}

export interface ServicePackageItemRecord {
  id: string;
  package_id: string;
  component_type: PackageComponentType;
  component_id: string;
  quantity: number;
  created_at: Date;
}

export class PackageRepository {
  async ensureTableExists(): Promise<void> {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS catalog_booking.service_package_items (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        package_id UUID NOT NULL REFERENCES catalog_booking.service_packages(id) ON DELETE CASCADE,
        component_type VARCHAR(30) NOT NULL CHECK (component_type IN ('SPACE', 'EQUIPMENT', 'CONSUMABLE')),
        component_id UUID NOT NULL,
        quantity INT NOT NULL DEFAULT 1 CHECK (quantity > 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (package_id, component_type, component_id)
      );
    `);
  }

  async findPackages(providerId?: string): Promise<ServicePackageRecord[]> {
    const values: unknown[] = [];
    const whereParts = ["is_active = TRUE"];

    if (providerId) {
      values.push(providerId);
      whereParts.push(`provider_id = $${values.length}`);
    }

    const res = await pool.query<ServicePackageRecord>(
      `SELECT id, provider_id, name, description, bundle_price, duration_hours, is_active, created_at
       FROM catalog_booking.service_packages
       WHERE ${whereParts.join(" AND ")}
       ORDER BY created_at DESC`,
      values
    );
    return res.rows;
  }

  async findPackageById(id: string): Promise<ServicePackageRecord | null> {
    const res = await pool.query<ServicePackageRecord>(
      `SELECT id, provider_id, name, description, bundle_price, duration_hours, is_active, created_at
       FROM catalog_booking.service_packages
       WHERE id = $1`,
      [id]
    );
    return res.rows[0] || null;
  }

  async findItemsByPackageId(packageId: string): Promise<ServicePackageItemRecord[]> {
    const res = await pool.query<ServicePackageItemRecord>(
      `SELECT id, package_id, component_type, component_id, quantity, created_at
       FROM catalog_booking.service_package_items
       WHERE package_id = $1
       ORDER BY created_at ASC`,
      [packageId]
    );
    return res.rows;
  }

  async findItemsByPackageIds(packageIds: string[]): Promise<ServicePackageItemRecord[]> {
    if (packageIds.length === 0) return [];
    const res = await pool.query<ServicePackageItemRecord>(
      `SELECT id, package_id, component_type, component_id, quantity, created_at
       FROM catalog_booking.service_package_items
       WHERE package_id = ANY($1::uuid[])
       ORDER BY created_at ASC`,
      [packageIds]
    );
    return res.rows;
  }

  async createPackageWithItems(params: {
    providerId: string;
    name: string;
    description?: string;
    bundlePrice: number;
    durationHours: number;
    items: Array<{
      componentType: PackageComponentType;
      componentId: string;
      quantity: number;
    }>;
  }): Promise<{ pkg: ServicePackageRecord; items: ServicePackageItemRecord[] }> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const pkgRes = await client.query<ServicePackageRecord>(
        `INSERT INTO catalog_booking.service_packages (
           provider_id, name, description, bundle_price, duration_hours
         )
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, provider_id, name, description, bundle_price, duration_hours, is_active, created_at`,
        [
          params.providerId,
          params.name,
          params.description || null,
          params.bundlePrice,
          params.durationHours,
        ]
      );
      const pkg = pkgRes.rows[0];

      const insertedItems: ServicePackageItemRecord[] = [];
      for (const item of params.items) {
        const itemRes = await client.query<ServicePackageItemRecord>(
          `INSERT INTO catalog_booking.service_package_items (
             package_id, component_type, component_id, quantity
           )
           VALUES ($1, $2, $3, $4)
           RETURNING id, package_id, component_type, component_id, quantity, created_at`,
          [pkg.id, item.componentType, item.componentId, item.quantity]
        );
        insertedItems.push(itemRes.rows[0]);
      }

      await client.query("COMMIT");
      return { pkg, items: insertedItems };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async softDeletePackage(id: string): Promise<boolean> {
    const res = await pool.query(
      `UPDATE catalog_booking.service_packages
       SET is_active = FALSE
       WHERE id = $1`,
      [id]
    );
    return (res.rowCount || 0) > 0;
  }

  async hasSpaceOverlap(spaceId: string, startTime: Date, endTime: Date): Promise<boolean> {
    const res = await pool.query(
      `SELECT 1
       FROM catalog_booking.bookings
       WHERE space_id = $1
         AND status IN ('PENDING_PAYMENT', 'CONFIRMED', 'CHECKED_IN')
         AND time_slot && tstzrange($2::timestamptz, $3::timestamptz, '[)')
       LIMIT 1`,
      [spaceId, startTime.toISOString(), endTime.toISOString()]
    );
    return res.rows.length > 0;
  }

  async hasEquipmentOverlap(
    equipmentId: string,
    startTime: Date,
    endTime: Date
  ): Promise<boolean> {
    const res = await pool.query(
      `SELECT 1
       FROM catalog_booking.booking_equipment_items
       WHERE equipment_id = $1
         AND is_active = TRUE
         AND time_slot && tstzrange($2::timestamptz, $3::timestamptz, '[)')
       LIMIT 1`,
      [equipmentId, startTime.toISOString(), endTime.toISOString()]
    );
    return res.rows.length > 0;
  }
}