import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { EcomCartService } from "./ecom-cart.service";
import {
  PlaceOrderDto,
  UpdateOrderStatusDto,
  UpdateOrderTrackingDto,
  OrderQueryDto,
  VendorOrderQueryDto,
  VendorNotificationQueryDto,
} from "../dto/order.dto";
import { EcomOrderStatus, Prisma } from "@prisma/client";
import { VendorService } from "./vendor.service";
import { MailService } from "../../mail/mail.service";
import { FirebaseService } from "../../firebase/firebase.service";
import {
  DeliveryEligibilityService,
  DestinationAddress,
} from "./delivery-eligibility.service";
import { ShippingCalculationService } from "./shipping-calculation.service";

interface StoredTrackingHistoryEntry {
  status: string;
  carrier?: string | null;
  trackingNumber?: string | null;
  notes?: string | null;
  timestamp: string;
  updatedBy: string;
}

interface StoredTrackingData {
  trackingNumber?: string | null;
  carrier?: string | null;
  trackingUrl?: string | null;
  estimatedDelivery?: string | null;
  shippedAt?: string | null;
  deliveredAt?: string | null;
  trackingNotes?: string | null;
  history?: StoredTrackingHistoryEntry[];
}

interface OrderNotesContainer {
  orderNotes?: string | null;
  tracking?: StoredTrackingData;
}

const ORDER_INCLUDE = {
  items: {
    include: {
      product: {
        select: {
          id: true,
          name: true,
          basePrice: true,
          vendorId: true,
          images: {
            select: { id: true, url: true, isPrimary: true },
            orderBy: { isPrimary: "desc" as const },
          },
        },
      },
      variant: {
        select: {
          id: true,
          name: true,
          price: true,
          images: {
            select: { id: true, url: true, isPrimary: true },
            orderBy: { sortOrder: "asc" as const },
          },
        },
      },
    },
  },
  vendorOrders: {
    include: {
      vendor: { select: { id: true, storeName: true } },
      warehouse: true,
      shippingMethod: true,
      shipments: {
        include: {
          items: true,
          events: { orderBy: { occurredAt: "desc" as const } },
        },
        orderBy: { createdAt: "desc" as const },
      },
      items: true,
    },
  },
  user: { select: { id: true, name: true, email: true, phone: true } },
};

@Injectable()
export class EcomOrdersService {
  private readonly logger = new Logger(EcomOrdersService.name);

  constructor(
    private prisma: PrismaService,
    private cartService: EcomCartService,
    private vendorService: VendorService,
    private mailService: MailService,
    private firebaseService: FirebaseService,
    @Optional() private deliveryEligibilityService?: DeliveryEligibilityService,
    @Optional() private shippingCalculationService?: ShippingCalculationService,
  ) {}

  // ─── Tracking Helpers ──────────────────────────────────────────────────────

  private parseOrderNotes(rawNotes: string | null): {
    customerNotes: string | null;
    tracking: StoredTrackingData;
  } {
    const defaultTracking: StoredTrackingData = {
      trackingNumber: null,
      carrier: null,
      trackingUrl: null,
      estimatedDelivery: null,
      shippedAt: null,
      deliveredAt: null,
      trackingNotes: null,
      history: [],
    };

    if (!rawNotes) {
      return { customerNotes: null, tracking: defaultTracking };
    }

    try {
      const parsed = JSON.parse(rawNotes);
      if (parsed && typeof parsed === "object" && parsed.tracking) {
        return {
          customerNotes: parsed.orderNotes ?? null,
          tracking: {
            trackingNumber: parsed.tracking.trackingNumber ?? null,
            carrier: parsed.tracking.carrier ?? null,
            trackingUrl: parsed.tracking.trackingUrl ?? null,
            estimatedDelivery: parsed.tracking.estimatedDelivery ?? null,
            shippedAt: parsed.tracking.shippedAt ?? null,
            deliveredAt: parsed.tracking.deliveredAt ?? null,
            trackingNotes: parsed.tracking.trackingNotes ?? null,
            history: Array.isArray(parsed.tracking.history)
              ? parsed.tracking.history
              : [],
          },
        };
      }
    } catch {
      // rawNotes is standard customer plain text note
    }

    return {
      customerNotes: rawNotes,
      tracking: defaultTracking,
    };
  }

  private serializeOrderNotes(
    customerNotes: string | null,
    tracking: StoredTrackingData,
  ): string {
    const payload: OrderNotesContainer = {
      orderNotes: customerNotes,
      tracking,
    };
    return JSON.stringify(payload);
  }

  private buildTrackingTimeline(order: any, tracking: StoredTrackingData) {
    const status = order.status as EcomOrderStatus;
    const createdAt = order.createdAt
      ? new Date(order.createdAt).toISOString()
      : null;

    const getHistoryTime = (st: string) => {
      const entry = (tracking.history || []).find((h) => h.status === st);
      return entry ? entry.timestamp : null;
    };

    const statusOrder: EcomOrderStatus[] = [
      EcomOrderStatus.PENDING,
      EcomOrderStatus.CONFIRMED,
      EcomOrderStatus.PROCESSING,
      EcomOrderStatus.SHIPPED,
      EcomOrderStatus.DELIVERED,
    ];

    const currentIdx = statusOrder.indexOf(status);

    return [
      {
        stage: "ORDER_PLACED",
        title: "Order Placed",
        completed: true,
        timestamp: createdAt,
      },
      {
        stage: "CONFIRMED",
        title: "Order Confirmed",
        completed: currentIdx >= 1,
        timestamp:
          getHistoryTime("CONFIRMED") ?? (currentIdx >= 1 ? createdAt : null),
      },
      {
        stage: "PROCESSING",
        title: "Processing & Packed",
        completed: currentIdx >= 2,
        timestamp:
          getHistoryTime("PROCESSING") ??
          (currentIdx >= 2 ? (tracking.shippedAt ?? createdAt) : null),
      },
      {
        stage: "SHIPPED",
        title: "Shipped / In Transit",
        completed: currentIdx >= 3,
        timestamp: tracking.shippedAt ?? getHistoryTime("SHIPPED"),
      },
      {
        stage: "DELIVERED",
        title: "Delivered",
        completed: currentIdx >= 4,
        timestamp: tracking.deliveredAt ?? getHistoryTime("DELIVERED"),
      },
    ];
  }

  private formatOrderResponse(order: any, vendorId?: number) {
    const { customerNotes, tracking } = this.parseOrderNotes(order.notes);
    const timeline = this.buildTrackingTimeline(order, tracking);

    const vendorItems = vendorId
      ? (order.items || []).filter(
          (item: any) => item.product?.vendorId === vendorId,
        )
      : order.items || [];

    const formattedItems = vendorItems.map((item: any) => ({
      ...item,
      subtotal: +(item.unitPrice * item.quantity).toFixed(2),
    }));

    const vendorSubtotal = +formattedItems
      .reduce((sum: number, it: any) => sum + (it.subtotal || 0), 0)
      .toFixed(2);

    const vendorItemCount = formattedItems.reduce(
      (count: number, it: any) => count + (it.quantity || 0),
      0,
    );

    const filteredVendorOrders = vendorId && Array.isArray(order.vendorOrders)
      ? order.vendorOrders.filter((vo: any) => vo.vendorId === vendorId)
      : order.vendorOrders;

    return {
      ...order,
      ...(filteredVendorOrders !== undefined && {
        vendorOrders: filteredVendorOrders,
      }),
      notes: customerNotes,
      items: formattedItems,
      vendorSubtotal,
      vendorItemCount,
      tracking: {
        trackingNumber: tracking.trackingNumber,
        carrier: tracking.carrier,
        trackingUrl: tracking.trackingUrl,
        status: order.status,
        estimatedDelivery: tracking.estimatedDelivery,
        shippedAt: tracking.shippedAt,
        deliveredAt: tracking.deliveredAt,
        trackingNotes: tracking.trackingNotes,
        history: tracking.history || [],
        timeline,
      },
    };
  }

  // ─── Buyer ────────────────────────────────────────────────────────────────

  async placeOrder(userId: number, dto: PlaceOrderDto) {
    const cartItems = await this.cartService.getCartItems(userId);
    if (!cartItems || cartItems.length === 0) {
      throw new BadRequestException("Your cart is empty");
    }

    // International multi-vendor checkout when shippingCountryCode is provided
    if (
      dto.shippingCountryCode &&
      this.deliveryEligibilityService &&
      this.shippingCalculationService
    ) {
      return this.placeInternationalMultiVendorOrder(userId, dto, cartItems);
    }

    // Legacy checkout path (preserved for backward compatibility)
    let totalAmount = 0;
    const orderItems: {
      productId: number;
      variantId: number | null;
      vendorId?: number;
      productName: string;
      variantName: string | null;
      unitPrice: number;
      quantity: number;
    }[] = [];

    for (const item of cartItems) {
      const product = item.product;
      const variant = item.variant;

      const unitPrice = variant ? variant.price : product.basePrice;
      const availableStock = product.hasVariants
        ? (variant?.stock ?? 0)
        : product.stock;

      if (availableStock < item.quantity) {
        throw new BadRequestException(
          `Insufficient stock for "${product.name}"${variant ? ` (${variant.name})` : ""}. Available: ${availableStock}`,
        );
      }

      totalAmount += unitPrice * item.quantity;
      orderItems.push({
        productId: product.id,
        variantId: variant?.id ?? null,
        vendorId: product.vendorId,
        productName: product.name,
        variantName: variant?.name ?? null,
        unitPrice,
        quantity: item.quantity,
      });
    }

    // Initialize tracking history
    const initialTracking: StoredTrackingData = {
      trackingNumber: null,
      carrier: null,
      trackingUrl: null,
      estimatedDelivery: null,
      shippedAt: null,
      deliveredAt: null,
      trackingNotes: null,
      history: [
        {
          status: EcomOrderStatus.PENDING,
          carrier: null,
          trackingNumber: null,
          notes: "Order placed by customer",
          timestamp: new Date().toISOString(),
          updatedBy: "BUYER",
        },
      ],
    };

    const notesPayload = this.serializeOrderNotes(
      dto.notes || null,
      initialTracking,
    );

    // Create order + atomically deduct stock in a transaction
    const order = await this.prisma.$transaction(async (tx) => {
      // Deduct stock first using atomic compare-and-decrement when available
      for (const item of cartItems) {
        if (item.variant) {
          if (typeof (tx.ecomProductVariant as any)?.updateMany === "function") {
            const res = await tx.ecomProductVariant.updateMany({
              where: { id: item.variant.id, stock: { gte: item.quantity } },
              data: { stock: { decrement: item.quantity } },
            });
            if (res.count === 0) {
              throw new BadRequestException(
                `Insufficient stock for variant #${item.variant.id}`,
              );
            }
          } else {
            await tx.ecomProductVariant.update({
              where: { id: item.variant.id },
              data: { stock: { decrement: item.quantity } },
            });
          }
        } else {
          if (typeof (tx.ecomProduct as any)?.updateMany === "function") {
            const res = await tx.ecomProduct.updateMany({
              where: { id: item.productId, stock: { gte: item.quantity } },
              data: { stock: { decrement: item.quantity } },
            });
            if (res.count === 0) {
              throw new BadRequestException(
                `Insufficient stock for product #${item.productId}`,
              );
            }
          } else {
            await tx.ecomProduct.update({
              where: { id: item.productId },
              data: { stock: { decrement: item.quantity } },
            });
          }
        }
      }

      const newOrder = await tx.ecomOrder.create({
        data: {
          userId,
          totalAmount,
          notes: notesPayload,
          shippingName: dto.shippingName,
          shippingPhone: dto.shippingPhone,
          shippingAddress: dto.shippingAddress,
          shippingZipcode: dto.shippingZipcode,
          items: {
            create: orderItems.map(({ vendorId: _vid, ...rest }) => rest),
          },
        },
        include: ORDER_INCLUDE,
      });

      // Clear cart
      const cart = await tx.ecomCart.findUnique({ where: { userId } });
      if (cart) {
        await tx.ecomCartItem.deleteMany({ where: { cartId: cart.id } });
      }

      return newOrder;
    });

    // Notify each vendor whose products are included in this order (non-blocking)
    this.notifyVendorsOfNewOrder(order).catch((err) => {
      this.logger.error("Failed to notify vendors of new order:", err);
    });

    return this.formatOrderResponse(order);
  }

  private async placeInternationalMultiVendorOrder(
    userId: number,
    dto: PlaceOrderDto,
    cartItems: any[],
  ) {
    const destination: DestinationAddress = {
      countryCode: dto.shippingCountryCode!.trim().toUpperCase(),
      regionCode: dto.shippingRegionCode?.trim(),
      cityName: dto.shippingCity?.trim(),
      postalCode: dto.shippingZipcode?.trim(),
    };

    const productIds = [...new Set(cartItems.map((c) => c.productId))];
    const fullProducts = await this.prisma.ecomProduct.findMany({
      where: { id: { in: productIds } },
      include: { shippingProfile: true, vendor: true },
    });
    const productMap = new Map(fullProducts.map((p) => [p.id, p]));

    const selectionMap = new Map<string, number>();
    const vendorFallbackSelection = new Map<number, number>();
    for (const sel of dto.selectedShippingMethods ?? []) {
      if (sel.warehouseId !== undefined) {
        selectionMap.set(`${sel.vendorId}:${sel.warehouseId}`, sel.shippingMethodId);
      } else {
        vendorFallbackSelection.set(sel.vendorId, sel.shippingMethodId);
      }
    }

    const groups = new Map<
      string,
      {
        vendorId: number;
        warehouseId: number | null;
        isRemoteArea: boolean;
        currency: string;
        itemsSubtotal: Prisma.Decimal;
        calcItems: any[];
        lineItems: {
          cartItem: any;
          productName: string;
          variantName: string | null;
          vendorId: number;
          warehouseId: number | null;
          unitPriceDecimal: Prisma.Decimal;
          lineTotalDecimal: Prisma.Decimal;
          currency: string;
        }[];
      }
    >();

    const eligibilitySnapshot: any[] = [];

    // 1. Independently revalidate every item server-side
    for (const item of cartItems) {
      const fullProduct = productMap.get(item.productId) ?? item.product;
      const variant = item.variant;
      const elig = await this.deliveryEligibilityService!.checkProductEligibility({
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        destination,
        requireFullAddress: true,
      });

      eligibilitySnapshot.push({
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        deliverable: elig.deliverable,
        reason: elig.reason,
        warehouseId: elig.warehouseId,
      });

      if (!elig.deliverable) {
        throw new BadRequestException({
          message: elig.message,
          reason: elig.reason,
          productId: item.productId,
          variantId: item.variantId,
        });
      }

      const unitPriceDecimal = new Prisma.Decimal(
        elig.marketPrice ?? (variant ? variant.price : fullProduct.basePrice),
      ).toDecimalPlaces(2);
      const lineTotalDecimal = unitPriceDecimal
        .mul(item.quantity)
        .toDecimalPlaces(2);
      const currency = elig.currency || "USD";
      const warehouseId = elig.warehouseId ?? null;
      const key = `${elig.vendorId}:${warehouseId ?? 0}`;

      if (!groups.has(key)) {
        groups.set(key, {
          vendorId: elig.vendorId!,
          warehouseId,
          isRemoteArea: Boolean(elig.isRemoteArea),
          currency,
          itemsSubtotal: new Prisma.Decimal(0),
          calcItems: [],
          lineItems: [],
        });
      }

      const grp = groups.get(key)!;
      grp.itemsSubtotal = grp.itemsSubtotal.plus(lineTotalDecimal);
      grp.calcItems.push({
        product: fullProduct,
        variant,
        quantity: item.quantity,
        unitPriceDecimal,
        currency,
      });
      grp.lineItems.push({
        cartItem: item,
        productName: fullProduct.name,
        variantName: variant?.name ?? null,
        vendorId: elig.vendorId!,
        warehouseId,
        unitPriceDecimal,
        lineTotalDecimal,
        currency,
      });
    }

    // 2. Calculate shipping & customs per vendor/warehouse fulfilment group
    let grandSubtotal = new Prisma.Decimal(0);
    let grandShipping = new Prisma.Decimal(0);
    let grandCustoms = new Prisma.Decimal(0);
    const preparedVendorOrders: Array<{
      grp: any;
      quote: any;
      totalAmount: Prisma.Decimal;
      estimatedDelivery: Date;
    }> = [];

    for (const [key, grp] of groups.entries()) {
      const quotes =
        await this.shippingCalculationService!.calculateShippingOptions({
          vendorId: grp.vendorId,
          warehouseId: grp.warehouseId,
          destination,
          items: grp.calcItems,
          isRemoteArea: grp.isRemoteArea,
        });

      if (quotes.length === 0) {
        throw new BadRequestException(
          `No valid shipping method available for vendor #${grp.vendorId} to ${destination.countryCode}`,
        );
      }

      const requestedMethodId =
        selectionMap.get(key) ?? vendorFallbackSelection.get(grp.vendorId);
      const chosenQuote = requestedMethodId
        ? quotes.find((q) => q.shippingMethodId === requestedMethodId)
        : quotes[0];

      if (!chosenQuote) {
        throw new BadRequestException(
          `Requested shipping method #${requestedMethodId} is invalid or unavailable for vendor #${grp.vendorId}`,
        );
      }

      const shippingAmount = new Prisma.Decimal(chosenQuote.shippingAmount);
      const customsDutyAmount = new Prisma.Decimal(chosenQuote.customsDutyAmount);
      const groupTotal = grp.itemsSubtotal
        .plus(shippingAmount)
        .plus(customsDutyAmount)
        .toDecimalPlaces(2);

      grandSubtotal = grandSubtotal.plus(grp.itemsSubtotal);
      grandShipping = grandShipping.plus(shippingAmount);
      grandCustoms = grandCustoms.plus(customsDutyAmount);

      preparedVendorOrders.push({
        grp,
        quote: chosenQuote,
        totalAmount: groupTotal,
        estimatedDelivery: new Date(
          Date.now() + (chosenQuote.estimatedMaxDays || 7) * 86400000,
        ),
      });
    }

    const grandTotal = grandSubtotal
      .plus(grandShipping)
      .plus(grandCustoms)
      .toDecimalPlaces(2);
    const orderCurrency = preparedVendorOrders[0]?.grp.currency || "USD";

    const initialTracking: StoredTrackingData = {
      trackingNumber: null,
      carrier: null,
      trackingUrl: null,
      estimatedDelivery: null,
      shippedAt: null,
      deliveredAt: null,
      trackingNotes: null,
      history: [
        {
          status: EcomOrderStatus.PENDING,
          carrier: null,
          trackingNumber: null,
          notes: "Multi-vendor order placed by customer",
          timestamp: new Date().toISOString(),
          updatedBy: "BUYER",
        },
      ],
    };

    const notesPayload = this.serializeOrderNotes(
      dto.notes || null,
      initialTracking,
    );

    // 3. Atomic transaction: reserve/deduct stock conditionally & create parent + sub-orders
    const order = await this.prisma.$transaction(async (tx) => {
      for (const { grp } of preparedVendorOrders) {
        for (const li of grp.lineItems) {
          const item = li.cartItem;

          if (li.warehouseId !== null && (tx as any).productInventory) {
            const variantKey = item.variantId ?? 0;
            const invRow = await tx.productInventory.findUnique({
              where: {
                warehouseId_productId_variantKey: {
                  warehouseId: li.warehouseId,
                  productId: item.productId,
                  variantKey,
                },
              },
            });
            if (
              !invRow ||
              !invRow.isActive ||
              invRow.quantity - invRow.reservedQuantity < item.quantity
            ) {
              throw new BadRequestException(
                `Insufficient inventory for "${li.productName}" at warehouse #${li.warehouseId}`,
              );
            }

            const decRes = await tx.productInventory.updateMany({
              where: {
                id: invRow.id,
                isActive: true,
                quantity: { gte: invRow.reservedQuantity + item.quantity },
              },
              data: { quantity: { decrement: item.quantity } },
            });
            if (decRes.count === 0) {
              throw new BadRequestException(
                `Insufficient inventory for "${li.productName}" (concurrent checkout prevented)`,
              );
            }
          }

          // Keep legacy variant/product stock synchronized atomically
          if (item.variantId) {
            const vRes = await tx.ecomProductVariant.updateMany({
              where: { id: item.variantId, stock: { gte: item.quantity } },
              data: { stock: { decrement: item.quantity } },
            });
            if (vRes.count === 0 && li.warehouseId === null) {
              throw new BadRequestException(
                `Insufficient stock for variant #${item.variantId} (concurrent checkout prevented)`,
              );
            }
          } else {
            const pRes = await tx.ecomProduct.updateMany({
              where: { id: item.productId, stock: { gte: item.quantity } },
              data: { stock: { decrement: item.quantity } },
            });
            if (pRes.count === 0 && li.warehouseId === null) {
              throw new BadRequestException(
                `Insufficient stock for product #${item.productId} (concurrent checkout prevented)`,
              );
            }
          }
        }
      }

      const parentOrder = await tx.ecomOrder.create({
        data: {
          userId,
          totalAmount: Number(grandTotal.toFixed(2)),
          currency: orderCurrency,
          subtotalDecimal: grandSubtotal.toDecimalPlaces(2),
          shippingTotalDecimal: grandShipping.toDecimalPlaces(2),
          customsDutyTotalDecimal: grandCustoms.toDecimalPlaces(2),
          grandTotalDecimal: grandTotal,
          deliveryEligibilitySnapshot: JSON.stringify(eligibilitySnapshot),
          notes: notesPayload,
          shippingName: dto.shippingName,
          shippingPhone: dto.shippingPhone,
          shippingAddress: dto.shippingAddress,
          shippingAddressLine2: dto.shippingAddressLine2,
          shippingCity: dto.shippingCity,
          shippingRegionCode: dto.shippingRegionCode,
          shippingCountryCode: destination.countryCode,
          shippingZipcode: dto.shippingZipcode,
        },
      });

      for (const voPlan of preparedVendorOrders) {
        const { grp, quote, totalAmount, estimatedDelivery } = voPlan;
        const orderReference = `ORD-${parentOrder.id}-V${grp.vendorId}-${grp.warehouseId ?? 0}`;

        const vendorOrder = await tx.vendorOrder.create({
          data: {
            orderReference,
            parentOrderId: parentOrder.id,
            vendorId: grp.vendorId,
            warehouseId: grp.warehouseId,
            shippingMethodId: quote.shippingMethodId,
            status: EcomOrderStatus.PENDING,
            currency: grp.currency,
            itemsSubtotal: grp.itemsSubtotal.toDecimalPlaces(2),
            shippingAmount: new Prisma.Decimal(quote.shippingAmount),
            customsDutyAmount: new Prisma.Decimal(quote.customsDutyAmount),
            totalAmount,
            shippingMethodName: quote.name,
            estimatedDelivery,
          },
        });

        await tx.ecomOrderItem.createMany({
          data: grp.lineItems.map((li: any) => ({
            orderId: parentOrder.id,
            vendorOrderId: vendorOrder.id,
            vendorId: li.vendorId,
            warehouseId: li.warehouseId,
            productId: li.cartItem.productId,
            variantId: li.cartItem.variantId ?? null,
            productName: li.productName,
            variantName: li.variantName,
            unitPrice: Number(li.unitPriceDecimal.toFixed(2)),
            unitPriceDecimal: li.unitPriceDecimal,
            lineTotalDecimal: li.lineTotalDecimal,
            currency: li.currency,
            quantity: li.cartItem.quantity,
          })),
        });
      }

      const cart = await tx.ecomCart.findUnique({ where: { userId } });
      if (cart) {
        await tx.ecomCartItem.deleteMany({ where: { cartId: cart.id } });
      }

      return tx.ecomOrder.findUniqueOrThrow({
        where: { id: parentOrder.id },
        include: ORDER_INCLUDE,
      });
    });

    this.notifyVendorsOfNewOrder(order).catch((err) => {
      this.logger.error("Failed to notify vendors of new order:", err);
    });

    return this.formatOrderResponse(order);
  }

  async getMyOrders(userId: number, query: OrderQueryDto) {
    const { status, page = 1, limit = 20 } = query;
    const skip = (page - 1) * limit;

    const where: any = { userId, ...(status && { status }) };

    const [orders, total] = await Promise.all([
      this.prisma.ecomOrder.findMany({
        where,
        skip,
        take: limit,
        include: ORDER_INCLUDE,
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.ecomOrder.count({ where }),
    ]);

    return {
      data: orders.map((order) => this.formatOrderResponse(order)),
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    };
  }

  async getOrderDetail(userId: number, orderId: number) {
    const order = await this.prisma.ecomOrder.findFirst({
      where: { id: orderId, userId },
      include: ORDER_INCLUDE,
    });
    if (!order) throw new NotFoundException("Order not found");
    return this.formatOrderResponse(order);
  }

  async getBuyerOrderTracking(userId: number, orderId: number) {
    const order = await this.prisma.ecomOrder.findFirst({
      where: { id: orderId, userId },
      include: ORDER_INCLUDE,
    });
    if (!order) throw new NotFoundException("Order not found");

    const formatted = this.formatOrderResponse(order);
    return {
      orderId: order.id,
      status: order.status,
      totalAmount: order.totalAmount,
      shippingName: order.shippingName,
      shippingAddress: order.shippingAddress,
      shippingZipcode: order.shippingZipcode,
      createdAt: order.createdAt,
      tracking: formatted.tracking,
    };
  }

  async cancelOrder(userId: number, orderId: number) {
    const order = await this.prisma.ecomOrder.findFirst({
      where: { id: orderId, userId },
      include: { items: { include: { variant: true, product: true } } },
    });
    if (!order) throw new NotFoundException("Order not found");

    const cancellableStatuses: EcomOrderStatus[] = [
      EcomOrderStatus.PENDING,
      EcomOrderStatus.CONFIRMED,
    ];
    if (!cancellableStatuses.includes(order.status as EcomOrderStatus)) {
      throw new BadRequestException("Order cannot be cancelled at this stage");
    }

    const { customerNotes, tracking } = this.parseOrderNotes(order.notes);
    tracking.history = tracking.history || [];
    tracking.history.push({
      status: EcomOrderStatus.CANCELLED,
      notes: "Order cancelled by customer",
      timestamp: new Date().toISOString(),
      updatedBy: "BUYER",
    });
    const updatedNotes = this.serializeOrderNotes(customerNotes, tracking);

    // Restore stock & cancel child vendor sub-orders
    await this.prisma.$transaction(async (tx) => {
      await tx.ecomOrder.update({
        where: { id: orderId },
        data: {
          status: EcomOrderStatus.CANCELLED,
          notes: updatedNotes,
        },
      });

      if ((tx as any).vendorOrder?.updateMany) {
        await tx.vendorOrder.updateMany({
          where: { parentOrderId: orderId },
          data: { status: EcomOrderStatus.CANCELLED },
        });
      }

      for (const item of order.items) {
        if ((item as any).warehouseId && (tx as any).productInventory?.updateMany) {
          await tx.productInventory.updateMany({
            where: {
              warehouseId: (item as any).warehouseId,
              productId: item.productId,
              variantKey: item.variantId ?? 0,
            },
            data: { quantity: { increment: item.quantity } },
          });
        }

        if (item.variantId) {
          await tx.ecomProductVariant.update({
            where: { id: item.variantId },
            data: { stock: { increment: item.quantity } },
          });
        } else {
          await tx.ecomProduct.update({
            where: { id: item.productId },
            data: { stock: { increment: item.quantity } },
          });
        }
      }
    });

    // Notify affected vendors asynchronously (non-blocking)
    this.notifyVendorsOfCancelledOrder(order).catch((err) => {
      this.logger.error("Failed to notify vendors of cancelled order:", err);
    });

    return { success: true, message: "Order cancelled successfully" };
  }

  // ─── Vendor: View Incoming Order Requests ──────────────────────────────────

  async getVendorOrders(userId: number, query: VendorOrderQueryDto) {
    const vendor = await this.vendorService.getVendorByUserId(userId);
    if (!vendor) throw new ForbiddenException("Vendor profile not found");

    const { status, search, startDate, endDate, page = 1, limit = 20 } = query;
    const skip = (page - 1) * limit;

    const where: any = {
      items: { some: { product: { vendorId: vendor.id } } },
      ...(status && { status }),
    };

    // Date range filter
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate);
      if (endDate) where.createdAt.lte = new Date(endDate);
    }

    // Search filter across order ID, buyer, and shipping fields
    if (search && search.trim().length > 0) {
      const term = search.trim();
      const numericId = parseInt(term, 10);
      const orClauses: any[] = [
        { shippingName: { contains: term } },
        { shippingPhone: { contains: term } },
        { shippingAddress: { contains: term } },
        { shippingZipcode: { contains: term } },
        { user: { name: { contains: term } } },
        { user: { email: { contains: term } } },
        { user: { phone: { contains: term } } },
      ];
      if (!isNaN(numericId)) {
        orClauses.push({ id: numericId });
      }
      where.AND = [{ OR: orClauses }];
    }

    const [orders, total] = await Promise.all([
      this.prisma.ecomOrder.findMany({
        where,
        skip,
        take: limit,
        include: {
          user: { select: { id: true, name: true, email: true, phone: true } },
          items: {
            where: { product: { vendorId: vendor.id } },
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  basePrice: true,
                  vendorId: true,
                  images: {
                    select: { id: true, url: true, isPrimary: true },
                    orderBy: { isPrimary: "desc" },
                  },
                },
              },
              variant: {
                select: {
                  id: true,
                  name: true,
                  price: true,
                  images: {
                    select: { id: true, url: true, isPrimary: true },
                    orderBy: { sortOrder: "asc" },
                  },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.ecomOrder.count({ where }),
    ]);

    return {
      data: orders.map((order) => this.formatOrderResponse(order, vendor.id)),
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    };
  }

  // ─── Vendor: Order Details Page Endpoint ──────────────────────────────────

  async getVendorOrderDetail(userId: number, orderId: number) {
    const vendor = await this.vendorService.getVendorByUserId(userId);
    if (!vendor) throw new ForbiddenException("Vendor profile not found");

    // Fetch order with all items to inspect
    const order = await this.prisma.ecomOrder.findUnique({
      where: { id: orderId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            profilePhoto: true,
          },
        },
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                description: true,
                basePrice: true,
                stock: true,
                vendorId: true,
                images: {
                  select: { id: true, url: true, isPrimary: true },
                  orderBy: { isPrimary: "desc" },
                },
                category: { select: { id: true, name: true } },
              },
            },
            variant: {
              select: {
                id: true,
                name: true,
                sku: true,
                price: true,
                images: {
                  select: { id: true, url: true, isPrimary: true },
                  orderBy: { sortOrder: "asc" },
                },
              },
            },
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException("Order not found");
    }

    // Verify this vendor owns items in this order
    const vendorHasItems = order.items.some(
      (item) => item.product?.vendorId === vendor.id,
    );
    if (!vendorHasItems) {
      throw new ForbiddenException(
        "You do not have permission to view this order",
      );
    }

    const isMultiVendorOrder = order.items.some(
      (item) => item.product?.vendorId !== vendor.id,
    );

    const formatted = this.formatOrderResponse(order, vendor.id);

    return {
      ...formatted,
      vendor: {
        id: vendor.id,
        storeName: vendor.storeName,
        zipcode: vendor.zipcode,
      },
      isMultiVendorOrder,
    };
  }

  // ─── Vendor / Admin: Manually Update Order Tracking ────────────────────────

  async updateOrderTracking(
    userId: number,
    orderId: number,
    dto: UpdateOrderTrackingDto,
    isAdmin = false,
  ) {
    let vendor: any = null;

    if (!isAdmin) {
      vendor = await this.vendorService.getVendorByUserId(userId);
      if (!vendor) throw new ForbiddenException("Vendor profile not found");
    }

    const order = await this.prisma.ecomOrder.findUnique({
      where: { id: orderId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            fcmToken: true,
          },
        },
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                basePrice: true,
                vendorId: true,
                images: {
                  select: { id: true, url: true, isPrimary: true },
                  orderBy: { isPrimary: "desc" },
                },
              },
            },
            variant: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!order) throw new NotFoundException("Order not found");

    if (!isAdmin) {
      const hasVendorProducts = order.items.some(
        (item) => item.product?.vendorId === vendor.id,
      );
      if (!hasVendorProducts) {
        throw new ForbiddenException(
          "You do not have permission to update tracking for this order",
        );
      }
    }

    if (
      order.status === EcomOrderStatus.CANCELLED ||
      order.status === EcomOrderStatus.REFUNDED
    ) {
      throw new BadRequestException(
        `Cannot update tracking for an order that is ${order.status}`,
      );
    }

    const { customerNotes, tracking } = this.parseOrderNotes(order.notes);

    // Apply tracking updates
    if (dto.trackingNumber !== undefined) {
      tracking.trackingNumber = dto.trackingNumber;
    }
    if (dto.carrier !== undefined) {
      tracking.carrier = dto.carrier;
    }
    if (dto.trackingUrl !== undefined) {
      tracking.trackingUrl = dto.trackingUrl;
    }
    if (dto.estimatedDelivery !== undefined) {
      tracking.estimatedDelivery = dto.estimatedDelivery;
    }
    if (dto.shippedAt !== undefined) {
      tracking.shippedAt = dto.shippedAt;
    }
    if (dto.deliveredAt !== undefined) {
      tracking.deliveredAt = dto.deliveredAt;
    }
    if (dto.trackingNotes !== undefined) {
      tracking.trackingNotes = dto.trackingNotes;
    }

    // Determine new status
    let newStatus = dto.status || (order.status as EcomOrderStatus);

    // If tracking number was provided and order is in PENDING/CONFIRMED, auto-promote to SHIPPED
    if (
      !dto.status &&
      dto.trackingNumber &&
      (order.status === EcomOrderStatus.PENDING ||
        order.status === EcomOrderStatus.CONFIRMED ||
        order.status === EcomOrderStatus.PROCESSING)
    ) {
      newStatus = EcomOrderStatus.SHIPPED;
    }

    // Automatically set shippedAt / deliveredAt dates if transitioning
    if (newStatus === EcomOrderStatus.SHIPPED && !tracking.shippedAt) {
      tracking.shippedAt = new Date().toISOString();
    }
    if (newStatus === EcomOrderStatus.DELIVERED && !tracking.deliveredAt) {
      tracking.deliveredAt = new Date().toISOString();
    }

    // Append to tracking history
    tracking.history = tracking.history || [];
    tracking.history.push({
      status: newStatus,
      carrier: tracking.carrier,
      trackingNumber: tracking.trackingNumber,
      notes:
        dto.trackingNotes ||
        `Status updated to ${newStatus}${tracking.carrier ? ` via ${tracking.carrier}` : ""}`,
      timestamp: new Date().toISOString(),
      updatedBy: isAdmin
        ? "ADMIN"
        : `VENDOR (${vendor?.storeName || "Seller"})`,
    });

    const serializedNotes = this.serializeOrderNotes(customerNotes, tracking);

    const updatedOrder = await this.prisma.ecomOrder.update({
      where: { id: orderId },
      data: {
        status: newStatus,
        notes: serializedNotes,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            fcmToken: true,
          },
        },
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                basePrice: true,
                vendorId: true,
                images: {
                  select: { id: true, url: true, isPrimary: true },
                  orderBy: { isPrimary: "desc" },
                },
              },
            },
            variant: { select: { id: true, name: true } },
          },
        },
      },
    });

    // Notify buyer asynchronously
    this.notifyBuyerOfTrackingUpdate(
      updatedOrder,
      newStatus,
      tracking,
      vendor?.storeName,
    ).catch((err) => {
      this.logger.error("Failed to notify buyer of tracking update:", err);
    });

    return this.formatOrderResponse(updatedOrder, vendor?.id);
  }

  /**
   * Helper to send tracking notification to buyer via Email and Push Notification
   */
  private async notifyBuyerOfTrackingUpdate(
    order: any,
    status: EcomOrderStatus,
    tracking: StoredTrackingData,
    storeName?: string,
  ): Promise<void> {
    if (!order.user) return;

    const buyerName = order.user.name || "Valued Customer";
    const buyerEmail = order.user.email;
    const buyerFcmToken = order.user.fcmToken;

    const trackingInfo = tracking.trackingNumber
      ? `Tracking Number: ${tracking.trackingNumber} (${tracking.carrier || "Courier"})`
      : "";

    // Send email
    if (buyerEmail) {
      try {
        await this.mailService.sendEmail({
          to: buyerEmail,
          subject: `Order #${order.id} Status Update: ${status}`,
          html: `
            <h2>Hello ${buyerName},</h2>
            <p>Your order <strong>#${order.id}</strong> has been updated.</p>
            <p><strong>Status:</strong> ${status}</p>
            ${storeName ? `<p><strong>Seller:</strong> ${storeName}</p>` : ""}
            ${
              tracking.carrier
                ? `<p><strong>Carrier:</strong> ${tracking.carrier}</p>`
                : ""
            }
            ${
              tracking.trackingNumber
                ? `<p><strong>Tracking Number:</strong> ${tracking.trackingNumber}</p>`
                : ""
            }
            ${
              tracking.trackingUrl
                ? `<p><a href="${tracking.trackingUrl}" style="background:#2563eb;color:#fff;padding:8px 16px;text-decoration:none;border-radius:4px;display:inline-block;">Track Your Order</a></p>`
                : ""
            }
            ${
              tracking.estimatedDelivery
                ? `<p><strong>Estimated Delivery:</strong> ${new Date(tracking.estimatedDelivery).toLocaleDateString()}</p>`
                : ""
            }
            ${
              tracking.trackingNotes
                ? `<p><strong>Note:</strong> ${tracking.trackingNotes}</p>`
                : ""
            }
            <br>
            <p>Thank you for shopping with Mom's Milk!</p>
          `,
        });
      } catch (err) {
        this.logger.warn(`Failed to send tracking email to ${buyerEmail}:`, err);
      }
    }

    // Send push notification
    if (buyerFcmToken) {
      try {
        await this.firebaseService.sendNotification({
          token: buyerFcmToken,
          notification: {
            title: `Order #${order.id}: ${status}`,
            body: tracking.trackingNumber
              ? `Your package has been updated with tracking #${tracking.trackingNumber}`
              : `Your order status is now ${status}`,
          },
          data: {
            type: "ORDER_TRACKING_UPDATE",
            orderId: order.id.toString(),
            status,
            trackingNumber: tracking.trackingNumber || "",
          },
        });
      } catch (err) {
        this.logger.warn(
          `Failed to send FCM push to user ${order.user.id}:`,
          err,
        );
      }
    }
  }

  /**
   * Resolve currency symbol from ZipCode country (India -> ₹, default -> $).
   */
  private currencySymbolFromCountry(country?: string | null): string {
    if (!country) return "$";
    const normalized = country.trim().toLowerCase();
    if (normalized === "india" || normalized === "in") return "₹";
    return "$";
  }

  private groupOrderItemsByVendor(items: any[] = []): Map<number, any[]> {
    const itemsByVendor = new Map<number, any[]>();
    for (const item of items) {
      const vendorId = item.product?.vendorId;
      if (!vendorId) continue;
      const list = itemsByVendor.get(vendorId) ?? [];
      list.push(item);
      itemsByVendor.set(vendorId, list);
    }
    return itemsByVendor;
  }

  private async fetchActiveVendors(vendorIds: number[]) {
    if (vendorIds.length === 0) return [];
    return this.prisma.vendor.findMany({
      where: {
        id: { in: vendorIds },
        isActive: true,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            fcmToken: true,
            isActive: true,
          },
        },
      },
    });
  }

  private createVendorInAppNotification(data: {
    userId: number;
    vendorId: number;
    title: string;
    message: string;
    type: string;
    orderId: number;
  }) {
    return this.prisma.requestNotification
      .create({
        data: {
          userId: data.userId,
          title: data.title,
          message: data.message,
          type: data.type,
          orderId: data.orderId,
        },
      })
      .catch((err) => {
        this.logger.warn(
          `Failed to create in-app notification for vendor ${data.vendorId} (user ${data.userId}):`,
          err,
        );
      });
  }

  /**
   * Notify each vendor whose products are included in a newly placed order
   * via in-app notification list, email, and Firebase push notification.
   */
  private async notifyVendorsOfNewOrder(order: any): Promise<void> {
    const itemsByVendor = this.groupOrderItemsByVendor(order.items);
    if (itemsByVendor.size === 0) return;

    const vendors = await this.fetchActiveVendors(Array.from(itemsByVendor.keys()));
    if (!vendors || vendors.length === 0) return;

    // Batch-resolve currency symbols from vendor zipcodes
    const uniqueZipcodes = Array.from(
      new Set(vendors.map((v) => v.zipcode).filter(Boolean)),
    );
    const countryByZip = new Map<string, string>();
    if (uniqueZipcodes.length > 0) {
      const zipRows = await this.prisma.zipCode.findMany({
        where: { zipcode: { in: uniqueZipcodes } },
        select: { zipcode: true, country: true },
      });
      for (const z of zipRows) {
        countryByZip.set(z.zipcode, z.country);
      }
    }

    const { customerNotes } = this.parseOrderNotes(order.notes);
    const buyerName =
      order.shippingName || order.user?.name || "A customer";
    const buyerPhone = order.shippingPhone || order.user?.phone || null;

    for (const vendor of vendors) {
      if (!vendor.user || !vendor.user.isActive) continue;

      const vendorItems = itemsByVendor.get(vendor.id) ?? [];
      if (vendorItems.length === 0) continue;

      const vendorSubtotal = +vendorItems
        .reduce(
          (sum: number, item: any) =>
            sum + Number(item.unitPrice) * Number(item.quantity),
          0,
        )
        .toFixed(2);
      const vendorItemCount = vendorItems.reduce(
        (count: number, item: any) => count + Number(item.quantity),
        0,
      );
      const currencySymbol = this.currencySymbolFromCountry(
        countryByZip.get(vendor.zipcode),
      );

      const itemLabel = vendorItemCount === 1 ? "item" : "items";
      const notificationTitle = `New Order #${order.id} Received!`;
      const notificationBody = `${buyerName} ordered ${vendorItemCount} ${itemLabel} (${currencySymbol}${vendorSubtotal.toFixed(2)}) from ${vendor.storeName}`;

      const tasks: Promise<unknown>[] = [
        // Persist in-app notification in notification list
        this.createVendorInAppNotification({
          userId: vendor.user.id,
          vendorId: vendor.id,
          title: notificationTitle,
          message: notificationBody,
          type: "VENDOR_NEW_ORDER",
          orderId: order.id,
        }),
      ];

      // Email notification to vendor
      if (vendor.user.email) {
        tasks.push(
          this.mailService
            .sendVendorNewOrderEmail({
              vendorEmail: vendor.user.email,
              vendorName: vendor.user.name || vendor.storeName,
              storeName: vendor.storeName,
              orderId: order.id,
              orderDate: order.createdAt || new Date(),
              buyerName,
              buyerPhone,
              shippingAddress: order.shippingAddress,
              shippingZipcode: order.shippingZipcode,
              customerNotes,
              currencySymbol,
              vendorSubtotal,
              items: vendorItems.map((item: any) => ({
                productName: item.productName,
                variantName: item.variantName,
                unitPrice: item.unitPrice,
                quantity: item.quantity,
              })),
            })
            .catch((err) => {
              this.logger.warn(
                `Failed to send new order email to vendor ${vendor.id} (${vendor.user.email}):`,
                err,
              );
            }),
        );
      }

      // Push notification to vendor
      if (vendor.user.fcmToken) {
        tasks.push(
          this.firebaseService
            .sendNotification({
              token: vendor.user.fcmToken,
              notification: {
                title: notificationTitle,
                body: notificationBody,
              },
              data: {
                type: "VENDOR_NEW_ORDER",
                orderId: order.id.toString(),
                vendorId: vendor.id.toString(),
                storeName: vendor.storeName,
                itemCount: vendorItemCount.toString(),
                subtotal: vendorSubtotal.toFixed(2),
                clickAction: "VENDOR_ORDER_DETAIL",
              },
            })
            .catch((err) => {
              this.logger.warn(
                `Failed to send new order FCM push to vendor ${vendor.id} (user ${vendor.user.id}):`,
                err,
              );
            }),
        );
      }

      await Promise.allSettled(tasks);
    }
  }

  /**
   * Notify each affected vendor when a customer cancels an order
   * via in-app notification list and FCM push (if available).
   */
  private async notifyVendorsOfCancelledOrder(order: any): Promise<void> {
    const itemsByVendor = this.groupOrderItemsByVendor(order.items);
    if (itemsByVendor.size === 0) return;

    const vendors = await this.fetchActiveVendors(Array.from(itemsByVendor.keys()));
    if (!vendors || vendors.length === 0) return;

    for (const vendor of vendors) {
      if (!vendor.user || !vendor.user.isActive) continue;

      const title = `Order #${order.id} Cancelled`;
      const body = `Customer cancelled order #${order.id} for ${vendor.storeName}.`;

      const tasks: Promise<unknown>[] = [
        this.createVendorInAppNotification({
          userId: vendor.user.id,
          vendorId: vendor.id,
          title,
          message: body,
          type: "VENDOR_ORDER_CANCELLED",
          orderId: order.id,
        }),
      ];

      if (vendor.user.fcmToken) {
        tasks.push(
          this.firebaseService
            .sendNotification({
              token: vendor.user.fcmToken,
              notification: { title, body },
              data: {
                type: "VENDOR_ORDER_CANCELLED",
                orderId: order.id.toString(),
                vendorId: vendor.id.toString(),
                storeName: vendor.storeName,
                clickAction: "VENDOR_ORDER_DETAIL",
              },
            })
            .catch((err) => {
              this.logger.warn(
                `Failed to send cancelled order FCM push to vendor ${vendor.id} (user ${vendor.user.id}):`,
                err,
              );
            }),
        );
      }

      await Promise.allSettled(tasks);
    }
  }

  // ─── Vendor: Notification List ─────────────────────────────────────────────

  private vendorNotificationWhere(userId: number) {
    return {
      userId,
      OR: [{ orderId: { not: null } }, { type: { startsWith: "VENDOR_" } }],
    };
  }

  async getVendorNotifications(
    userId: number,
    query: VendorNotificationQueryDto = {},
  ) {
    const vendor = await this.vendorService.getVendorByUserId(userId);
    if (!vendor) throw new ForbiddenException("Vendor profile not found");

    const { page = 1, limit = 20, unreadOnly } = query;
    const skip = (page - 1) * limit;
    const baseWhere = this.vendorNotificationWhere(userId);
    const where: any = unreadOnly ? { ...baseWhere, isRead: false } : baseWhere;

    const [notifications, total, unreadCount] = await Promise.all([
      this.prisma.requestNotification.findMany({
        where,
        include: {
          order: {
            select: {
              id: true,
              status: true,
              shippingName: true,
              createdAt: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      this.prisma.requestNotification.count({ where }),
      this.prisma.requestNotification.count({
        where: { ...baseWhere, isRead: false },
      }),
    ]);

    return {
      data: notifications.map((n) => ({
        id: n.id,
        title: n.title,
        message: n.message,
        type: n.type,
        isRead: n.isRead,
        sentAt: n.sentAt,
        createdAt: n.createdAt,
        orderId: n.orderId,
        order: n.order,
      })),
      unreadCount,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    };
  }

  async markVendorNotificationAsRead(userId: number, notificationId: number) {
    const vendor = await this.vendorService.getVendorByUserId(userId);
    if (!vendor) throw new ForbiddenException("Vendor profile not found");

    const notification = await this.prisma.requestNotification.findFirst({
      where: {
        id: notificationId,
        ...this.vendorNotificationWhere(userId),
      },
    });
    if (!notification) throw new NotFoundException("Notification not found");

    return this.prisma.requestNotification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });
  }

  async markAllVendorNotificationsAsRead(userId: number) {
    const vendor = await this.vendorService.getVendorByUserId(userId);
    if (!vendor) throw new ForbiddenException("Vendor profile not found");

    const result = await this.prisma.requestNotification.updateMany({
      where: {
        ...this.vendorNotificationWhere(userId),
        isRead: false,
      },
      data: { isRead: true },
    });

    return {
      success: true,
      updatedCount: result.count,
    };
  }

  // ─── Vendor: Orders Summary / Dashboard Stats ───────────────────────────────

  async getVendorOrderSummary(userId: number) {
    const vendor = await this.vendorService.getVendorByUserId(userId);
    if (!vendor) throw new ForbiddenException("Vendor profile not found");

    // Fetch all orders containing products for this vendor
    const orders = await this.prisma.ecomOrder.findMany({
      where: {
        items: { some: { product: { vendorId: vendor.id } } },
      },
      include: {
        items: {
          where: { product: { vendorId: vendor.id } },
          select: { unitPrice: true, quantity: true },
        },
      },
    });

    let pendingOrders = 0;
    let confirmedOrders = 0;
    let processingOrders = 0;
    let shippedOrders = 0;
    let deliveredOrders = 0;
    let cancelledOrders = 0;
    let totalRevenue = 0;

    for (const ord of orders) {
      switch (ord.status) {
        case EcomOrderStatus.PENDING:
          pendingOrders++;
          break;
        case EcomOrderStatus.CONFIRMED:
          confirmedOrders++;
          break;
        case EcomOrderStatus.PROCESSING:
          processingOrders++;
          break;
        case EcomOrderStatus.SHIPPED:
          shippedOrders++;
          break;
        case EcomOrderStatus.DELIVERED:
          deliveredOrders++;
          break;
        case EcomOrderStatus.CANCELLED:
        case EcomOrderStatus.REFUNDED:
          cancelledOrders++;
          break;
      }

      // Add revenue if not cancelled or refunded
      if (
        ord.status !== EcomOrderStatus.CANCELLED &&
        ord.status !== EcomOrderStatus.REFUNDED
      ) {
        const orderRev = ord.items.reduce(
          (sum, it) => sum + it.unitPrice * it.quantity,
          0,
        );
        totalRevenue += orderRev;
      }
    }

    return {
      totalOrders: orders.length,
      pendingOrders,
      confirmedOrders,
      processingOrders,
      shippedOrders,
      deliveredOrders,
      cancelledOrders,
      totalRevenue: +totalRevenue.toFixed(2),
    };
  }

  // ─── Update Order Status (General) ─────────────────────────────────────────

  async updateOrderStatus(
    userId: number,
    orderId: number,
    dto: UpdateOrderStatusDto,
    isAdmin = false,
  ) {
    // Delegate to updateOrderTracking with just the status
    return this.updateOrderTracking(userId, orderId, { status: dto.status }, isAdmin);
  }

  // ─── Admin ────────────────────────────────────────────────────────────────

  async adminGetAllOrders(query: OrderQueryDto) {
    const { status, page = 1, limit = 20 } = query;
    const skip = (page - 1) * limit;
    const where: any = { ...(status && { status }) };

    const [orders, total] = await Promise.all([
      this.prisma.ecomOrder.findMany({
        where,
        skip,
        take: limit,
        include: ORDER_INCLUDE,
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.ecomOrder.count({ where }),
    ]);

    return {
      data: orders.map((order) => this.formatOrderResponse(order)),
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    };
  }
}
