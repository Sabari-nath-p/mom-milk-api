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
import { ProductMarketService } from "./product-market.service";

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
    @Optional() private productMarketService?: ProductMarketService,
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

    return {
      ...order,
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
    const cartRecord =
      typeof (this.cartService as any).getCartWithDestination === "function"
        ? await this.cartService.getCartWithDestination(userId)
        : null;

    const cartItems =
      cartRecord?.items ?? (await this.cartService.getCartItems(userId));
    if (!cartItems || cartItems.length === 0) {
      throw new BadRequestException("Your cart is empty");
    }

    const effectiveCountryCode =
      dto.shippingCountryCode ?? cartRecord?.countryCode ?? undefined;

    // Simplified multinational market-validated checkout when country is specified or saved on cart
    if (effectiveCountryCode && this.productMarketService) {
      return this.placeMarketValidatedOrder(
        userId,
        {
          ...dto,
          shippingCountryCode: effectiveCountryCode,
          shippingRegionCode:
            dto.shippingRegionCode ?? cartRecord?.regionCode ?? undefined,
          shippingCity: dto.shippingCity ?? cartRecord?.cityName ?? undefined,
          shippingZipcode:
            dto.shippingZipcode ?? cartRecord?.postalCode ?? undefined,
        },
        cartItems,
      );
    }

    // Legacy single-country checkout flow (preserved for backward compatibility)
    let totalAmount = 0;
    const orderItems: {
      productId: number;
      variantId: number | null;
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
        productName: product.name,
        variantName: variant?.name ?? null,
        unitPrice,
        quantity: item.quantity,
      });
    }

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

    const order = await this.prisma.$transaction(async (tx) => {
      for (const item of cartItems) {
        await this.deductInventoryAtomically(tx, item);
      }

      const newOrder = await tx.ecomOrder.create({
        data: {
          userId,
          totalAmount,
          notes: notesPayload,
          shippingName: dto.shippingName,
          shippingPhone: dto.shippingPhone,
          shippingAddress: dto.shippingAddress,
          shippingAddressLine2: dto.shippingAddressLine2,
          shippingCity: dto.shippingCity,
          shippingRegionCode: dto.shippingRegionCode,
          shippingZipcode: dto.shippingZipcode,
          items: {
            create: orderItems,
          },
        },
        include: ORDER_INCLUDE,
      });

      const cart = await tx.ecomCart.findUnique({ where: { userId } });
      if (cart) {
        await tx.ecomCartItem.deleteMany({ where: { cartId: cart.id } });
      }

      return newOrder;
    });

    this.notifyVendorsOfNewOrder(order).catch((err) => {
      this.logger.error("Failed to notify vendors of new order:", err);
    });

    return this.formatOrderResponse(order);
  }

  private async deductInventoryAtomically(
    tx: Prisma.TransactionClient,
    item: { productId: number; variantId?: number | null; variant?: any; quantity: number },
  ) {
    const hasVariant = Boolean(item.variantId || item.variant?.id);
    if (hasVariant) {
      const variantId = item.variantId ?? item.variant.id;
      if (typeof (tx.ecomProductVariant as any)?.updateMany === "function") {
        const res = await tx.ecomProductVariant.updateMany({
          where: { id: variantId, stock: { gte: item.quantity } },
          data: { stock: { decrement: item.quantity } },
        });
        if (res.count === 0) {
          throw new BadRequestException(
            `Insufficient stock for variant #${variantId} (concurrent checkout prevented)`,
          );
        }
      } else {
        await tx.ecomProductVariant.update({
          where: { id: variantId },
          data: { stock: { decrement: item.quantity } },
        });
      }
      return;
    }

    if (typeof (tx.ecomProduct as any)?.updateMany === "function") {
      const res = await tx.ecomProduct.updateMany({
        where: { id: item.productId, stock: { gte: item.quantity } },
        data: { stock: { decrement: item.quantity } },
      });
      if (res.count === 0) {
        throw new BadRequestException(
          `Insufficient stock for product #${item.productId} (concurrent checkout prevented)`,
        );
      }
    } else {
      await tx.ecomProduct.update({
        where: { id: item.productId },
        data: { stock: { decrement: item.quantity } },
      });
    }
  }

  private async placeMarketValidatedOrder(
    userId: number,
    dto: PlaceOrderDto,
    cartItems: any[],
  ) {
    const countryCode = dto.shippingCountryCode!.trim().toUpperCase();
    const country = await this.prisma.country.findUnique({
      where: { code: countryCode },
    });
    if (!country || !country.isActive) {
      throw new BadRequestException(
        `Country '${countryCode}' is not supported or is inactive`,
      );
    }

    const postalCode = dto.shippingZipcode?.trim() ?? "";
    if (country.requiresPostalCode && !postalCode) {
      throw new BadRequestException(
        `Postal code is required for ${country.name}`,
      );
    }
    if (postalCode && country.postalCodeRegex) {
      const regex = new RegExp(country.postalCodeRegex, "i");
      if (!regex.test(postalCode)) {
        throw new BadRequestException(
          `Invalid postal code '${postalCode}' for ${country.name}`,
        );
      }
    }

    // Revalidate country availability, price, and inventory on the server
    let grandSubtotal = new Prisma.Decimal(0);
    let orderCurrency: string | null = null;
    const preparedItems: Array<{
      productId: number;
      variantId: number | null;
      vendorId: number;
      productName: string;
      variantName: string | null;
      currency: string;
      unitPrice: number;
      unitPriceDecimal: Prisma.Decimal;
      lineTotalDecimal: Prisma.Decimal;
      quantity: number;
    }> = [];

    for (const item of cartItems) {
      const avail = await this.productMarketService!.checkProductAvailability({
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        countryCode,
      });

      if (!avail.available) {
        throw new BadRequestException({
          message: avail.message,
          reason: avail.reason,
          productId: item.productId,
          variantId: item.variantId,
        });
      }

      const itemCurrency = avail.currency || country.currencyCode;
      if (orderCurrency && orderCurrency !== itemCurrency) {
        throw new BadRequestException(
          `Mixed currencies (${orderCurrency} and ${itemCurrency}) cannot be checked out in one order`,
        );
      }
      orderCurrency = itemCurrency;

      const unitPriceDecimal = new Prisma.Decimal(
        avail.marketPrice!,
      ).toDecimalPlaces(2);
      const lineTotalDecimal = unitPriceDecimal
        .mul(item.quantity)
        .toDecimalPlaces(2);
      grandSubtotal = grandSubtotal.plus(lineTotalDecimal);

      preparedItems.push({
        productId: item.productId,
        variantId: item.variantId ?? null,
        vendorId: avail.vendorId ?? item.product.vendorId,
        productName: item.product.name,
        variantName: item.variant?.name ?? null,
        currency: itemCurrency,
        unitPrice: Number(unitPriceDecimal.toFixed(2)),
        unitPriceDecimal,
        lineTotalDecimal,
        quantity: item.quantity,
      });
    }

    const subtotalDecimal = grandSubtotal.toDecimalPlaces(2);
    const totalAmountNumber = Number(subtotalDecimal.toFixed(2));
    const resolvedCurrency = orderCurrency || country.currencyCode;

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

    const order = await this.prisma.$transaction(async (tx) => {
      for (const item of cartItems) {
        await this.deductInventoryAtomically(tx, item);
      }

      const createdOrder = await tx.ecomOrder.create({
        data: {
          userId,
          totalAmount: totalAmountNumber,
          currency: resolvedCurrency,
          subtotalDecimal,
          grandTotalDecimal: subtotalDecimal,
          notes: notesPayload,
          shippingName: dto.shippingName,
          shippingPhone: dto.shippingPhone,
          shippingAddress: dto.shippingAddress,
          shippingAddressLine2: dto.shippingAddressLine2,
          shippingCity: dto.shippingCity,
          shippingRegionCode: dto.shippingRegionCode,
          shippingCountryCode: country.code,
          shippingZipcode: postalCode || null,
          items: { create: preparedItems },
        },
        include: ORDER_INCLUDE,
      });

      const cart = await tx.ecomCart.findUnique({ where: { userId } });
      if (cart) {
        await tx.ecomCartItem.deleteMany({ where: { cartId: cart.id } });
      }

      return createdOrder;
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
      currency: order.currency,
      shippingName: order.shippingName,
      shippingAddress: order.shippingAddress,
      shippingCity: order.shippingCity,
      shippingRegionCode: order.shippingRegionCode,
      shippingCountryCode: order.shippingCountryCode,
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

    // Restore stock
    await this.prisma.$transaction(async (tx) => {
      await tx.ecomOrder.update({
        where: { id: orderId },
        data: {
          status: EcomOrderStatus.CANCELLED,
          notes: updatedNotes,
        },
      });

      for (const item of order.items) {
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
