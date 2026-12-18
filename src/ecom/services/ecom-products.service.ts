import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { GeolocationService } from "../../requests/services/geolocation.service";
import { toPublicBrowseLocation } from "../../common/location.util";
import {
  CreateProductDto,
  UpdateProductDto,
  ProductQueryDto,
  CreateVariantDto,
  UpdateVariantDto,
  VendorProductQueryDto,
  ProductImageDto,
  AddProductImageItemDto,
} from "../dto/product.dto";
import { VendorService } from "./vendor.service";
import { EcomAnalyticsTrackerService } from "./ecom-analytics-tracker.service";

const VARIANT_INCLUDE = {
  images: { orderBy: { sortOrder: "asc" as const } },
};

const PRODUCT_INCLUDE = {
  vendor: {
    select: {
      id: true,
      storeName: true,
      logoUrl: true,
      zipcode: true,
      isVerified: true,
    },
  },
  images: {
    where: { variantId: null },
    orderBy: { sortOrder: "asc" as const },
  },
  variants: {
    where: { isActive: true },
    include: VARIANT_INCLUDE,
    orderBy: { id: "asc" as const },
  },
  _count: { select: { reviews: true } },
};

@Injectable()
export class EcomProductsService {
  constructor(
    private prisma: PrismaService,
    private geoService: GeolocationService,
    private vendorService: VendorService,
    @Optional() private analyticsTracker?: EcomAnalyticsTrackerService,
  ) {}

  private normalizeCategory(category?: string | null): string | null | undefined {
    if (category === undefined) return undefined;
    if (category === null) return null;
    const trimmed = category.trim();
    return trimmed ? trimmed : null;
  }

  // ─── Products ─────────────────────────────────────────────────────────────

  async create(userId: number, dto: CreateProductDto) {
    const vendor = await this.vendorService.getVendorByUserId(userId);
    if (!vendor)
      throw new ForbiddenException(
        "You must have a vendor profile to create products",
      );
    if (!vendor.isActive)
      throw new ForbiddenException("Your vendor account is inactive");

    const { images, variants, category, ...restProductData } = dto;
    const normalizedCategory = this.normalizeCategory(category);
    const productData = {
      ...restProductData,
      ...(normalizedCategory !== undefined && { category: normalizedCategory }),
    };
    const normalizedProductImages = this.normalizeImages(images);

    if (!dto.hasVariants || !variants || variants.length === 0) {
      return this.prisma.ecomProduct.create({
        data: {
          ...productData,
          vendorId: vendor.id,
          zipcode: vendor.zipcode,
          ...(normalizedProductImages && {
            images: { create: normalizedProductImages },
          }),
        },
        include: PRODUCT_INCLUDE,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const product = await tx.ecomProduct.create({
        data: {
          ...productData,
          vendorId: vendor.id,
          zipcode: vendor.zipcode,
          ...(normalizedProductImages && {
            images: { create: normalizedProductImages },
          }),
        },
      });

      for (const variantDto of variants) {
        const { images: variantImages, ...variantData } = variantDto;
        const normalizedVariantImages = this.normalizeImages(variantImages);

        await tx.ecomProductVariant.create({
          data: {
            ...variantData,
            productId: product.id,
            ...(normalizedVariantImages && {
              images: {
                create: normalizedVariantImages.map((img) => ({
                  ...img,
                  productId: product.id,
                })),
              },
            }),
          },
        });
      }

      return tx.ecomProduct.findUniqueOrThrow({
        where: { id: product.id },
        include: PRODUCT_INCLUDE,
      });
    });
  }

  async update(userId: number, productId: number, dto: UpdateProductDto) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);

    const { images, variants, category, ...restProductData } = dto;
    const normalizedCategory = this.normalizeCategory(category);
    const productData = {
      ...restProductData,
      ...(normalizedCategory !== undefined && { category: normalizedCategory }),
    };

    return this.prisma.ecomProduct.update({
      where: { id: productId },
      data: productData,
      include: PRODUCT_INCLUDE,
    });
  }

  async delete(userId: number, productId: number) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    return this.prisma.ecomProduct.delete({ where: { id: productId } });
  }

  async findOne(id: number) {
    const product = await this.prisma.ecomProduct.findUnique({
      where: { id },
      include: {
        ...PRODUCT_INCLUDE,
        reviews: {
          where: { isHidden: false },
          include: {
            user: { select: { id: true, name: true } },
            replies: {
              include: { user: { select: { id: true, name: true } } },
              orderBy: { createdAt: "asc" },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 5,
        },
      },
    });
    if (!product || !product.isActive)
      throw new NotFoundException("Product not found");

    // Track product view asynchronously (non-blocking)
    this.analyticsTracker
      ?.recordView(product.id, product.vendorId)
      .catch(() => undefined);

    return product;
  }

  async findAll(query: ProductQueryDto, userId?: number | null) {
    const {
      search,
      category,
      vendorId,
      addressId,
      zipcode,
      pincode,
      country,
      latitude,
      longitude,
      lat,
      lng,
      lon,
      radiusKm,
      minPrice,
      maxPrice,
      page = 1,
      limit = 20,
    } = query;
    const skip = (page - 1) * limit;
    const term = search?.trim();
    const categoryTerm = category?.trim();

    const location = this.geoService?.resolveBrowseLocation
      ? await this.geoService.resolveBrowseLocation({
          userId,
          addressId,
          zipcode,
          pincode,
          country,
          latitude: latitude ?? lat,
          longitude: longitude ?? lng ?? lon,
        })
      : null;

    const locationInfo = toPublicBrowseLocation(location);

    const baseWhere: any = {
      isActive: true,
      ...(categoryTerm && { category: categoryTerm }),
      ...(vendorId && { vendorId }),
      ...(minPrice !== undefined || maxPrice !== undefined
        ? {
            basePrice: {
              ...(minPrice !== undefined && { gte: minPrice }),
              ...(maxPrice !== undefined && { lte: maxPrice }),
            },
          }
        : {}),
      ...(term && {
        OR: [
          { name: { contains: term } },
          { description: { contains: term } },
          { tags: { contains: term } },
          { category: { contains: term } },
        ],
      }),
    };

    // Build location filter:
    // 1. Explicit radiusKm around effective zipcode -> nearby zipcodes within radius
    // 2. Resolved country (from coordinates via OSM Nominatim, selected address, zipcode, or country) -> all products in that country
    let zipcodeFilter: string[] | undefined;
    const effectiveZipcode = location
      ? location.zipcode
      : (zipcode?.trim() || pincode?.trim() || null);

    if (effectiveZipcode && radiusKm !== undefined) {
      const nearby = await this.geoService.findNearbyZipCodes(
        effectiveZipcode,
        radiusKm,
      );
      zipcodeFilter = nearby.map((z) => z.zipcode);
      if (zipcodeFilter.length === 0) {
        return this.emptyPage(page, limit, locationInfo);
      }
    } else if (location?.countryCode && this.geoService?.filterZipcodesByCountry) {
      const activeZipRows = await this.prisma.ecomProduct.findMany({
        where: baseWhere,
        select: { zipcode: true },
        distinct: ["zipcode"],
      });
      const candidateZips = (activeZipRows as any[])
        .map((row) => row.zipcode)
        .filter(Boolean);
      zipcodeFilter = await this.geoService.filterZipcodesByCountry(
        candidateZips,
        location.countryCode,
        location.zipcode,
      );
      if (zipcodeFilter.length === 0) {
        return this.emptyPage(page, limit, locationInfo);
      }
    } else if (location?.source === "coordinates") {
      // Do not leak products from unrelated countries when OSM cannot resolve a country for coordinates
      return this.emptyPage(page, limit, locationInfo);
    } else if (
      effectiveZipcode &&
      (!location || location.source !== "userProfile")
    ) {
      zipcodeFilter = [effectiveZipcode];
    }

    const where: any = {
      ...baseWhere,
      ...(zipcodeFilter && { zipcode: { in: zipcodeFilter } }),
    };

    const [products, total] = await Promise.all([
      this.prisma.ecomProduct.findMany({
        where,
        skip,
        take: limit,
        include: PRODUCT_INCLUDE,
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.ecomProduct.count({ where }),
    ]);

    // Track feed impressions asynchronously (non-blocking)
    if (products.length > 0) {
      this.analyticsTracker
        ?.recordImpressions(
          products.map((p) => ({ id: p.id, vendorId: p.vendorId })),
        )
        .catch(() => undefined);
    }

    return {
      data: products,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
        hasNextPage: page < Math.ceil(total / limit),
        hasPreviousPage: page > 1,
      },
      location: locationInfo,
    };
  }

  // ─── Variants ─────────────────────────────────────────────────────────────

  async addVariant(userId: number, productId: number, dto: CreateVariantDto) {
    const { product } = await this.vendorService.ensureVendorOwnsProduct(
      userId,
      productId,
    );
    if (!product.hasVariants)
      throw new BadRequestException(
        "This product does not support variants. Set hasVariants=true first.",
      );

    const { images, ...variantData } = dto;
    const normalizedImages = this.normalizeImages(images);

    return this.prisma.ecomProductVariant.create({
      data: {
        productId,
        ...variantData,
        ...(normalizedImages && {
          images: {
            create: normalizedImages.map((img) => ({
              ...img,
              productId,
            })),
          },
        }),
      },
      include: VARIANT_INCLUDE,
    });
  }

  async updateVariant(
    userId: number,
    productId: number,
    variantId: number,
    dto: UpdateVariantDto,
  ) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    const variant = await this.prisma.ecomProductVariant.findFirst({
      where: { id: variantId, productId },
    });
    if (!variant) throw new NotFoundException("Variant not found");

    const { images, ...variantData } = dto;
    const normalizedImages = this.normalizeImages(images);

    const imagesUpdate =
      images !== undefined
        ? {
            deleteMany: {},
            ...(normalizedImages
              ? {
                  create: normalizedImages.map((img) => ({
                    ...img,
                    productId,
                  })),
                }
              : {}),
          }
        : undefined;

    return this.prisma.ecomProductVariant.update({
      where: { id: variantId },
      data: {
        ...variantData,
        ...(imagesUpdate !== undefined && { images: imagesUpdate }),
      },
      include: VARIANT_INCLUDE,
    });
  }

  async deleteVariant(userId: number, productId: number, variantId: number) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    const variant = await this.prisma.ecomProductVariant.findFirst({
      where: { id: variantId, productId },
    });
    if (!variant) throw new NotFoundException("Variant not found");

    return this.prisma.ecomProductVariant.delete({ where: { id: variantId } });
  }

  // ─── Vendor's own products ────────────────────────────────────────────────

  async getMyProducts(userId: number, query: VendorProductQueryDto = {}) {
    const vendor = await this.vendorService.getVendorByUserId(userId);
    if (!vendor) throw new NotFoundException("Vendor profile not found");

    const {
      search,
      category,
      isActive,
      minPrice,
      maxPrice,
      page = 1,
      limit = 20,
    } = query;
    const term = search?.trim();
    const categoryTerm = category?.trim();

    const where: any = {
      vendorId: vendor.id,
      ...(categoryTerm && { category: categoryTerm }),
      ...(isActive !== undefined && { isActive }),
      ...(minPrice !== undefined || maxPrice !== undefined
        ? {
            basePrice: {
              ...(minPrice !== undefined && { gte: minPrice }),
              ...(maxPrice !== undefined && { lte: maxPrice }),
            },
          }
        : {}),
      ...(term && {
        OR: [
          { name: { contains: term } },
          { description: { contains: term } },
          { tags: { contains: term } },
          { category: { contains: term } },
        ],
      }),
    };

    const skip = (page - 1) * limit;
    const [products, total] = await Promise.all([
      this.prisma.ecomProduct.findMany({
        where,
        skip,
        take: limit,
        include: PRODUCT_INCLUDE,
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.ecomProduct.count({ where }),
    ]);

    return {
      data: products,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    };
  }

  // ─── Images ───────────────────────────────────────────────────────────────

  async addVariantImages(
    userId: number,
    productId: number,
    variantId: number,
    images: ProductImageDto[],
  ) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    const variant = await this.prisma.ecomProductVariant.findFirst({
      where: { id: variantId, productId },
    });
    if (!variant) throw new NotFoundException("Variant not found");

    const normalized = this.normalizeImages(images);
    if (!normalized) {
      throw new BadRequestException("At least one valid image is required");
    }

    return this.prisma.ecomProductImage.createMany({
      data: normalized.map((img) => ({
        ...img,
        productId,
        variantId,
      })),
    });
  }

  async addImages(
    userId: number,
    productId: number,
    images: AddProductImageItemDto[],
  ) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);

    const normalized = this.normalizeImages(images, true);
    if (!normalized) {
      throw new BadRequestException("At least one valid image is required");
    }

    const variantIds = Array.from(
      new Set(
        normalized
          .map((img) => img.variantId)
          .filter((id): id is number => id !== undefined && id !== null),
      ),
    );

    if (variantIds.length > 0) {
      const existingVariants = await this.prisma.ecomProductVariant.findMany({
        where: { id: { in: variantIds }, productId },
        select: { id: true },
      });
      if (existingVariants.length !== variantIds.length) {
        throw new BadRequestException(
          "One or more variantId values do not belong to this product",
        );
      }
    }

    return this.prisma.ecomProductImage.createMany({
      data: normalized.map((img) => ({ productId, ...img })),
    });
  }

  /** Normalize image DTOs and optionally preserve `variantId` when attaching to an existing product. */
  private normalizeImages(
    images?: AddProductImageItemDto[],
    includeVariantId = false,
  ) {
    if (!Array.isArray(images) || images.length === 0) return undefined;

    const cleaned = images
      .filter((img) => img && typeof img.url === "string" && img.url.trim() !== "")
      .map((img) => ({
        url: img.url.trim(),
        ...(img.altText !== undefined && { altText: img.altText }),
        ...(img.isPrimary !== undefined && { isPrimary: img.isPrimary }),
        ...(img.sortOrder !== undefined && { sortOrder: img.sortOrder }),
        ...(includeVariantId &&
          img.variantId !== undefined && { variantId: img.variantId }),
      }));

    return cleaned.length > 0 ? cleaned : undefined;
  }

  async deleteImage(userId: number, imageId: number) {
    const image = await this.prisma.ecomProductImage.findUnique({
      where: { id: imageId },
    });
    if (!image) throw new NotFoundException("Image not found");
    await this.vendorService.ensureVendorOwnsProduct(userId, image.productId);
    return this.prisma.ecomProductImage.delete({ where: { id: imageId } });
  }

  private emptyPage(page: number, limit: number, location: any = null) {
    return {
      data: [],
      pagination: {
        currentPage: page,
        totalPages: 0,
        totalItems: 0,
        itemsPerPage: limit,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      location,
    };
  }
}
