import {
  ConsumableMaterialRecord,
  CreativeSpaceRecord,
  ReusableEquipmentRecord,
} from "../types/catalog.types";

export type PackageComponentType = "SPACE" | "EQUIPMENT" | "CONSUMABLE";

export interface TimeSlot {
  startTime: Date;
  endTime: Date;
}

export interface ComponentAvailability {
  componentId: string;
  componentType: PackageComponentType | "PACKAGE";
  name: string;
  available: boolean;
  reason?: string;
  children?: ComponentAvailability[];
}

export interface ComponentPriceBreakdown {
  componentId: string;
  componentType: PackageComponentType;
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

/**
 * Composite Pattern - Common Component Interface
 * Khớp với <<interface>> IBookableComponent trong Class Diagram (FPDP-9)
 */
export interface IBookableComponent {
  getId(): string;
  getName(): string;
  getComponentType(): PackageComponentType | "PACKAGE";
  calculatePrice(hours: number): number;
  checkAvailability(slot: TimeSlot): Promise<ComponentAvailability>;
  getBreakdown(hours: number): ComponentPriceBreakdown[];
}

export type OverlapChecker = (resourceId: string, slot: TimeSlot) => Promise<boolean>;

/**
 * Leaf 1: Không gian sáng tạo (CreativeSpace)
 */
export class SpaceBookableLeaf implements IBookableComponent {
  constructor(
    private readonly space: CreativeSpaceRecord,
    private readonly hasOverlap: OverlapChecker
  ) {}

  getId(): string {
    return this.space.id;
  }

  getName(): string {
    return this.space.name;
  }

  getComponentType(): PackageComponentType {
    return "SPACE";
  }

  calculatePrice(hours: number): number {
    return Math.round(Number(this.space.hourly_rate) * Math.max(0, hours));
  }

  async checkAvailability(slot: TimeSlot): Promise<ComponentAvailability> {
    if (!this.space.is_active) {
      return {
        componentId: this.space.id,
        componentType: "SPACE",
        name: this.space.name,
        available: false,
        reason: "Không gian hiện đang tạm ngừng hoạt động",
      };
    }

    const overlapped = await this.hasOverlap(this.space.id, slot);
    if (overlapped) {
      return {
        componentId: this.space.id,
        componentType: "SPACE",
        name: this.space.name,
        available: false,
        reason: "Phòng đã có lịch đặt trùng trong khung giờ này",
      };
    }

    return {
      componentId: this.space.id,
      componentType: "SPACE",
      name: this.space.name,
      available: true,
    };
  }

  getBreakdown(hours: number): ComponentPriceBreakdown[] {
    return [
      {
        componentId: this.space.id,
        componentType: "SPACE",
        name: this.space.name,
        quantity: 1,
        unitPrice: Number(this.space.hourly_rate),
        subtotal: this.calculatePrice(hours),
      },
    ];
  }
}

/**
 * Leaf 2: Thiết bị tái sử dụng (ReusableEquipment)
 */
export class EquipmentBookableLeaf implements IBookableComponent {
  constructor(
    private readonly equipment: ReusableEquipmentRecord,
    private readonly hasOverlap: OverlapChecker
  ) {}

  getId(): string {
    return this.equipment.id;
  }

  getName(): string {
    return this.equipment.name;
  }

  getComponentType(): PackageComponentType {
    return "EQUIPMENT";
  }

  calculatePrice(hours: number): number {
    return Math.round(Number(this.equipment.hourly_rental_fee) * Math.max(0, hours));
  }

  async checkAvailability(slot: TimeSlot): Promise<ComponentAvailability> {
    if (this.equipment.condition_status !== "GOOD") {
      return {
        componentId: this.equipment.id,
        componentType: "EQUIPMENT",
        name: this.equipment.name,
        available: false,
        reason: `Thiết bị đang ở trạng thái ${this.equipment.condition_status}`,
      };
    }

    const overlapped = await this.hasOverlap(this.equipment.id, slot);
    if (overlapped) {
      return {
        componentId: this.equipment.id,
        componentType: "EQUIPMENT",
        name: this.equipment.name,
        available: false,
        reason: "Thiết bị đã được đặt trong khung giờ này",
      };
    }

    return {
      componentId: this.equipment.id,
      componentType: "EQUIPMENT",
      name: this.equipment.name,
      available: true,
    };
  }

  getBreakdown(hours: number): ComponentPriceBreakdown[] {
    return [
      {
        componentId: this.equipment.id,
        componentType: "EQUIPMENT",
        name: this.equipment.name,
        quantity: 1,
        unitPrice: Number(this.equipment.hourly_rental_fee),
        subtotal: this.calculatePrice(hours),
      },
    ];
  }
}

/**
 * Leaf 3: Vật tư tiêu hao (ConsumableMaterial)
 */
export class ConsumableBookableLeaf implements IBookableComponent {
  constructor(
    private readonly material: ConsumableMaterialRecord,
    private readonly quantity: number
  ) {}

  getId(): string {
    return this.material.id;
  }

  getName(): string {
    return this.material.name;
  }

  getComponentType(): PackageComponentType {
    return "CONSUMABLE";
  }

  calculatePrice(_hours: number): number {
    return Math.round(Number(this.material.unit_price) * this.quantity);
  }

  async checkAvailability(_slot: TimeSlot): Promise<ComponentAvailability> {
    if (this.material.stock_quantity < this.quantity) {
      return {
        componentId: this.material.id,
        componentType: "CONSUMABLE",
        name: this.material.name,
        available: false,
        reason: `Tồn kho không đủ (cần ${this.quantity}, còn ${this.material.stock_quantity})`,
      };
    }

    return {
      componentId: this.material.id,
      componentType: "CONSUMABLE",
      name: this.material.name,
      available: true,
    };
  }

  getBreakdown(_hours: number): ComponentPriceBreakdown[] {
    return [
      {
        componentId: this.material.id,
        componentType: "CONSUMABLE",
        name: this.material.name,
        quantity: this.quantity,
        unitPrice: Number(this.material.unit_price),
        subtotal: this.calculatePrice(0),
      },
    ];
  }
}

/**
 * Composite: Gói dịch vụ trọn gói (ServicePackage) gom nhiều IBookableComponent
 */
export class ServicePackageComposite implements IBookableComponent {
  private readonly children: IBookableComponent[] = [];

  constructor(
    private readonly meta: {
      id: string;
      name: string;
      durationHours: number;
      bundlePrice: number;
      isActive: boolean;
    }
  ) {}

  addComponent(component: IBookableComponent): void {
    this.children.push(component);
  }

  getId(): string {
    return this.meta.id;
  }

  getName(): string {
    return this.meta.name;
  }

  getComponentType(): "PACKAGE" {
    return "PACKAGE";
  }

  calculateOriginalPrice(hours: number): number {
    return this.children.reduce((sum, child) => sum + child.calculatePrice(hours), 0);
  }

  calculatePrice(hours: number): number {
    if (this.meta.durationHours <= 0 || hours === this.meta.durationHours) {
      return Math.round(this.meta.bundlePrice);
    }
    const hourlyBundleRate = this.meta.bundlePrice / this.meta.durationHours;
    return Math.round(hourlyBundleRate * Math.max(0, hours));
  }

  async checkAvailability(slot: TimeSlot): Promise<ComponentAvailability> {
    if (!this.meta.isActive) {
      return {
        componentId: this.meta.id,
        componentType: "PACKAGE",
        name: this.meta.name,
        available: false,
        reason: "Gói dịch vụ hiện đã ngừng kinh doanh",
        children: [],
      };
    }

    if (this.children.length === 0) {
      return {
        componentId: this.meta.id,
        componentType: "PACKAGE",
        name: this.meta.name,
        available: false,
        reason: "Gói dịch vụ chưa có thành phần nào",
        children: [],
      };
    }

    const childResults = await Promise.all(
      this.children.map((child) => child.checkAvailability(slot))
    );
    const unavailableChild = childResults.find((item) => !item.available);

    return {
      componentId: this.meta.id,
      componentType: "PACKAGE",
      name: this.meta.name,
      available: !unavailableChild,
      reason: unavailableChild
        ? `Thành phần "${unavailableChild.name}" không khả dụng: ${unavailableChild.reason}`
        : undefined,
      children: childResults,
    };
  }

  getBreakdown(hours: number): ComponentPriceBreakdown[] {
    return this.children.flatMap((child) => child.getBreakdown(hours));
  }
}