import {
  ConsumableBookableLeaf,
  EquipmentBookableLeaf,
  PackageComponentType,
  ServicePackageComposite,
  SpaceBookableLeaf,
} from "../domain/bookable.composite";
import { CatalogRepository } from "../repositories/catalog.repository";
import {
  PackageRepository,
  ServicePackageItemRecord,
  ServicePackageRecord,
} from "../repositories/package.repository";
import { AuthUserPayload } from "../types/catalog.types";
import { AppError } from "./catalog.service";

export interface CreatePackageItemInput {
  componentType: PackageComponentType;
  componentId: string;
  quantity: number;
}

export class PackageService {
  constructor(
    private readonly packageRepo: PackageRepository,
    private readonly catalogRepo: CatalogRepository
  ) {}

  private async hydrateComposite(
    pkg: ServicePackageRecord,
    items: ServicePackageItemRecord[]
  ): Promise<ServicePackageComposite> {
    const composite = new ServicePackageComposite({
      id: pkg.id,
      name: pkg.name,
      durationHours: pkg.duration_hours,
      bundlePrice: Number(pkg.bundle_price),
      isActive: pkg.is_active,
    });

    for (const item of items) {
      if (item.component_type === "SPACE") {
        const space = await this.catalogRepo.findSpaceById(item.component_id);
        if (space) {
          composite.addComponent(
            new SpaceBookableLeaf(space, (id, slot) =>
              this.packageRepo.hasSpaceOverlap(id, slot.startTime, slot.endTime)
            )
          );
        }
      } else if (item.component_type === "EQUIPMENT") {
        const equipment = await this.catalogRepo.findEquipmentById(item.component_id);
        if (equipment) {
          composite.addComponent(
            new EquipmentBookableLeaf(equipment, (id, slot) =>
              this.packageRepo.hasEquipmentOverlap(id, slot.startTime, slot.endTime)
            )
          );
        }
      } else if (item.component_type === "CONSUMABLE") {
        const consumable = await this.catalogRepo.findConsumableById(item.component_id);
        if (consumable) {
          composite.addComponent(new ConsumableBookableLeaf(consumable, item.quantity));
        }
      }
    }

    return composite;
  }

  private formatPackageResponse(pkg: ServicePackageRecord, composite: ServicePackageComposite) {
    const originalPrice = composite.calculateOriginalPrice(pkg.duration_hours);
    const bundlePrice = composite.calculatePrice(pkg.duration_hours);
    const savings = Math.max(0, originalPrice - bundlePrice);

    return {
      id: pkg.id,
      providerId: pkg.provider_id,
      name: pkg.name,
      description: pkg.description,
      durationHours: pkg.duration_hours,
      originalPrice,
      bundlePrice,
      savings,
      isActive: pkg.is_active,
      createdAt: pkg.created_at,
      components: composite.getBreakdown(pkg.duration_hours),
    };
  }

  async listPackages(providerId?: string) {
    const packages = await this.packageRepo.findPackages(providerId);
    const allItems = await this.packageRepo.findItemsByPackageIds(packages.map((p) => p.id));

    const itemsByPkg = new Map<string, ServicePackageItemRecord[]>();
    for (const item of allItems) {
      const list = itemsByPkg.get(item.package_id) || [];
      list.push(item);
      itemsByPkg.set(item.package_id, list);
    }

    return Promise.all(
      packages.map(async (pkg) => {
        const composite = await this.hydrateComposite(pkg, itemsByPkg.get(pkg.id) || []);
        return this.formatPackageResponse(pkg, composite);
      })
    );
  }

  async getPackageDetail(id: string) {
    const pkg = await this.packageRepo.findPackageById(id);
    if (!pkg) {
      throw new AppError(404, "Không tìm thấy gói dịch vụ");
    }
    const items = await this.packageRepo.findItemsByPackageId(pkg.id);
    const composite = await this.hydrateComposite(pkg, items);
    return this.formatPackageResponse(pkg, composite);
  }

  async createPackage(
    actor: AuthUserPayload,
    input: {
      name: string;
      description?: string;
      durationHours: number;
      bundlePrice?: number;
      discountRate?: number;
      items: CreatePackageItemInput[];
    }
  ) {
    const previewComposite = new ServicePackageComposite({
      id: "preview",
      name: input.name,
      durationHours: input.durationHours,
      bundlePrice: input.bundlePrice ?? 0,
      isActive: true,
    });

    for (const item of input.items) {
      if (item.componentType === "SPACE") {
        const space = await this.catalogRepo.findSpaceById(item.componentId);
        if (!space) {
          throw new AppError(404, `Không tìm thấy không gian ID ${item.componentId}`);
        }
        if (actor.role !== "ADMIN" && space.provider_id !== actor.sub) {
          throw new AppError(403, "Bạn chỉ có thể đưa không gian thuộc sở hữu của mình vào gói");
        }
        previewComposite.addComponent(new SpaceBookableLeaf(space, async () => false));
      } else if (item.componentType === "EQUIPMENT") {
        const eq = await this.catalogRepo.findEquipmentById(item.componentId);
        if (!eq) {
          throw new AppError(404, `Không tìm thấy thiết bị ID ${item.componentId}`);
        }
        if (actor.role !== "ADMIN" && eq.space_id) {
          const parentSpace = await this.catalogRepo.findSpaceById(eq.space_id);
          if (parentSpace && parentSpace.provider_id !== actor.sub) {
            throw new AppError(403, "Bạn chỉ có thể đưa thiết bị thuộc sở hữu của mình vào gói");
          }
        }
        previewComposite.addComponent(new EquipmentBookableLeaf(eq, async () => false));
      } else if (item.componentType === "CONSUMABLE") {
        const mat = await this.catalogRepo.findConsumableById(item.componentId);
        if (!mat) {
          throw new AppError(404, `Không tìm thấy vật tư ID ${item.componentId}`);
        }
        if (actor.role !== "ADMIN" && mat.provider_id !== actor.sub) {
          throw new AppError(403, "Bạn chỉ có thể đưa vật tư thuộc sở hữu của mình vào gói");
        }
        previewComposite.addComponent(new ConsumableBookableLeaf(mat, item.quantity));
      }
    }

    const originalPrice = previewComposite.calculateOriginalPrice(input.durationHours);
    const discountRate = input.discountRate ?? 0.1;
    const finalBundlePrice =
      input.bundlePrice !== undefined
        ? input.bundlePrice
        : Math.round(originalPrice * (1 - discountRate));

    const { pkg, items } = await this.packageRepo.createPackageWithItems({
      providerId: actor.sub,
      name: input.name,
      description: input.description,
      bundlePrice: finalBundlePrice,
      durationHours: input.durationHours,
      items: input.items,
    });

    const hydrated = await this.hydrateComposite(pkg, items);
    return this.formatPackageResponse(pkg, hydrated);
  }

  async deletePackage(actor: AuthUserPayload, id: string): Promise<void> {
    const pkg = await this.packageRepo.findPackageById(id);
    if (!pkg) {
      throw new AppError(404, "Không tìm thấy gói dịch vụ");
    }
    if (actor.role !== "ADMIN" && pkg.provider_id !== actor.sub) {
      throw new AppError(403, "Bạn chỉ có quyền xóa gói dịch vụ do mình tạo");
    }
    await this.packageRepo.softDeletePackage(id);
  }

  async quoteAndCheckAvailability(id: string, startTime: Date, endTime: Date) {
    if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime())) {
      throw new AppError(400, "startTime hoặc endTime không đúng định dạng ngày giờ ISO");
    }
    const diffHours = (endTime.getTime() - startTime.getTime()) / (1000 * 60 * 60);
    if (diffHours <= 0) {
      throw new AppError(400, "Thời gian kết thúc (endTime) phải lớn hơn thời gian bắt đầu");
    }

    const pkg = await this.packageRepo.findPackageById(id);
    if (!pkg) {
      throw new AppError(404, "Không tìm thấy gói dịch vụ");
    }

    const items = await this.packageRepo.findItemsByPackageId(pkg.id);
    const composite = await this.hydrateComposite(pkg, items);

    const hours = Number(diffHours.toFixed(2));
    const originalTotal = composite.calculateOriginalPrice(hours);
    const bundleTotal = composite.calculatePrice(hours);
    const availability = await composite.checkAvailability({ startTime, endTime });

    return {
      packageId: pkg.id,
      packageName: pkg.name,
      hours,
      originalTotal,
      bundleTotal,
      savings: Math.max(0, originalTotal - bundleTotal),
      currency: "VND",
      availability,
      breakdown: composite.getBreakdown(hours),
    };
  }
}