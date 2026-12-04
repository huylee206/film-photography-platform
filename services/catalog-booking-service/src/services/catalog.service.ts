import { CatalogRepository } from "../repositories/catalog.repository";
import {
  AuthUserPayload,
  ConsumableMaterialRecord,
  CreativeSpaceRecord,
  ReusableEquipmentRecord,
  SpaceFilter,
  SpaceType,
} from "../types/catalog.types";

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
  }
}

export class CatalogService {
  constructor(private readonly repo: CatalogRepository) {}

  private mapSpace(row: CreativeSpaceRecord) {
    return {
      id: row.id,
      providerId: row.provider_id,
      name: row.name,
      spaceType: row.space_type,
      description: row.description,
      address: row.address,
      hourlyRate: Number(row.hourly_rate),
      capacity: row.capacity,
      dimensions: row.dimensions,
      lightingSpec: row.lighting_spec,
      ventilationSpec: row.ventilation_spec,
      isActive: row.is_active,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapEquipment(row: ReusableEquipmentRecord) {
    return {
      id: row.id,
      spaceId: row.space_id,
      name: row.name,
      category: row.category,
      serialNumber: row.serial_number,
      hourlyRentalFee: Number(row.hourly_rental_fee),
      conditionStatus: row.condition_status,
      createdAt: row.created_at,
    };
  }

  private mapConsumable(row: ConsumableMaterialRecord) {
    return {
      id: row.id,
      providerId: row.provider_id,
      name: row.name,
      materialType: row.material_type,
      unit: row.unit,
      unitPrice: Number(row.unit_price),
      stockQuantity: row.stock_quantity,
      isLowStock: row.stock_quantity <= 5,
      createdAt: row.created_at,
    };
  }

  private assertOwnerOrAdmin(ownerId: string, actor: AuthUserPayload): void {
    if (actor.role !== "ADMIN" && ownerId !== actor.sub) {
      throw new AppError(403, "Bạn chỉ có quyền chỉnh sửa tài nguyên thuộc sở hữu của mình");
    }
  }

  // ==================== CREATIVE SPACES ====================
  async listSpaces(filter: SpaceFilter) {
    const rows = await this.repo.findSpaces(filter);
    return rows.map((r) => this.mapSpace(r));
  }

  async getSpaceDetail(id: string) {
    const space = await this.repo.findSpaceById(id);
    if (!space) {
      throw new AppError(404, "Không tìm thấy không gian sáng tạo");
    }
    const equipment = await this.repo.findEquipment({ spaceId: space.id });
    return {
      ...this.mapSpace(space),
      equipment: equipment.map((e) => this.mapEquipment(e)),
    };
  }

  async createSpace(
    actor: AuthUserPayload,
    input: {
      name: string;
      spaceType: SpaceType;
      description?: string;
      address: string;
      hourlyRate: number;
      capacity: number;
      dimensions?: string;
      lightingSpec?: string;
      ventilationSpec?: string;
    }
  ) {
    const created = await this.repo.createSpace({
      providerId: actor.sub,
      ...input,
    });
    return this.mapSpace(created);
  }

  async updateSpace(
    actor: AuthUserPayload,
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
  ) {
    const existing = await this.repo.findSpaceById(id);
    if (!existing) {
      throw new AppError(404, "Không tìm thấy không gian sáng tạo");
    }
    this.assertOwnerOrAdmin(existing.provider_id, actor);

    const updated = await this.repo.updateSpace(id, patch);
    if (!updated) {
      throw new AppError(404, "Không tìm thấy không gian sáng tạo");
    }
    return this.mapSpace(updated);
  }

  async deleteSpace(actor: AuthUserPayload, id: string): Promise<void> {
    const existing = await this.repo.findSpaceById(id);
    if (!existing) {
      throw new AppError(404, "Không tìm thấy không gian sáng tạo");
    }
    this.assertOwnerOrAdmin(existing.provider_id, actor);
    await this.repo.softDeleteSpace(id);
  }

  // ==================== REUSABLE EQUIPMENT ====================
  async listEquipment(filter: { spaceId?: string; category?: string; conditionStatus?: string }) {
    const rows = await this.repo.findEquipment(filter);
    return rows.map((r) => this.mapEquipment(r));
  }

  async createEquipment(
    actor: AuthUserPayload,
    input: {
      spaceId: string;
      name: string;
      category: string;
      serialNumber?: string;
      hourlyRentalFee: number;
      conditionStatus: string;
    }
  ) {
    const space = await this.repo.findSpaceById(input.spaceId);
    if (!space) {
      throw new AppError(404, "Không tìm thấy phòng tối/studio chứa thiết bị này");
    }
    this.assertOwnerOrAdmin(space.provider_id, actor);

    const created = await this.repo.createEquipment(input);
    return this.mapEquipment(created);
  }

  async updateEquipment(
    actor: AuthUserPayload,
    id: string,
    patch: Partial<{
      name: string;
      category: string;
      serialNumber: string;
      hourlyRentalFee: number;
      conditionStatus: string;
    }>
  ) {
    const existing = await this.repo.findEquipmentById(id);
    if (!existing) {
      throw new AppError(404, "Không tìm thấy thiết bị");
    }
    if (existing.space_id) {
      const space = await this.repo.findSpaceById(existing.space_id);
      if (space) {
        this.assertOwnerOrAdmin(space.provider_id, actor);
      }
    }

    const updated = await this.repo.updateEquipment(id, patch);
    if (!updated) {
      throw new AppError(404, "Không tìm thấy thiết bị");
    }
    return this.mapEquipment(updated);
  }

  async deleteEquipment(actor: AuthUserPayload, id: string): Promise<void> {
    const existing = await this.repo.findEquipmentById(id);
    if (!existing) {
      throw new AppError(404, "Không tìm thấy thiết bị");
    }
    if (existing.space_id) {
      const space = await this.repo.findSpaceById(existing.space_id);
      if (space) {
        this.assertOwnerOrAdmin(space.provider_id, actor);
      }
    }
    await this.repo.deleteEquipment(id);
  }

  // ==================== CONSUMABLE MATERIALS ====================
  async listConsumables(filter: {
    providerId?: string;
    materialType?: string;
    inStockOnly?: boolean;
  }) {
    const rows = await this.repo.findConsumables(filter);
    return rows.map((r) => this.mapConsumable(r));
  }

  async createConsumable(
    actor: AuthUserPayload,
    input: {
      name: string;
      materialType: string;
      unit: string;
      unitPrice: number;
      stockQuantity: number;
    }
  ) {
    const created = await this.repo.createConsumable({
      providerId: actor.sub,
      ...input,
    });
    return this.mapConsumable(created);
  }

  async updateConsumable(
    actor: AuthUserPayload,
    id: string,
    patch: Partial<{
      name: string;
      materialType: string;
      unit: string;
      unitPrice: number;
      stockQuantity: number;
    }>
  ) {
    const existing = await this.repo.findConsumableById(id);
    if (!existing) {
      throw new AppError(404, "Không tìm thấy vật tư tiêu hao");
    }
    this.assertOwnerOrAdmin(existing.provider_id, actor);

    const updated = await this.repo.updateConsumable(id, patch);
    if (!updated) {
      throw new AppError(404, "Không tìm thấy vật tư tiêu hao");
    }
    return this.mapConsumable(updated);
  }

  async deleteConsumable(actor: AuthUserPayload, id: string): Promise<void> {
    const existing = await this.repo.findConsumableById(id);
    if (!existing) {
      throw new AppError(404, "Không tìm thấy vật tư tiêu hao");
    }
    this.assertOwnerOrAdmin(existing.provider_id, actor);
    await this.repo.deleteConsumable(id);
  }
}