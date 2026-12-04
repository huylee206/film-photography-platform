import {
  ConsumableBookableLeaf,
  EquipmentBookableLeaf,
  ServicePackageComposite,
  SpaceBookableLeaf,
} from "../domain/bookable.composite";
import {
  BookingStateMachine,
  BookingStatus,
  InvalidStateTransitionError,
} from "../domain/booking.state";
import {
  BookingConsumableRecord,
  BookingEquipmentRecord,
  BookingRecord,
  BookingRepository,
  InsufficientStockError,
} from "../repositories/booking.repository";
import { CatalogRepository } from "../repositories/catalog.repository";
import { PackageRepository } from "../repositories/package.repository";
import { AuthUserPayload } from "../types/catalog.types";
import { AppError } from "./catalog.service";

export interface CreateBookingInput {
  spaceId?: string;
  packageId?: string;
  startTime: string;
  endTime: string;
  equipmentIds?: string[];
  consumables?: Array<{ consumableId: string; quantity: number }>;
}

export class BookingService {
  constructor(
    private readonly bookingRepo: BookingRepository,
    private readonly catalogRepo: CatalogRepository,
    private readonly packageRepo: PackageRepository
  ) {}

  private formatBooking(
    b: BookingRecord,
    equipment: BookingEquipmentRecord[] = [],
    consumables: BookingConsumableRecord[] = []
  ) {
    return {
      id: b.id,
      customerId: b.customer_id,
      spaceId: b.space_id,
      spaceName: b.space_name || undefined,
      packageId: b.package_id,
      startTime: b.start_time,
      endTime: b.end_time,
      totalAmount: Number(b.total_amount),
      status: b.status,
      allowedNextStatuses: BookingStateMachine.getState(b.status).getAllowedTransitions(),
      createdAt: b.created_at,
      equipmentItems: equipment.map((e) => ({
        id: e.id,
        equipmentId: e.equipment_id,
        equipmentName: e.equipment_name || undefined,
        fee: Number(e.fee),
        isActive: e.is_active,
      })),
      consumableItems: consumables.map((c) => ({
        id: c.id,
        consumableId: c.consumable_id,
        consumableName: c.consumable_name || undefined,
        quantity: c.quantity,
        unitPrice: Number(c.unit_price),
        isRestored: c.is_restored,
      })),
    };
  }

  private assertCanAccessBooking(actor: AuthUserPayload, booking: BookingRecord): void {
    const isAdmin = actor.role === "ADMIN";
    const isCustomer = booking.customer_id === actor.sub;
    const isSpaceOwner = booking.space_provider_id === actor.sub;

    if (!isAdmin && !isCustomer && !isSpaceOwner) {
      throw new AppError(403, "Bạn không có quyền truy cập hoặc thao tác trên đơn đặt chỗ này");
    }
  }

  async createBooking(actor: AuthUserPayload, input: CreateBookingInput) {
    const startTime = new Date(input.startTime);
    const endTime = new Date(input.endTime);

    if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime())) {
      throw new AppError(400, "startTime hoặc endTime không hợp lệ");
    }
    const hours = (endTime.getTime() - startTime.getTime()) / (1000 * 60 * 60);
    if (hours <= 0) {
      throw new AppError(400, "Thời gian kết thúc (endTime) phải lớn hơn thời gian bắt đầu");
    }
    if (hours > 24) {
      throw new AppError(400, "Mỗi đơn đặt chỗ không được vượt quá 24 giờ liên tục");
    }

    let resolvedSpaceId = input.spaceId || "";
    const equipmentIdSet = new Set<string>(input.equipmentIds || []);
    const consumableQtyMap = new Map<string, number>();

    for (const c of input.consumables || []) {
      consumableQtyMap.set(c.consumableId, (consumableQtyMap.get(c.consumableId) || 0) + c.quantity);
    }

    let totalAmount = 0;

    // Nhánh A: Đặt theo Gói Combo (ServicePackage - Composite Pattern)
    if (input.packageId) {
      const pkg = await this.packageRepo.findPackageById(input.packageId);
      if (!pkg || !pkg.is_active) {
        throw new AppError(404, "Gói dịch vụ không tồn tại hoặc đã ngừng kinh doanh");
      }
      const pkgItems = await this.packageRepo.findItemsByPackageId(pkg.id);
      const composite = new ServicePackageComposite({
        id: pkg.id,
        name: pkg.name,
        durationHours: pkg.duration_hours,
        bundlePrice: Number(pkg.bundle_price),
        isActive: pkg.is_active,
      });

      const pkgEquipmentIds = new Set<string>();
      const pkgConsumableIds = new Set<string>();

      for (const item of pkgItems) {
        if (item.component_type === "SPACE") {
          const space = await this.catalogRepo.findSpaceById(item.component_id);
          if (space) {
            if (!resolvedSpaceId) resolvedSpaceId = space.id;
            composite.addComponent(new SpaceBookableLeaf(space, async () => false));
          }
        } else if (item.component_type === "EQUIPMENT") {
          const eq = await this.catalogRepo.findEquipmentById(item.component_id);
          if (eq) {
            equipmentIdSet.add(eq.id);
            pkgEquipmentIds.add(eq.id);
            composite.addComponent(new EquipmentBookableLeaf(eq, async () => false));
          }
        } else if (item.component_type === "CONSUMABLE") {
          const mat = await this.catalogRepo.findConsumableById(item.component_id);
          if (mat) {
            consumableQtyMap.set(mat.id, (consumableQtyMap.get(mat.id) || 0) + item.quantity);
            pkgConsumableIds.add(mat.id);
            composite.addComponent(new ConsumableBookableLeaf(mat, item.quantity));
          }
        }
      }

      totalAmount = composite.calculatePrice(hours);

      // Cộng thêm chi phí nếu khách chọn thêm thiết bị ngoài gói
      for (const extraEqId of input.equipmentIds || []) {
        if (!pkgEquipmentIds.has(extraEqId)) {
          const eq = await this.catalogRepo.findEquipmentById(extraEqId);
          if (eq) {
            totalAmount += Math.round(Number(eq.hourly_rental_fee) * hours);
          }
        }
      }
      for (const extraMat of input.consumables || []) {
        if (!pkgConsumableIds.has(extraMat.consumableId)) {
          const mat = await this.catalogRepo.findConsumableById(extraMat.consumableId);
          if (mat) {
            totalAmount += Math.round(Number(mat.unit_price) * extraMat.quantity);
          }
        }
      }
    }

    if (!resolvedSpaceId) {
      throw new AppError(400, "Đơn đặt chỗ bắt buộc phải chọn ít nhất 1 không gian (spaceId)");
    }

    const space = await this.catalogRepo.findSpaceById(resolvedSpaceId);
    if (!space || !space.is_active) {
      throw new AppError(404, "Không gian sáng tạo không tồn tại hoặc đã ngừng hoạt động");
    }

    // Kiểm tra và chuẩn bị danh sách thiết bị
    const equipmentItems: Array<{ equipmentId: string; fee: number }> = [];
    for (const eqId of equipmentIdSet) {
      const eq = await this.catalogRepo.findEquipmentById(eqId);
      if (!eq) {
        throw new AppError(404, `Không tìm thấy thiết bị ID ${eqId}`);
      }
      if (eq.condition_status !== "GOOD") {
        throw new AppError(
          409,
          `Thiết bị "${eq.name}" đang ở trạng thái ${eq.condition_status}, không thể đặt`
        );
      }
      equipmentItems.push({
        equipmentId: eq.id,
        fee: Math.round(Number(eq.hourly_rental_fee) * hours),
      });
    }

    // Kiểm tra và chuẩn bị danh sách vật tư tiêu hao
    const consumableItems: Array<{ consumableId: string; quantity: number; unitPrice: number }> =
      [];
    for (const [consumableId, quantity] of consumableQtyMap.entries()) {
      const mat = await this.catalogRepo.findConsumableById(consumableId);
      if (!mat) {
        throw new AppError(404, `Không tìm thấy vật tư tiêu hao ID ${consumableId}`);
      }
      consumableItems.push({
        consumableId: mat.id,
        quantity,
        unitPrice: Number(mat.unit_price),
      });
    }

    // Nhánh B: Đặt lẻ (không dùng packageId) -> tính tổng từ các Leaf
    if (!input.packageId) {
      const spaceTotal = Math.round(Number(space.hourly_rate) * hours);
      const eqTotal = equipmentItems.reduce((sum, e) => sum + e.fee, 0);
      const matTotal = consumableItems.reduce((sum, c) => sum + c.unitPrice * c.quantity, 0);
      totalAmount = spaceTotal + eqTotal + matTotal;
    }

    try {
      const created = await this.bookingRepo.createAtomicBooking({
        customerId: actor.sub,
        spaceId: space.id,
        packageId: input.packageId || null,
        startTime,
        endTime,
        totalAmount,
        equipmentItems,
        consumableItems,
      });

      const [eqList, matList] = await Promise.all([
        this.bookingRepo.findEquipmentByBookingId(created.booking.id),
        this.bookingRepo.findConsumablesByBookingId(created.booking.id),
      ]);

      return this.formatBooking(
        { ...created.booking, space_name: space.name, space_provider_id: space.provider_id },
        eqList,
        matList
      );
    } catch (err) {
      if (err instanceof InsufficientStockError) {
        throw new AppError(409, err.message);
      }
      const pgErr = err as { code?: string; constraint?: string };
      if (pgErr?.code === "23P01" || pgErr?.code === "40P01") {
        const isEquipmentConflict = pgErr.constraint?.includes("equipment");
        throw new AppError(
          409,
          isEquipmentConflict
            ? "Thiết bị bạn chọn đã có lịch đặt trùng trong khung giờ này (PostgreSQL GiST)"
            : "Không gian này đã có lịch đặt trùng trong khung giờ bạn chọn (PostgreSQL GiST)"
        );
      }
      throw err;
    }
  }

  async listBookings(actor: AuthUserPayload, scope?: string, status?: BookingStatus) {
    let rows: BookingRecord[];
    if (actor.role === "ADMIN" && scope === "all") {
      rows = await this.bookingRepo.findBookings({ status });
    } else if ((actor.role === "PROVIDER" || actor.role === "ADMIN") && scope === "provider") {
      rows = await this.bookingRepo.findBookings({ providerId: actor.sub, status });
    } else {
      rows = await this.bookingRepo.findBookings({ customerId: actor.sub, status });
    }

    return Promise.all(
      rows.map(async (row) => {
        const [eqList, matList] = await Promise.all([
          this.bookingRepo.findEquipmentByBookingId(row.id),
          this.bookingRepo.findConsumablesByBookingId(row.id),
        ]);
        return this.formatBooking(row, eqList, matList);
      })
    );
  }

  async getBookingDetail(actor: AuthUserPayload, bookingId: string) {
    const booking = await this.bookingRepo.findBookingById(bookingId);
    if (!booking) {
      throw new AppError(404, "Không tìm thấy đơn đặt chỗ");
    }
    this.assertCanAccessBooking(actor, booking);

    const [eqList, matList] = await Promise.all([
      this.bookingRepo.findEquipmentByBookingId(booking.id),
      this.bookingRepo.findConsumablesByBookingId(booking.id),
    ]);
    return this.formatBooking(booking, eqList, matList);
  }

  async cancelBooking(actor: AuthUserPayload, bookingId: string) {
    const booking = await this.bookingRepo.findBookingById(bookingId);
    if (!booking) {
      throw new AppError(404, "Không tìm thấy đơn đặt chỗ");
    }
    this.assertCanAccessBooking(actor, booking);

    try {
      BookingStateMachine.assertTransition(booking.status, "CANCELLED");
    } catch (err) {
      if (err instanceof InvalidStateTransitionError) {
        throw new AppError(400, err.message);
      }
      throw err;
    }

    const updated = await this.bookingRepo.updateStatusAndReleaseIfCancelled(
      bookingId,
      "CANCELLED"
    );
    if (!updated) {
      throw new AppError(404, "Không tìm thấy đơn đặt chỗ");
    }

    const [eqList, matList] = await Promise.all([
      this.bookingRepo.findEquipmentByBookingId(bookingId),
      this.bookingRepo.findConsumablesByBookingId(bookingId),
    ]);

    return this.formatBooking(
      { ...updated, space_name: booking.space_name, space_provider_id: booking.space_provider_id },
      eqList,
      matList
    );
  }

  async transitionStatus(actor: AuthUserPayload, bookingId: string, nextStatus: BookingStatus) {
    const booking = await this.bookingRepo.findBookingById(bookingId);
    if (!booking) {
      throw new AppError(404, "Không tìm thấy đơn đặt chỗ");
    }
    if (actor.role !== "ADMIN" && booking.space_provider_id !== actor.sub) {
      throw new AppError(403, "Chỉ chủ không gian (PROVIDER) hoặc ADMIN mới được chuyển trạng thái đơn");
    }

    try {
      BookingStateMachine.assertTransition(booking.status, nextStatus);
    } catch (err) {
      if (err instanceof InvalidStateTransitionError) {
        throw new AppError(400, err.message);
      }
      throw err;
    }

    const updated = await this.bookingRepo.updateStatusAndReleaseIfCancelled(bookingId, nextStatus);
    if (!updated) {
      throw new AppError(404, "Không tìm thấy đơn đặt chỗ");
    }

    const [eqList, matList] = await Promise.all([
      this.bookingRepo.findEquipmentByBookingId(bookingId),
      this.bookingRepo.findConsumablesByBookingId(bookingId),
    ]);

    return this.formatBooking(
      { ...updated, space_name: booking.space_name, space_provider_id: booking.space_provider_id },
      eqList,
      matList
    );
  }
}