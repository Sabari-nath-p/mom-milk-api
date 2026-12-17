import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { GeolocationService } from "../../requests/services/geolocation.service";
import { Prisma } from "@prisma/client";
import {
  CreateProductDto,
  UpdateProductDto,
  ProductQueryDto,
  CreateVariantDto,
  UpdateVariantDto,
  CreateCategoryDto,
  UpdateCategoryDto,
  VendorProductQueryDto,
  ProductImageDto,
  AddProductImageItemDto,
} from "../dto/product.dto";
import { VendorService } from "./vendor.service";
import { EcomAnalyticsTrackerService } from "./ecom-analytics-tracker.service";
import { ProductMarketService } from "./product-market.service";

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
      primaryCountryCode: true,
      isVerified: true,
    },
  },
  markets: {
    where: { isActive: true },
    orderBy: { countryCode: "asc" as const },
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
    @Optional() private productMarketService?: ProductMarketService,
  ) {}

  // ─── Categories (Admin) ───────────────────────────────────────────────────

  async createCategory(dto: CreateCategoryDto) {
    return this.prisma.ecomCategory.create({ data: dto });
  }

  async updateCategory(id: number, dto: UpdateCategoryDto) {
    const cat = await this.prisma.ecomCategory.findUnique({ where: { id } });
    if (!cat) throw new NotFoundException("Category not found");
    return this.prisma.ecomCategory.update({ where: { id }, data: dto });
  }

  async deleteCategory(id: number) {
    const cat = await this.prisma.ecomCategory.findUnique({ where: { id } });
    if (!cat) throw new NotFoundException("Category not found");
    return this.prisma.ecomCategory.delete({ where: { id } });
  }

  async listCategories() {
    return this.prisma.ecomCategory.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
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

    const {
      images,
      variants,
      markets,
      basePrice,
      originCountryCode,
      category,
      ...productData
    } = dto;

    const resolvedBasePrice = basePrice ?? markets?.[0]?.price;
    if (resolvedBasePrice === undefined || resolvedBasePrice <= 0) {
      throw new BadRequestException(
        "basePrice or at least one market price is required",
      );
    }

    const normalizedOriginCountry = originCountryCode
      ? originCountryCode.trim().toUpperCase()
      : (vendor.primaryCountryCode ?? undefined);

    const normalizedCategory = category?.trim() || undefined;

    const normalizedProductImages = this.normalizeImages(images);

    const productCreatePayload = {
      ...productData,
      basePrice: resolvedBasePrice,
      vendorId: vendor.id,
      zipcode: vendor.zipcode,
      ...(normalizedCategory !== undefined && {
        category: normalizedCategory,
      }),
      ...(normalizedOriginCountry && {
        originCountryCode: normalizedOriginCountry,
      }),
      ...(normalizedProductImages && {
        images: { create: normalizedProductImages },
      }),
    };

    const hasPostCreateRelations =
      (dto.hasVariants && variants && variants.length > 0) ||
      (markets && markets.length > 0);

    if (!hasPostCreateRelations) {
      return this.prisma.ecomProduct.create({
        data: productCreatePayload,
        include: PRODUCT_INCLUDE,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const product = await tx.ecomProduct.create({
        data: productCreatePayload,
      });

      if (dto.hasVariants && variants && variants.length > 0) {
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
      }

      if (this.productMarketService && markets && markets.length > 0) {
        await this.productMarketService.upsertProductMarketsInternal(
          product.id,
          markets,
          tx,
        );
      }

      return tx.ecomProduct.findUniqueOrThrow({
        where: { id: product.id },
        include: PRODUCT_INCLUDE,
      });
    });
  }

  async update(userId: number, productId: number, dto: UpdateProductDto) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);

    const {
      images,
      variants,
      markets,
      originCountryCode,
      category,
      ...productData
    } = dto;

    return this.prisma.$transaction(async (tx) => {
      await tx.ecomProduct.update({
        where: { id: productId },
        data: {
          ...productData,
          ...(category !== undefined && {
            category: category ? category.trim() || null : null,
          }),
          ...(originCountryCode !== undefined && {
            originCountryCode: originCountryCode.trim().toUpperCase(),
          }),
        },
      });

      if (this.productMarketService && markets && markets.length > 0) {
        await this.productMarketService.upsertProductMarketsInternal(
          productId,
          markets,
          tx,
        );
      }

      return tx.ecomProduct.findUniqueOrThrow({
        where: { id: productId },
        include: PRODUCT_INCLUDE,
      });
    });
  }

  async delete(userId: number, productId: number) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    return this.prisma.ecomProduct.delete({ where: { id: productId } });
  }

  async findOne(
    id: number,
    query?: {
      country?: string;
      variantId?: number;
      quantity?: number;
    },
  ) {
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

    if (query?.country && this.productMarketService) {
      const availability =
        await this.productMarketService.checkProductAvailability({
          productId: product.id,
          countryCode: query.country,
          variantId: query.variantId,
          quantity: query.quantity ?? 1,
        });

      return {
        ...product,
        displayPrice: availability.marketPriceNumber ?? product.basePrice,
        currency: availability.currency ?? null,
        marketAvailability: {
          ...availability,
          requiresCountrySelection: false,
        },
      };
    }

    return {
      ...product,
      displayPrice: product.basePrice,
      marketAvailability: {
        available: null,
        reason: "COUNTRY_NOT_SELECTED",
        requiresCountrySelection: true,
        message: "Please select a country to view availability and local pricing",
      },
    };
  }

  async findAll(query: ProductQueryDto) {
    const {
      search,
      category,
      vendorId,
      zipcode,
      country,
      includeUnavailable = false,
      brand,
      sortBy = "newest",
      radiusKm = 50,
      minPrice,
      maxPrice,
      page = 1,
      limit = 20,
    } = query;
    const skip = (page - 1) * limit;
    const normalizedCategory = category?.trim() || undefined;

    // 1. Country-based market filtering mode (?country=US)
    if (country && this.productMarketService) {
      const countryCode = country.trim().toUpperCase();
      const baseWhere: any = {
        isActive: true,
        approvalStatus: "APPROVED",
        vendor: { isActive: true, approvalStatus: "APPROVED" },
        ...(normalizedCategory && { category: normalizedCategory }),
        ...(vendorId && { vendorId }),
        ...(brand && { brand: { contains: brand } }),
        ...(!includeUnavailable && {
          markets: {
            some: {
              countryCode,
              isActive: true,
              isAvailable: true,
              approvalStatus: "APPROVED",
              ...(minPrice !== undefined || maxPrice !== undefined
                ? {
                    price: {
                      ...(minPrice !== undefined && { gte: minPrice }),
                      ...(maxPrice !== undefined && { lte: maxPrice }),
                    },
                  }
                : {}),
            },
          },
        }),
        ...(search && {
          OR: [
            { name: { contains: search } },
            { description: { contains: search } },
            { category: { contains: search } },
            { tags: { contains: search } },
            { brand: { contains: search } },
            { sku: { contains: search } },
          ],
        }),
      };

      const candidates = await this.prisma.ecomProduct.findMany({
        where: baseWhere,
        include: PRODUCT_INCLUDE,
        orderBy: this.resolveOrderBy(sortBy),
        take: 500,
      });

      const availabilityMap =
        await this.productMarketService.checkProductsAvailabilityBatch(
          candidates.map((p) => p.id),
          countryCode,
        );

      let enriched = candidates
        .map((product) => {
          const avail = availabilityMap.get(product.id);
          const marketPrice = avail?.marketPriceNumber ?? product.basePrice;
          return {
            ...product,
            displayPrice: marketPrice,
            currency: avail?.currency ?? null,
            marketAvailability: {
              available: avail?.available ?? false,
              reason: avail?.reason ?? "INVALID_COUNTRY",
              message: avail?.message ?? "Availability unavailable",
              availableStock: avail?.availableStock ?? 0,
              requiresCountrySelection: false,
            },
          };
        })
        .filter((item) => {
          if (!includeUnavailable && !item.marketAvailability.available) {
            return false;
          }
          if (
            minPrice !== undefined &&
            Number(item.displayPrice) < Number(minPrice)
          ) {
            return false;
          }
          if (
            maxPrice !== undefined &&
            Number(item.displayPrice) > Number(maxPrice)
          ) {
            return false;
          }
          return true;
        });

      if (sortBy === "price_asc") {
        enriched = enriched.sort(
          (a, b) => Number(a.displayPrice) - Number(b.displayPrice),
        );
      } else if (sortBy === "price_desc") {
        enriched = enriched.sort(
          (a, b) => Number(b.displayPrice) - Number(a.displayPrice),
        );
      }

      const total = enriched.length;
      const pageItems = enriched.slice(skip, skip + limit);

      if (pageItems.length > 0) {
        this.analyticsTracker
          ?.recordImpressions(
            pageItems.map((p) => ({ id: p.id, vendorId: p.vendorId })),
          )
          .catch(() => undefined);
      }

      return {
        data: pageItems,
        countrySelected: true,
        selectedCountry: countryCode,
        selectCountryPrompt: false,
        pagination: {
          currentPage: page,
          totalPages: Math.ceil(total / limit),
          totalItems: total,
          itemsPerPage: limit,
          hasNextPage: page < Math.ceil(total / limit),
          hasPreviousPage: page > 1,
        },
      };
    }

    // 2. Legacy location filter (zipcode radius) or no country selected
    let zipcodeFilter: string[] | undefined;
    if (zipcode) {
      const nearby = await this.geoService.findNearbyZipCodes(
        zipcode,
        radiusKm,
      );
      zipcodeFilter = nearby.map((z) => z.zipcode);
      if (zipcodeFilter.length === 0) return this.emptyPage(page, limit);
    }

    const where: any = {
      isActive: true,
      ...(normalizedCategory && { category: normalizedCategory }),
      ...(vendorId && { vendorId }),
      ...(brand && { brand: { contains: brand } }),
      ...(zipcodeFilter && { zipcode: { in: zipcodeFilter } }),
      ...(minPrice !== undefined || maxPrice !== undefined
        ? {
            basePrice: {
              ...(minPrice !== undefined && { gte: minPrice }),
              ...(maxPrice !== undefined && { lte: maxPrice }),
            },
          }
        : {}),
      ...(search && {
        OR: [
          { name: { contains: search } },
          { description: { contains: search } },
          { category: { contains: search } },
          { tags: { contains: search } },
          { brand: { contains: search } },
        ],
      }),
    };

    const [products, total] = await Promise.all([
      this.prisma.ecomProduct.findMany({
        where,
        skip,
        take: limit,
        include: PRODUCT_INCLUDE,
        orderBy: this.resolveOrderBy(sortBy),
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

    const mapped = products.map((product) => ({
      ...product,
      displayPrice: product.basePrice,
      ...(zipcode
        ? {}
        : {
            marketAvailability: {
              available: null,
              reason: "COUNTRY_NOT_SELECTED",
              requiresCountrySelection: true,
              message:
                "Please select a country to verify availability and local pricing",
            },
          }),
    }));

    return {
      data: mapped,
      countrySelected: false,
      selectCountryPrompt: !zipcode,
      promptMessage: zipcode
        ? undefined
        : "Please select a country to view market-specific products and prices",
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
        hasNextPage: page < Math.ceil(total / limit),
        hasPreviousPage: page > 1,
      },
    };
  }

  private resolveOrderBy(sortBy?: string): any {
    switch (sortBy) {
      case "price_asc":
        return { basePrice: "asc" };
      case "price_desc":
        return { basePrice: "desc" };
      case "rating":
        return [{ averageRating: "desc" }, { createdAt: "desc" }];
      case "newest":
      default:
        return { createdAt: "desc" };
    }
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
    const normalizedCategory = category?.trim() || undefined;

    const where: any = {
      vendorId: vendor.id,
      ...(normalizedCategory && { category: normalizedCategory }),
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

  private emptyPage(page: number, limit: number) {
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
    };
  }
}
