import { BadRequestException, NotFoundException, ValidationPipe } from "@nestjs/common";
import { CreateProductDto } from "../dto/product.dto";
import { EcomProductsService } from "./ecom-products.service";

describe("EcomProductsService - Variant Images", () => {
  let service: EcomProductsService;
  let prisma: any;
  let geoService: any;
  let vendorService: any;

  beforeEach(() => {
    prisma = {
      $transaction: jest.fn(),
      ecomProduct: {
        create: jest.fn(),
      },
      ecomProductVariant: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      ecomProductImage: {
        createMany: jest.fn(),
      },
    };

    geoService = {
      findNearbyZipCodes: jest.fn(),
    };

    vendorService = {
      getVendorByUserId: jest.fn().mockResolvedValue({
        id: 10,
        zipcode: "600001",
        isActive: true,
      }),
      ensureVendorOwnsProduct: jest.fn().mockResolvedValue({
        vendor: { id: 10 },
        product: { id: 55, hasVariants: true },
      }),
    };

    service = new EcomProductsService(prisma, geoService, vendorService);
  });

  it("validates nested variant images in CreateProductDto with project ValidationPipe settings", async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      skipUndefinedProperties: false,
      skipMissingProperties: true,
    });

    const dto = await pipe.transform(
      {
        name: "Organic Baby Onesie",
        basePrice: 199.99,
        hasVariants: true,
        images: [{ url: "https://cdn.example.com/main.jpg", isPrimary: true }],
        variants: [
          {
            name: "Red - Large",
            sku: "RED-L",
            price: 299.99,
            stock: 10,
            attributes: '{"color":"Red","size":"L"}',
            images: [
              {
                url: "https://cdn.example.com/red-front.jpg",
                altText: "Red front view",
                isPrimary: "true",
                sortOrder: "0",
              },
              {
                url: "https://cdn.example.com/red-back.jpg",
                sortOrder: 1,
              },
            ],
          },
        ],
      },
      { type: "body", metatype: CreateProductDto },
    );

    expect(dto.variants).toHaveLength(1);
    expect(dto.variants![0].images).toHaveLength(2);
    expect(dto.variants![0].images![0].isPrimary).toBe(true);
    expect(dto.variants![0].images![0].sortOrder).toBe(0);

    await expect(
      pipe.transform(
        {
          name: "Invalid Variant Image Type",
          basePrice: 100,
          hasVariants: true,
          variants: [
            {
              name: "Red",
              price: 100,
              stock: 5,
              images: [{ url: 123, extraField: "nope" }],
            },
          ],
        },
        { type: "body", metatype: CreateProductDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it("creates product and variant images inside a transaction on POST /ecom/products", async () => {
    const tx = {
      ecomProduct: {
        create: jest.fn().mockResolvedValue({ id: 55 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 55,
          name: "Organic Baby Onesie",
          images: [{ id: 1, url: "https://cdn.example.com/main.jpg", variantId: null }],
          variants: [
            {
              id: 201,
              name: "Red - Large",
              images: [
                {
                  id: 2,
                  productId: 55,
                  variantId: 201,
                  url: "https://cdn.example.com/red-1.jpg",
                  isPrimary: true,
                },
              ],
            },
            {
              id: 202,
              name: "Blue - Medium",
              images: [],
            },
          ],
        }),
      },
      ecomProductVariant: {
        create: jest.fn().mockResolvedValue({}),
      },
    };

    prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

    const result = await service.create(1, {
      name: "Organic Baby Onesie",
      basePrice: 199.99,
      hasVariants: true,
      images: [{ url: " https://cdn.example.com/main.jpg ", isPrimary: true }],
      variants: [
        {
          name: "Red - Large",
          price: 299.99,
          stock: 10,
          images: [
            {
              url: " https://cdn.example.com/red-1.jpg ",
              altText: "Red variant",
              isPrimary: true,
              sortOrder: 0,
            },
          ],
        },
        {
          name: "Blue - Medium",
          price: 279.99,
          stock: 5,
        },
      ],
    });

    expect(tx.ecomProduct.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: "Organic Baby Onesie",
        vendorId: 10,
        zipcode: "600001",
        images: {
          create: [
            { url: "https://cdn.example.com/main.jpg", isPrimary: true },
          ],
        },
      }),
    });

    expect(tx.ecomProductVariant.create).toHaveBeenCalledTimes(2);
    expect(tx.ecomProductVariant.create).toHaveBeenNthCalledWith(1, {
      data: {
        name: "Red - Large",
        price: 299.99,
        stock: 10,
        productId: 55,
        images: {
          create: [
            {
              url: "https://cdn.example.com/red-1.jpg",
              altText: "Red variant",
              isPrimary: true,
              sortOrder: 0,
              productId: 55,
            },
          ],
        },
      },
    });
    expect(tx.ecomProductVariant.create).toHaveBeenNthCalledWith(2, {
      data: {
        name: "Blue - Medium",
        price: 279.99,
        stock: 5,
        productId: 55,
      },
    });

    expect(tx.ecomProduct.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: 55 },
      include: expect.objectContaining({
        images: {
          where: { variantId: null },
          orderBy: { sortOrder: "asc" },
        },
        variants: expect.objectContaining({
          include: {
            images: { orderBy: { sortOrder: "asc" } },
          },
        }),
      }),
    });
    expect(result.variants[0].images).toHaveLength(1);
  });

  it("creates a non-variant product directly without running variant creation", async () => {
    prisma.ecomProduct.create.mockResolvedValue({
      id: 56,
      name: "Simple Bottle",
      images: [{ id: 10, url: "https://cdn.example.com/bottle.jpg" }],
      variants: [],
    });

    const result = await service.create(1, {
      name: "Simple Bottle",
      basePrice: 120,
      hasVariants: false,
      stock: 20,
      images: [{ url: "https://cdn.example.com/bottle.jpg", isPrimary: true }],
    });

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.ecomProduct.create).toHaveBeenCalledTimes(1);
    expect(result.id).toBe(56);
  });

  it("supports images on addVariant and updateVariant", async () => {
    prisma.ecomProductVariant.create.mockResolvedValue({ id: 300, images: [] });

    await service.addVariant(1, 55, {
      name: "Green - Small",
      price: 250,
      stock: 4,
      images: [{ url: "https://cdn.example.com/green.jpg", isPrimary: true }],
    });

    expect(prisma.ecomProductVariant.create).toHaveBeenCalledWith({
      data: {
        productId: 55,
        name: "Green - Small",
        price: 250,
        stock: 4,
        images: {
          create: [
            {
              url: "https://cdn.example.com/green.jpg",
              isPrimary: true,
              productId: 55,
            },
          ],
        },
      },
      include: { images: { orderBy: { sortOrder: "asc" } } },
    });

    prisma.ecomProductVariant.findFirst.mockResolvedValue({ id: 300, productId: 55 });
    prisma.ecomProductVariant.update.mockResolvedValue({ id: 300, images: [] });

    await service.updateVariant(1, 55, 300, {
      images: [{ url: "https://cdn.example.com/green-new.jpg" }],
    });

    expect(prisma.ecomProductVariant.update).toHaveBeenCalledWith({
      where: { id: 300 },
      data: {
        images: {
          deleteMany: {},
          create: [
            {
              url: "https://cdn.example.com/green-new.jpg",
              productId: 55,
            },
          ],
        },
      },
      include: { images: { orderBy: { sortOrder: "asc" } } },
    });
  });

  it("validates variant ownership in addVariantImages and addImages", async () => {
    prisma.ecomProductVariant.findFirst.mockResolvedValue(null);

    await expect(
      service.addVariantImages(1, 55, 999, [
        { url: "https://cdn.example.com/v.jpg" },
      ]),
    ).rejects.toThrow(NotFoundException);

    prisma.ecomProductVariant.findFirst.mockResolvedValue({ id: 201, productId: 55 });
    prisma.ecomProductImage.createMany.mockResolvedValue({ count: 1 });

    await service.addVariantImages(1, 55, 201, [
      { url: "https://cdn.example.com/v.jpg", isPrimary: true },
    ]);

    expect(prisma.ecomProductImage.createMany).toHaveBeenCalledWith({
      data: [
        {
          url: "https://cdn.example.com/v.jpg",
          isPrimary: true,
          productId: 55,
          variantId: 201,
        },
      ],
    });

    prisma.ecomProductVariant.findMany.mockResolvedValue([]);
    await expect(
      service.addImages(1, 55, [
        { url: "https://cdn.example.com/x.jpg", variantId: 888 },
      ]),
    ).rejects.toThrow(BadRequestException);
  });
});
