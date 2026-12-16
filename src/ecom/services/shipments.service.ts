import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { EcomOrderStatus, Prisma, ShipmentStatus } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { CarrierRegistryService } from "../carriers/carrier-registry.service";
import {
  CreateShipmentDto,
  RequestShipmentReturnDto,
  UpdateShipmentStatusDto,
  UpdateVendorOrderStatusDto,
} from "../dto/shipment.dto";
import { VendorService } from "./vendor.service";

const SHIPMENT_INCLUDE = {
  vendorOrder: {
    select: {
      id: true,
      orderReference: true,
      parentOrderId: true,
      vendorId: true,
      status: true,
    },
  },
  warehouse: true,
  shippingMethod: true,
  items: {
    include: {
      orderItem: {
        include: {
          product: { select: { id: true, name: true, sku: true } },
          variant: { select: { id: true, name: true, sku: true } },
        },
      },
    },
  },
  events: {
    orderBy: { occurredAt: "desc" as const },
  },
};

@Injectable()
export class ShipmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vendorService: VendorService,
    private readonly carrierRegistry: CarrierRegistryService,
  ) {}

  private async getVendorOrThrow(userId: number) {
    const vendor = await this.vendorService.getVendorByUserId(userId);
    if (!vendor) throw new ForbiddenException("Vendor profile not found");
    return vendor;
  }

  private generateShipmentRef(vendorOrderId: number): string {
    const suffix = Math.random().toString(36).substring(2, 7).toUpperCase();
    return `SHP-${vendorOrderId}-${Date.now()}-${suffix}`;
  }

  // ─── Vendor Sub-Orders ─────────────────────────────────────────────────────

  async listVendorSubOrders(
    userId: number,
    query: { status?: EcomOrderStatus; page?: number; limit?: number } = {},
  ) {
    const vendor = await this.getVendorOrThrow(userId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.VendorOrderWhereInput = {
      vendorId: vendor.id,
      ...(query.status && { status: query.status }),
    };

    const [rows, total] = await Promise.all([
      this.prisma.vendorOrder.findMany({
        where,
        skip,
        take: limit,
        include: {
          parentOrder: {
            select: {
              id: true,
              status: true,
              shippingName: true,
              shippingPhone: true,
              shippingAddress: true,
              shippingAddressLine2: true,
              shippingCity: true,
              shippingRegionCode: true,
              shippingCountryCode: true,
              shippingZipcode: true,
              createdAt: true,
            },
          },
          warehouse: true,
          shippingMethod: true,
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
              variant: { select: { id: true, name: true, sku: true } },
            },
          },
          shipments: {
            include: { items: true, events: true },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.vendorOrder.count({ where }),
    ]);

    return {
      data: rows,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    };
  }

  async getVendorSubOrderDetail(userId: number, vendorOrderId: number) {
    const vendor = await this.getVendorOrThrow(userId);
    const vo = await this.prisma.vendorOrder.findUnique({
      where: { id: vendorOrderId },
      include: {
        parentOrder: true,
        warehouse: true,
        shippingMethod: true,
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true } },
            variant: { select: { id: true, name: true, sku: true } },
          },
        },
        shipments: {
          include: SHIPMENT_INCLUDE,
          orderBy: { createdAt: "desc" },
        },
      },
    });
    if (!vo || vo.vendorId !== vendor.id) {
      throw new NotFoundException(`Vendor order #${vendorOrderId} not found`);
    }
    return vo;
  }

  async updateVendorOrderStatus(
    userId: number,
    vendorOrderId: number,
    dto: UpdateVendorOrderStatusDto,
    isAdmin = false,
  ) {
    const vendor = isAdmin ? null : await this.getVendorOrThrow(userId);
    const vo = await this.prisma.vendorOrder.findUnique({
      where: { id: vendorOrderId },
    });
    if (!vo) throw new NotFoundException(`Vendor order #${vendorOrderId} not found`);
    if (!isAdmin && vo.vendorId !== vendor!.id) {
      throw new ForbiddenException("Access denied to this vendor order");
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.vendorOrder.update({
        where: { id: vendorOrderId },
        data: {
          status: dto.status,
          ...(dto.notes !== undefined && { notes: dto.notes }),
        },
      });
      await this.recalculateParentOrderStatus(tx, vo.parentOrderId);
      return updated;
    });
  }

  // ─── Shipments CRUD & Lifecycle ────────────────────────────────────────────

  async createShipment(
    userId: number,
    dto: CreateShipmentDto,
    isAdmin = false,
  ) {
    const vendor = isAdmin ? null : await this.getVendorOrThrow(userId);

    const vendorOrder = await this.prisma.vendorOrder.findUnique({
      where: { id: dto.vendorOrderId },
      include: {
        items: true,
        shippingMethod: true,
        shipments: {
          include: { items: true },
        },
      },
    });

    if (!vendorOrder) {
      throw new NotFoundException(`VendorOrder #${dto.vendorOrderId} not found`);
    }
    if (!isAdmin && vendorOrder.vendorId !== vendor!.id) {
      throw new ForbiddenException("Access denied to this vendor order");
    }
    if (vendorOrder.status === EcomOrderStatus.CANCELLED) {
      throw new BadRequestException("Cannot create shipment for cancelled order");
    }
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException("At least one order item is required for shipment");
    }

    const orderItemMap = new Map(vendorOrder.items.map((it) => [it.id, it]));
    const alreadyShippedQty = new Map<number, number>();

    for (const existingShipment of vendorOrder.shipments) {
      if (existingShipment.status === ShipmentStatus.CANCELLED) continue;
      for (const sItem of existingShipment.items) {
        alreadyShippedQty.set(
          sItem.orderItemId,
          (alreadyShippedQty.get(sItem.orderItemId) ?? 0) + sItem.quantity,
        );
      }
    }

    for (const reqItem of dto.items) {
      const orderItem = orderItemMap.get(reqItem.orderItemId);
      if (!orderItem) {
        throw new BadRequestException(
          `Order item #${reqItem.orderItemId} does not belong to vendor order #${vendorOrder.id}`,
        );
      }
      const remaining =
        orderItem.quantity - (alreadyShippedQty.get(orderItem.id) ?? 0);
      if (reqItem.quantity > remaining) {
        throw new BadRequestException(
          `Cannot ship ${reqItem.quantity} units of order item #${orderItem.id}; only ${remaining} unshipped units remain`,
        );
      }
      alreadyShippedQty.set(
        orderItem.id,
        (alreadyShippedQty.get(orderItem.id) ?? 0) + reqItem.quantity,
      );
    }

    const carrierCode = (
      dto.carrierCode ||
      vendorOrder.shippingMethod?.carrierCode ||
      "MANUAL"
    )
      .trim()
      .toUpperCase();
    const adapter = this.carrierRegistry.getAdapter(carrierCode);

    const trackingUrl =
      dto.trackingUrl ??
      (dto.trackingNumber ? adapter.buildTrackingUrl(dto.trackingNumber) : null);

    const initialStatus = dto.initialStatus ?? ShipmentStatus.LABEL_CREATED;
    const isAlreadyShipped = (
      [
        ShipmentStatus.PICKED_UP,
        ShipmentStatus.IN_TRANSIT,
        ShipmentStatus.OUT_FOR_DELIVERY,
        ShipmentStatus.DELIVERED,
      ] as ShipmentStatus[]
    ).includes(initialStatus);

    return this.prisma.$transaction(async (tx) => {
      const shipment = await tx.shipment.create({
        data: {
          shipmentRef: this.generateShipmentRef(vendorOrder.id),
          vendorOrderId: vendorOrder.id,
          vendorId: vendorOrder.vendorId,
          warehouseId: dto.warehouseId ?? vendorOrder.warehouseId,
          shippingMethodId: dto.shippingMethodId ?? vendorOrder.shippingMethodId,
          carrierCode,
          carrierName: dto.carrierName?.trim() || adapter.displayName,
          trackingNumber: dto.trackingNumber?.trim() || null,
          trackingUrl,
          status: initialStatus,
          estimatedDelivery: dto.estimatedDelivery
            ? new Date(dto.estimatedDelivery)
            : vendorOrder.estimatedDelivery,
          shippedAt: isAlreadyShipped ? new Date() : null,
          deliveredAt:
            initialStatus === ShipmentStatus.DELIVERED ? new Date() : null,
          notes: dto.notes?.trim() || null,
          items: {
            create: dto.items.map((it) => ({
              orderItemId: it.orderItemId,
              quantity: it.quantity,
            })),
          },
          events: {
            create: {
              status: initialStatus,
              description: dto.notes?.trim() || `Shipment created (${initialStatus})`,
              updatedBy: isAdmin ? "ADMIN" : "VENDOR",
            },
          },
        },
        include: SHIPMENT_INCLUDE,
      });

      await this.recalculateVendorOrderAndParentStatus(
        tx,
        vendorOrder.id,
        vendorOrder.parentOrderId,
      );

      return shipment;
    });
  }

  async updateShipmentStatus(
    userId: number,
    shipmentId: number,
    dto: UpdateShipmentStatusDto,
    isAdmin = false,
  ) {
    const vendor = isAdmin ? null : await this.getVendorOrThrow(userId);
    const shipment = await this.prisma.shipment.findUnique({
      where: { id: shipmentId },
      include: { vendorOrder: true },
    });
    if (!shipment) {
      throw new NotFoundException(`Shipment #${shipmentId} not found`);
    }
    if (!isAdmin && shipment.vendorId !== vendor!.id) {
      throw new ForbiddenException("Access denied to this shipment");
    }

    const trackingNumber = dto.trackingNumber ?? shipment.trackingNumber;
    const adapter = this.carrierRegistry.getAdapter(shipment.carrierCode);
    const trackingUrl =
      dto.trackingUrl ??
      (trackingNumber && !shipment.trackingUrl
        ? adapter.buildTrackingUrl(trackingNumber)
        : shipment.trackingUrl);

    const now = new Date();
    const markShipped =
      !shipment.shippedAt &&
      (
        [
          ShipmentStatus.PICKED_UP,
          ShipmentStatus.IN_TRANSIT,
          ShipmentStatus.OUT_FOR_DELIVERY,
          ShipmentStatus.DELIVERED,
        ] as ShipmentStatus[]
      ).includes(dto.status);

    const markDelivered =
      dto.status === ShipmentStatus.DELIVERED ? now : shipment.deliveredAt;

    return this.prisma.$transaction(async (tx) => {
      await tx.shipmentTrackingEvent.create({
        data: {
          shipmentId: shipment.id,
          status: dto.status,
          location: dto.location?.trim() || null,
          description:
            dto.description?.trim() ||
            dto.failureReason?.trim() ||
            dto.returnReason?.trim() ||
            `Status updated to ${dto.status}`,
          updatedBy: isAdmin ? "ADMIN" : "VENDOR",
          occurredAt: now,
        },
      });

      const updated = await tx.shipment.update({
        where: { id: shipment.id },
        data: {
          status: dto.status,
          trackingNumber,
          trackingUrl,
          ...(markShipped && { shippedAt: now }),
          ...(markDelivered && { deliveredAt: markDelivered }),
          ...(dto.failureReason !== undefined && {
            failureReason: dto.failureReason.trim(),
          }),
          ...(dto.returnReason !== undefined && {
            returnReason: dto.returnReason.trim(),
          }),
          ...(dto.estimatedDelivery !== undefined && {
            estimatedDelivery: new Date(dto.estimatedDelivery),
          }),
        },
        include: SHIPMENT_INCLUDE,
      });

      await this.recalculateVendorOrderAndParentStatus(
        tx,
        shipment.vendorOrderId,
        shipment.vendorOrder.parentOrderId,
      );

      return updated;
    });
  }

  async requestReturn(
    userId: number,
    shipmentId: number,
    dto: RequestShipmentReturnDto,
  ) {
    const shipment = await this.prisma.shipment.findUnique({
      where: { id: shipmentId },
      include: { vendorOrder: { include: { parentOrder: true } } },
    });
    if (!shipment || shipment.vendorOrder.parentOrder.userId !== userId) {
      throw new NotFoundException(`Shipment #${shipmentId} not found`);
    }
    if (shipment.status !== ShipmentStatus.DELIVERED) {
      throw new BadRequestException(
        "Return can only be requested for delivered shipments",
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.shipmentTrackingEvent.create({
        data: {
          shipmentId: shipment.id,
          status: ShipmentStatus.RETURN_REQUESTED,
          description: `Return requested: ${dto.returnReason.trim()}`,
          updatedBy: "BUYER",
        },
      });

      return tx.shipment.update({
        where: { id: shipment.id },
        data: {
          status: ShipmentStatus.RETURN_REQUESTED,
          returnReason: dto.returnReason.trim(),
        },
        include: SHIPMENT_INCLUDE,
      });
    });
  }

  async listOrderShipments(userId: number, parentOrderId: number) {
    const order = await this.prisma.ecomOrder.findFirst({
      where: { id: parentOrderId, userId },
      select: { id: true },
    });
    if (!order) throw new NotFoundException(`Order #${parentOrderId} not found`);

    return this.prisma.shipment.findMany({
      where: { vendorOrder: { parentOrderId } },
      include: SHIPMENT_INCLUDE,
      orderBy: { createdAt: "asc" },
    });
  }

  async getShipmentTracking(userId: number, shipmentId: number, isAdmin = false) {
    const shipment = await this.prisma.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        ...SHIPMENT_INCLUDE,
        vendorOrder: {
          include: {
            parentOrder: { select: { id: true, userId: true } },
          },
        },
      },
    });
    if (!shipment) {
      throw new NotFoundException(`Shipment #${shipmentId} not found`);
    }

    if (!isAdmin && shipment.vendorOrder.parentOrder.userId !== userId) {
      const vendor = await this.vendorService.getVendorByUserId(userId);
      if (!vendor || shipment.vendorId !== vendor.id) {
        throw new ForbiddenException("Access denied to this shipment");
      }
    }

    return shipment;
  }

  // ─── Status Aggregation (Shipments -> VendorOrder -> Parent EcomOrder) ─────

  async recalculateVendorOrderAndParentStatus(
    tx: Prisma.TransactionClient,
    vendorOrderId: number,
    parentOrderId: number,
  ) {
    const vo = await tx.vendorOrder.findUnique({
      where: { id: vendorOrderId },
      include: {
        items: true,
        shipments: { include: { items: true } },
      },
    });

    if (vo && vo.shipments.length > 0) {
      const totalOrderedQty = vo.items.reduce((s, it) => s + it.quantity, 0);
      const nonCancelled = vo.shipments.filter(
        (s) => s.status !== ShipmentStatus.CANCELLED,
      );

      let nextStatus: EcomOrderStatus = vo.status;

      if (nonCancelled.length === 0) {
        nextStatus = EcomOrderStatus.CANCELLED;
      } else if (
        nonCancelled.every((s) => s.status === ShipmentStatus.RETURNED)
      ) {
        nextStatus = EcomOrderStatus.REFUNDED;
      } else {
        const deliveredQty = nonCancelled
          .filter((s) => s.status === ShipmentStatus.DELIVERED)
          .flatMap((s) => s.items)
          .reduce((s, it) => s + it.quantity, 0);

        const inTransitOrShipped = nonCancelled.some((s) =>
          (
            [
              ShipmentStatus.PICKED_UP,
              ShipmentStatus.IN_TRANSIT,
              ShipmentStatus.OUT_FOR_DELIVERY,
              ShipmentStatus.DELIVERED,
              ShipmentStatus.FAILED_DELIVERY,
            ] as ShipmentStatus[]
          ).includes(s.status),
        );

        if (
          deliveredQty >= totalOrderedQty &&
          nonCancelled.every(
            (s) =>
              s.status === ShipmentStatus.DELIVERED ||
              s.status === ShipmentStatus.RETURN_REQUESTED ||
              s.status === ShipmentStatus.RETURNED,
          )
        ) {
          nextStatus = EcomOrderStatus.DELIVERED;
        } else if (inTransitOrShipped) {
          nextStatus = EcomOrderStatus.SHIPPED;
        } else {
          nextStatus = EcomOrderStatus.PROCESSING;
        }
      }

      if (nextStatus !== vo.status) {
        await tx.vendorOrder.update({
          where: { id: vo.id },
          data: { status: nextStatus },
        });
      }
    }

    await this.recalculateParentOrderStatus(tx, parentOrderId);
  }

  async recalculateParentOrderStatus(
    tx: Prisma.TransactionClient,
    parentOrderId: number,
  ) {
    const vendorOrders = await tx.vendorOrder.findMany({
      where: { parentOrderId },
      select: { status: true },
    });
    if (vendorOrders.length === 0) return;

    const statuses = vendorOrders.map((v) => v.status);
    let nextParentStatus: EcomOrderStatus = EcomOrderStatus.PENDING;

    if (statuses.every((s) => s === EcomOrderStatus.CANCELLED)) {
      nextParentStatus = EcomOrderStatus.CANCELLED;
    } else {
      const activeStatuses = statuses.filter(
        (s) => s !== EcomOrderStatus.CANCELLED,
      );
      if (activeStatuses.every((s) => s === EcomOrderStatus.REFUNDED)) {
        nextParentStatus = EcomOrderStatus.REFUNDED;
      } else if (activeStatuses.every((s) => s === EcomOrderStatus.DELIVERED)) {
        nextParentStatus = EcomOrderStatus.DELIVERED;
      } else if (
        activeStatuses.some(
          (s) =>
            s === EcomOrderStatus.SHIPPED || s === EcomOrderStatus.DELIVERED,
        )
      ) {
        nextParentStatus = EcomOrderStatus.SHIPPED;
      } else if (activeStatuses.some((s) => s === EcomOrderStatus.PROCESSING)) {
        nextParentStatus = EcomOrderStatus.PROCESSING;
      } else if (activeStatuses.every((s) => s === EcomOrderStatus.CONFIRMED)) {
        nextParentStatus = EcomOrderStatus.CONFIRMED;
      } else {
        nextParentStatus = EcomOrderStatus.PENDING;
      }
    }

    await tx.ecomOrder.update({
      where: { id: parentOrderId },
      data: { status: nextParentStatus },
    });
  }
}
