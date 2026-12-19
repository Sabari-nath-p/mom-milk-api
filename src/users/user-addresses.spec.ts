import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
  ValidationPipe,
} from "@nestjs/common";
import { MarketplaceCategory, MarketplaceCondition } from "@prisma/client";
import { EcomProductsController } from "../ecom/controllers/ecom-products.controller";
import { EcomOrdersService } from "../ecom/services/ecom-orders.service";
import { EcomProductsService } from "../ecom/services/ecom-products.service";
import { MarketplaceController } from "../marketplace/controllers/marketplace.controller";
import { MarketplaceService } from "../marketplace/services/marketplace.service";
import { GeolocationService } from "../requests/services/geolocation.service";
import { CreateUserAddressDto } from "./dto/address.dto";
import { UserAddressesService } from "./user-addresses.service";

describe("User Multiple Addresses & Country-Based Listing/Product Filtering", () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
    skipMissingProperties: true,
  });

  const zipDirectory: Record<
    string,
    {
      zipcode: string;
      country: string;
      placeName: string;
      latitude: number;
      longitude: number;
    }
  > = {
    "600001": {
      zipcode: "600001",
      country: "India",
      placeName: "Chennai, TN",
      latitude: 13.0827,
      longitude: 80.2707,
    },
    "560001": {
      zipcode: "560001",
      country: "IN",
      placeName: "Bengaluru, KA",
      latitude: 12.9716,
      longitude: 77.5946,
    },
    "10001": {
      zipcode: "10001",
      country: "United States",
      placeName: "New York, NY",
      latitude: 40.7505,
      longitude: -73.9934,
    },
  };

  let prisma: any;
  let geoService: GeolocationService;
  let userAddressesService: UserAddressesService;
  let marketplaceService: MarketplaceService;
  let marketplaceController: MarketplaceController;
  let productsService: EcomProductsService;
  let productsController: EcomProductsController;

  let storedAddresses: any[];
  let nextAddressId: number;

  const sampleP2PIndia = {
    id: 1,
    userId: 21,
    title: "Bengaluru Baby Crib",
    description: "Solid wood crib",
    price: 3000,
    quantity: null,
    category: MarketplaceCategory.CRADLES,
    condition: MarketplaceCondition.GOOD,
    zipcode: "560001",
    placeName: "Bengaluru, KA",
    materials: null,
    colors: null,
    boxContains: null,
    isDonation: false,
    isFeatured: false,
    status: "ACTIVE",
    donorBabyAge: null,
    user: {
      id: 21,
      name: "Meera",
      zipcode: "560001",
      lastWsConnectedAt: null,
      _count: { marketplaceListings: 1 },
    },
    images: [],
    _count: { savedBy: 0 },
    createdAt: new Date("2026-12-17T10:00:00Z"),
    updatedAt: new Date("2026-12-17T10:00:00Z"),
  };

  const sampleP2PUS = {
    id: 2,
    userId: 22,
    title: "NYC Double Stroller",
    description: "Clean stroller",
    price: 150,
    quantity: null,
    category: MarketplaceCategory.STROLLERS,
    condition: MarketplaceCondition.LIKE_NEW,
    zipcode: "10001",
    placeName: "New York, NY",
    materials: null,
    colors: null,
    boxContains: null,
    isDonation: false,
    isFeatured: false,
    status: "ACTIVE",
    donorBabyAge: null,
    user: {
      id: 22,
      name: "Alice",
      zipcode: "10001",
      lastWsConnectedAt: null,
      _count: { marketplaceListings: 1 },
    },
    images: [],
    _count: { savedBy: 0 },
    createdAt: new Date("2026-12-17T09:00:00Z"),
    updatedAt: new Date("2026-12-17T09:00:00Z"),
  };

  const sampleVendorIndia = {
    id: 101,
    vendorId: 7,
    category: "Breast Pumps",
    name: "MomCare Electric Pump (Bengaluru)",
    description: "Available across India",
    basePrice: 4499,
    stock: 10,
    hasVariants: false,
    isActive: true,
    zipcode: "560001",
    tags: null,
    averageRating: 4.9,
    totalReviews: 4,
    vendor: {
      id: 7,
      userId: 70,
      storeName: "MomCare India",
      logoUrl: null,
      zipcode: "560001",
      isVerified: true,
      isActive: true,
      user: { id: 70, name: "MomCare India", lastWsConnectedAt: null },
    },
    images: [],
    variants: [],
    _count: { reviews: 4 },
    createdAt: new Date("2026-12-17T08:00:00Z"),
    updatedAt: new Date("2026-12-17T08:00:00Z"),
  };

  const sampleVendorUS = {
    id: 102,
    vendorId: 8,
    category: "Feeding",
    name: "NY Glass Bottle Set",
    description: "US domestic product",
    basePrice: 39.99,
    stock: 15,
    hasVariants: false,
    isActive: true,
    zipcode: "10001",
    tags: null,
    averageRating: 4.7,
    totalReviews: 2,
    vendor: {
      id: 8,
      userId: 80,
      storeName: "NY Baby Goods",
      logoUrl: null,
      zipcode: "10001",
      isVerified: true,
      isActive: true,
      user: { id: 80, name: "NY Baby Goods", lastWsConnectedAt: null },
    },
    images: [],
    variants: [],
    _count: { reviews: 2 },
    createdAt: new Date("2026-12-17T07:00:00Z"),
    updatedAt: new Date("2026-12-17T07:00:00Z"),
  };

  beforeEach(() => {
    storedAddresses = [];
    nextAddressId = 1;

    const filterSortAddresses = (rows: any[]) =>
      [...rows].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));

    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 5, zipcode: "600001" }),
      },
      zipCode: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          return zipDirectory[where.zipcode] ?? null;
        }),
        findMany: jest.fn().mockImplementation(async ({ where }: any = {}) => {
          const list: string[] | undefined = where?.zipcode?.in;
          const all = Object.values(zipDirectory);
          return list ? all.filter((z) => list.includes(z.zipcode)) : all;
        }),
      },
      userAddress: {
        count: jest.fn().mockImplementation(async ({ where }: any) =>
          storedAddresses.filter((a) => a.userId === where.userId).length,
        ),
        findMany: jest.fn().mockImplementation(async ({ where }: any) =>
          filterSortAddresses(
            storedAddresses.filter((a) => a.userId === where.userId),
          ),
        ),
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
          const matches = storedAddresses.filter((a) => {
            if (where.userId !== undefined && a.userId !== where.userId)
              return false;
            if (where.id !== undefined && a.id !== where.id) return false;
            return true;
          });
          return filterSortAddresses(matches)[0] ?? null;
        }),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const created = {
            id: nextAddressId++,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          storedAddresses.push(created);
          return created;
        }),
        updateMany: jest
          .fn()
          .mockImplementation(async ({ where, data }: any) => {
            for (const a of storedAddresses) {
              if (where.userId !== undefined && a.userId !== where.userId)
                continue;
              if (
                where.isDefault !== undefined &&
                a.isDefault !== where.isDefault
              )
                continue;
              if (where.id?.not !== undefined && a.id === where.id.not)
                continue;
              Object.assign(a, data);
            }
            return { count: 1 };
          }),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          const target = storedAddresses.find((a) => a.id === where.id);
          Object.assign(target, data, { updatedAt: new Date() });
          return target;
        }),
        delete: jest.fn().mockImplementation(async ({ where }: any) => {
          const idx = storedAddresses.findIndex((a) => a.id === where.id);
          const [removed] = storedAddresses.splice(idx, 1);
          return removed;
        }),
      },
      marketplaceListing: {
        findMany: jest
          .fn()
          .mockResolvedValue([sampleP2PIndia, sampleP2PUS]),
        count: jest.fn().mockResolvedValue(2),
      },
      ecomProduct: {
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          const all = [sampleVendorIndia, sampleVendorUS];
          if (where?.zipcode?.in) {
            return all.filter((p) => where.zipcode.in.includes(p.zipcode));
          }
          if (where?.zipcode && typeof where.zipcode === "string") {
            return all.filter((p) => p.zipcode === where.zipcode);
          }
          return all;
        }),
        count: jest.fn().mockImplementation(async ({ where }: any) => {
          const all = [sampleVendorIndia, sampleVendorUS];
          if (where?.zipcode?.in) {
            return all.filter((p) => where.zipcode.in.includes(p.zipcode))
              .length;
          }
          return all.length;
        }),
      },
      $transaction: jest.fn().mockImplementation(async (fn: any) => fn(prisma)),
    };

    const configService: any = { get: jest.fn().mockReturnValue(undefined) };
    geoService = new GeolocationService(prisma, configService);
    userAddressesService = new UserAddressesService(prisma, geoService);
    marketplaceService = new MarketplaceService(
      prisma,
      geoService,
      {} as any,
      {} as any,
    );
    marketplaceController = new MarketplaceController(marketplaceService);
    productsService = new EcomProductsService(
      prisma,
      geoService,
      {} as any,
    );
    productsController = new EcomProductsController(productsService);
  });

  it("validates multiple addresses DTO aliases (pincode, isSelected) and manages selection lifecycle", async () => {
    const dto = await pipe.transform(
      {
        label: "Home",
        addressLine1: "45 Marina Beach Road",
        city: "Chennai",
        pincode: "600001",
        isSelected: "true",
      },
      { type: "body", metatype: CreateUserAddressDto },
    );

    expect(dto.pincode).toBe("600001");
    expect(dto.isSelected).toBe(true);

    const addr1 = await userAddressesService.createAddress(5, dto);
    expect(addr1.isDefault).toBe(true);
    expect(addr1.isSelected).toBe(true);
    expect(addr1.pincode).toBe("600001");
    expect(addr1.country).toBe("India");
    expect(addr1.countryCode).toBe("IN");
    expect(addr1.currency).toEqual({ symbol: "₹", code: "INR" });

    // Adding a second address (US) with isSelected=true unsets first address
    const addr2 = await userAddressesService.createAddress(5, {
      label: "US Stay",
      addressLine1: "350 5th Ave",
      zipcode: "10001",
      isSelected: true,
    });
    expect(addr2.isDefault).toBe(true);
    expect(addr2.countryCode).toBe("US");
    expect(addr2.currency).toEqual({ symbol: "$", code: "USD" });

    const listAfterAdd = await userAddressesService.listMyAddresses(5);
    expect(listAfterAdd.data).toHaveLength(2);
    expect(listAfterAdd.selectedAddress?.id).toBe(addr2.id);

    // Switch back to Chennai address
    const reselected = await userAddressesService.selectAddress(5, addr1.id);
    expect(reselected.isDefault).toBe(true);
    expect(reselected.location).toMatchObject({
      addressId: addr1.id,
      zipcode: "600001",
      countryCode: "IN",
      currency: { symbol: "₹", code: "INR" },
    });

    // Deleting active address promotes remaining address
    const deleted = await userAddressesService.deleteAddress(5, addr1.id);
    expect(deleted).toEqual({
      success: true,
      deletedAddressId: addr1.id,
      selectedAddressId: addr2.id,
    });
    const listAfterDelete = await userAddressesService.listMyAddresses(5);
    expect(listAfterDelete.selectedAddress?.id).toBe(addr2.id);

    await expect(
      userAddressesService.getAddressById(999, addr2.id),
    ).rejects.toThrow(NotFoundException);
    await expect(
      userAddressesService.createAddress(5, { addressLine1: "" } as any),
    ).rejects.toThrow(BadRequestException);
  });

  it("sorts P2P listings nearby-to-farther across countries by default with strictCountry opt-in, while filtering vendor products by selected address country", async () => {
    const chennaiAddr = await userAddressesService.createAddress(5, {
      label: "Chennai Home",
      addressLine1: "10 Anna Salai",
      pincode: "600001",
      isSelected: true,
    });
    const nyAddr = await userAddressesService.createAddress(5, {
      label: "NYC Office",
      addressLine1: "350 5th Ave",
      zipcode: "10001",
      isSelected: false,
    });

    // Default (strictCountry omitted/false):
    // - P2P listings show ALL countries sorted nearby -> farther (Bengaluru ~290 km before NYC ~13500 km)
    // - Vendor products continue filtering by India country
    const defaultIndiaMarketplace = await marketplaceController.browse(
      {},
      { user: { id: 5 } },
    );
    expect(defaultIndiaMarketplace.location).toMatchObject({
      source: "selectedAddress",
      addressId: chennaiAddr.id,
      zipcode: "600001",
      countryCode: "IN",
      currency: { symbol: "₹", code: "INR" },
    });
    expect(
      defaultIndiaMarketplace.data
        .filter((d) => !d.isFromVendor)
        .map((d) => d.title),
    ).toEqual(["Bengaluru Baby Crib", "NYC Double Stroller"]);
    expect(
      defaultIndiaMarketplace.data
        .filter((d) => d.isFromVendor)
        .map((d) => d.title),
    ).toEqual(["MomCare Electric Pump (Bengaluru)"]);

    // With strictCountry=true: both P2P and vendor products filter strictly to India
    const strictIndiaMarketplace = await marketplaceController.browse(
      { strictCountry: true },
      { user: { id: 5 } },
    );
    expect(strictIndiaMarketplace.data.map((d) => d.title)).toEqual([
      "Bengaluru Baby Crib",
      "MomCare Electric Pump (Bengaluru)",
    ]);

    const indiaProducts = await productsController.findAll(
      {},
      { user: { id: 5 } },
    );
    expect(indiaProducts.location).toMatchObject({
      source: "selectedAddress",
      addressId: chennaiAddr.id,
      countryCode: "IN",
    });
    expect(indiaProducts.data.map((p: any) => p.name)).toEqual([
      "MomCare Electric Pump (Bengaluru)",
    ]);

    // Switching selected address to NYC updates nearest-first order for P2P and US country for vendor products
    await userAddressesService.selectAddress(5, nyAddr.id);

    const defaultUsMarketplace = await marketplaceController.browse(
      {},
      { user: { id: 5 } },
    );
    expect(defaultUsMarketplace.location?.countryCode).toBe("US");
    expect(
      defaultUsMarketplace.data
        .filter((d) => !d.isFromVendor)
        .map((d) => d.title),
    ).toEqual(["NYC Double Stroller", "Bengaluru Baby Crib"]);
    expect(
      defaultUsMarketplace.data
        .filter((d) => d.isFromVendor)
        .map((d) => d.title),
    ).toEqual(["NY Glass Bottle Set"]);

    const strictUsMarketplace = await marketplaceController.browse(
      { strictCountry: true },
      { user: { id: 5 } },
    );
    expect(strictUsMarketplace.data.map((d) => d.title)).toEqual([
      "NYC Double Stroller",
      "NY Glass Bottle Set",
    ]);

    const usProducts = await productsController.findAll(
      {},
      { user: { id: 5 } },
    );
    expect(usProducts.location?.countryCode).toBe("US");
    expect(usProducts.data.map((p: any) => p.name)).toEqual([
      "NY Glass Bottle Set",
    ]);

    // Explicit ?addressId overrides active selection and requires authentication
    const explicitIndiaRes = await marketplaceController.browse(
      { addressId: chennaiAddr.id, strictCountry: true },
      { user: { id: 5 } },
    );
    expect(explicitIndiaRes.location?.countryCode).toBe("IN");
    expect(explicitIndiaRes.data).toHaveLength(2);

    await expect(
      marketplaceController.browse({ addressId: chennaiAddr.id }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it("uses addressId or selected address during e-commerce order placement", async () => {
    const orderCreateMock = jest.fn().mockResolvedValue({
      id: 900,
      userId: 5,
      status: "PENDING",
      totalAmount: 4499,
      notes: "{}",
      shippingName: "Ananya Sharma",
      shippingPhone: "+919876543210",
      shippingAddress: "12 MG Road, Bengaluru, Karnataka, India",
      shippingZipcode: "560001",
      items: [],
      createdAt: new Date(),
    });

    const orderPrisma: any = {
      userAddress: {
        findFirst: jest.fn().mockResolvedValue({
          id: 33,
          userId: 5,
          recipientName: "Ananya Sharma",
          phone: "+919876543210",
          addressLine1: "12 MG Road",
          addressLine2: null,
          city: "Bengaluru",
          state: "Karnataka",
          zipcode: "560001",
          country: "India",
          isDefault: true,
        }),
      },
      ecomCart: { findUnique: jest.fn().mockResolvedValue(null) },
      ecomProduct: { update: jest.fn() },
      ecomOrder: { create: orderCreateMock },
      $transaction: jest.fn().mockImplementation(async (fn: any) => fn(orderPrisma)),
    };

    const cartService: any = {
      getCartItems: jest.fn().mockResolvedValue([
        {
          productId: 101,
          quantity: 1,
          variant: null,
          product: {
            id: 101,
            name: "MomCare Electric Pump",
            basePrice: 4499,
            hasVariants: false,
            stock: 5,
          },
        },
      ]),
    };

    const ordersService = new EcomOrdersService(
      orderPrisma,
      cartService,
      {} as any,
      {} as any,
      {} as any,
    );

    const order = await ordersService.placeOrder(5, {});
    expect(order.shippingZipcode).toBe("560001");
    expect(orderCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          shippingName: "Ananya Sharma",
          shippingPhone: "+919876543210",
          shippingAddress: "12 MG Road, Bengaluru, Karnataka, India",
          shippingZipcode: "560001",
        }),
      }),
    );
  });
});
