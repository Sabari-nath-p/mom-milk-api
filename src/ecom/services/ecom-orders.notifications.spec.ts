import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { EcomOrderStatus } from "@prisma/client";
import { EcomOrdersService } from "./ecom-orders.service";

const flushPromises = () => new Promise((resolve) => setImmediate(resolve));

describe("EcomOrdersService - Vendor Notification List", () => {
  let service: EcomOrdersService;
  let prisma: any;
  let cartService: any;
  let vendorService: any;
  let mailService: any;
  let firebaseService: any;

  beforeEach(() => {
    prisma = {
      $transaction: jest.fn(),
      vendor: {
        findMany: jest.fn(),
      },
      zipCode: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      requestNotification: {
        create: jest.fn().mockResolvedValue({ id: 1 }),
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };

    cartService = {
      getCartItems: jest.fn(),
    };

    vendorService = {
      getVendorByUserId: jest.fn().mockResolvedValue({ id: 7, storeName: "Little Sprouts" }),
    };

    mailService = {
      sendEmail: jest.fn().mockResolvedValue(true),
      sendVendorNewOrderEmail: jest.fn().mockResolvedValue(true),
    };

    firebaseService = {
      sendNotification: jest.fn().mockResolvedValue("msg-id-1"),
    };

    service = new EcomOrdersService(
      prisma,
      cartService,
      vendorService,
      mailService,
      firebaseService,
    );
  });

  it("persists an in-app notification in requestNotification alongside email and push on placeOrder", async () => {
    cartService.getCartItems.mockResolvedValue([
      {
        productId: 101,
        quantity: 2,
        product: {
          id: 101,
          name: "Baby Bottle",
          basePrice: 150,
          hasVariants: false,
          stock: 10,
          vendorId: 7,
        },
        variant: null,
      },
    ]);

    const createdOrder = {
      id: 42,
      userId: 5,
      status: EcomOrderStatus.PENDING,
      totalAmount: 300,
      notes: null,
      shippingName: "Anita",
      shippingPhone: "+919876543210",
      shippingAddress: "12 MG Road",
      shippingZipcode: "600001",
      createdAt: new Date("2026-12-14T10:00:00.000Z"),
      user: { id: 5, name: "Anita", email: "anita@example.com", phone: "+919876543210" },
      items: [
        {
          id: 1,
          productId: 101,
          variantId: null,
          productName: "Baby Bottle",
          variantName: null,
          unitPrice: 150,
          quantity: 2,
          product: { id: 101, name: "Baby Bottle", vendorId: 7 },
        },
      ],
    };

    prisma.$transaction.mockImplementation(async (cb: any) =>
      cb({
        ecomOrder: { create: jest.fn().mockResolvedValue(createdOrder) },
        ecomProductVariant: { update: jest.fn() },
        ecomProduct: { update: jest.fn() },
        ecomCart: { findUnique: jest.fn().mockResolvedValue(null) },
        ecomCartItem: { deleteMany: jest.fn() },
      }),
    );

    prisma.vendor.findMany.mockResolvedValue([
      {
        id: 7,
        storeName: "Little Sprouts",
        zipcode: "600001",
        isActive: true,
        user: {
          id: 70,
          name: "Meera",
          email: "vendor@littlesprouts.com",
          fcmToken: null,
          isActive: true,
        },
      },
    ]);
    prisma.zipCode.findMany.mockResolvedValue([
      { zipcode: "600001", country: "India" },
    ]);

    await service.placeOrder(5, { shippingName: "Anita" });
    await flushPromises();

    expect(prisma.requestNotification.create).toHaveBeenCalledTimes(1);
    expect(prisma.requestNotification.create).toHaveBeenCalledWith({
      data: {
        userId: 70,
        title: "New Order #42 Received!",
        message: "Anita ordered 2 items (₹300.00) from Little Sprouts",
        type: "VENDOR_NEW_ORDER",
        orderId: 42,
      },
    });
    expect(mailService.sendVendorNewOrderEmail).toHaveBeenCalledTimes(1);
  });

  it("persists a cancellation notification for affected vendors on cancelOrder", async () => {
    prisma.ecomOrder = {
      findFirst: jest.fn().mockResolvedValue({
        id: 50,
        userId: 5,
        status: EcomOrderStatus.PENDING,
        notes: null,
        items: [
          {
            id: 1,
            productId: 101,
            variantId: null,
            quantity: 1,
            product: { id: 101, vendorId: 7 },
            variant: null,
          },
        ],
      }),
    };

    prisma.$transaction.mockImplementation(async (cb: any) =>
      cb({
        ecomOrder: { update: jest.fn().mockResolvedValue({}) },
        ecomProduct: { update: jest.fn().mockResolvedValue({}) },
        ecomProductVariant: { update: jest.fn().mockResolvedValue({}) },
      }),
    );

    prisma.vendor.findMany.mockResolvedValue([
      {
        id: 7,
        storeName: "Little Sprouts",
        isActive: true,
        user: {
          id: 70,
          name: "Meera",
          email: "vendor@littlesprouts.com",
          fcmToken: "vendor-token",
          isActive: true,
        },
      },
    ]);

    const res = await service.cancelOrder(5, 50);
    expect(res.success).toBe(true);
    await flushPromises();

    expect(prisma.requestNotification.create).toHaveBeenCalledWith({
      data: {
        userId: 70,
        title: "Order #50 Cancelled",
        message: "Customer cancelled order #50 for Little Sprouts.",
        type: "VENDOR_ORDER_CANCELLED",
        orderId: 50,
      },
    });
    expect(firebaseService.sendNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "vendor-token",
        data: expect.objectContaining({
          type: "VENDOR_ORDER_CANCELLED",
          orderId: "50",
        }),
      }),
    );
  });

  it("lists vendor notifications with unreadCount and supports mark-read endpoints", async () => {
    const now = new Date("2026-12-14T10:00:00.000Z");
    prisma.requestNotification.findMany.mockResolvedValue([
      {
        id: 11,
        title: "New Order #42 Received!",
        message: "Anita ordered 2 items (₹300.00) from Little Sprouts",
        type: "VENDOR_NEW_ORDER",
        isRead: false,
        sentAt: now,
        createdAt: now,
        orderId: 42,
        order: { id: 42, status: "PENDING", shippingName: "Anita", createdAt: now },
      },
    ]);
    prisma.requestNotification.count
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);

    const listResult = await service.getVendorNotifications(70, {
      page: 1,
      limit: 10,
      unreadOnly: true,
    });

    expect(listResult.unreadCount).toBe(1);
    expect(listResult.data).toHaveLength(1);
    expect(listResult.data[0].orderId).toBe(42);
    expect(prisma.requestNotification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 70,
          isRead: false,
        }),
      }),
    );

    prisma.requestNotification.findFirst.mockResolvedValue(null);
    await expect(service.markVendorNotificationAsRead(70, 999)).rejects.toThrow(
      NotFoundException,
    );

    prisma.requestNotification.findFirst.mockResolvedValue({ id: 11, userId: 70 });
    prisma.requestNotification.update.mockResolvedValue({ id: 11, isRead: true });
    const updated = await service.markVendorNotificationAsRead(70, 11);
    expect(updated.isRead).toBe(true);

    prisma.requestNotification.updateMany.mockResolvedValue({ count: 3 });
    const bulk = await service.markAllVendorNotificationsAsRead(70);
    expect(bulk).toEqual({ success: true, updatedCount: 3 });

    vendorService.getVendorByUserId.mockResolvedValue(null);
    await expect(service.getVendorNotifications(999)).rejects.toThrow(
      ForbiddenException,
    );
  });
});
