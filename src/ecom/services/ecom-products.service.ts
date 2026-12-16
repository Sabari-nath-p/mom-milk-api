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
import { DeliveryEligibilityService } from "./delivery-eligibility.service";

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
  category: { select: { id: true, name: true } },
  shippingProfile: true,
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
    @Optional() private deliveryEligibilityService?: DeliveryEligibilityService,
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
      inventories,
      restrictions,
      basePrice,
      originCountryCode,
      weightKg,
      lengthCm,
      widthCm,
      heightCm,
      ...productData
    } = dto;

    const resolvedBasePrice = basePrice ?? markets?.[0]?.price;
    if (resolvedBasePrice === undefined || resolvedBasePrice <= 0) {
      throw new BadRequestException(
        "basePrice or at least one market price is required",
      );
    }

    if (productData.shippingProfileId !== undefined) {
      const profile = await this.prisma.shippingProfile.findUnique({
        where: { id: productData.shippingProfileId },
      });
      if (!profile || profile.vendorId !== vendor.id) {
        throw new ForbiddenException(
          "Invalid shippingProfileId for your vendor account",
        );
      }
    }

    const normalizedOriginCountry = originCountryCode
      ? originCountryCode.trim().toUpperCase()
      : (vendor.primaryCountryCode ?? undefined);

    const normalizedProductImages = this.normalizeImages(images);

    const productCreatePayload = {
      ...productData,
      basePrice: resolvedBasePrice,
      vendorId: vendor.id,
      zipcode: vendor.zipcode,
      ...(normalizedOriginCountry && {
        originCountryCode: normalizedOriginCountry,
      }),
      ...(weightKg !== undefined && {
        weightKg: new Prisma.Decimal(weightKg.toFixed(3)),
      }),
      ...(lengthCm !== undefined && {
        lengthCm: new Prisma.Decimal(lengthCm.toFixed(2)),
      }),
      ...(widthCm !== undefined && {
        widthCm: new Prisma.Decimal(widthCm.toFixed(2)),
      }),
      ...(heightCm !== undefined && {
        heightCm: new Prisma.Decimal(heightCm.toFixed(2)),
      }),
      ...(normalizedProductImages && {
        images: { create: normalizedProductImages },
      }),
    };

    const hasPostCreateRelations =
      (dto.hasVariants && variants && variants.length > 0) ||
      (markets && markets.length > 0) ||
      (inventories && inventories.length > 0) ||
      (restrictions && restrictions.length > 0);

    if (!hasPostCreateRelations && (!vendor.primaryCountryCode || !this.productMarketService)) {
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
          const {
            images: variantImages,
            weightKg: vWeightKg,
            lengthCm: vLengthCm,
            widthCm: vWidthCm,
            heightCm: vHeightCm,
            ...variantData
          } = variantDto;
          const normalizedVariantImages = this.normalizeImages(variantImages);

          await tx.ecomProductVariant.create({
            data: {
              ...variantData,
              productId: product.id,
              ...(vWeightKg !== undefined && {
                weightKg: new Prisma.Decimal(vWeightKg.toFixed(3)),
              }),
              ...(vLengthCm !== undefined && {
                lengthCm: new Prisma.Decimal(vLengthCm.toFixed(2)),
              }),
              ...(vWidthCm !== undefined && {
                widthCm: new Prisma.Decimal(vWidthCm.toFixed(2)),
              }),
              ...(vHeightCm !== undefined && {
                heightCm: new Prisma.Decimal(vHeightCm.toFixed(2)),
              }),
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

      if (this.productMarketService) {
        if (markets && markets.length > 0) {
          await this.productMarketService.upsertProductMarketsInternal(
            product.id,
            markets,
            tx,
          );
        } else if (markets === undefined && vendor.primaryCountryCode) {
          // Legacy callers rely on the product being sellable in the vendor's primary country
          const country = await tx.country?.findUnique?.({
            where: { code: vendor.primaryCountryCode },
          });
          if (country && country.isActive) {
            await this.productMarketService.upsertProductMarketsInternal(
              product.id,
              [{ countryCode: country.code, price: resolvedBasePrice }],
              tx,
            );
          }
        }

        if (inventories && inventories.length > 0) {
          await this.productMarketService.upsertProductInventoriesInternal(
            product.id,
            vendor.id,
            inventories,
            tx,
          );
        }
      }

      if (restrictions && restrictions.length > 0 && tx.productRestriction) {
        for (const r of restrictions) {
          await tx.productRestriction.create({
            data: {
              productId: product.id,
              countryCode: r.countryCode.trim().toUpperCase(),
              regionCode: r.regionCode?.trim(),
              cityName: r.cityName?.trim(),
              postalCode: r.postalCode?.trim(),
              restrictionType: r.restrictionType?.trim() || "RESTRICTED",
              reason: r.reason?.trim(),
              isActive: r.isActive ?? true,
            },
          });
        }
      }

      return tx.ecomProduct.findUniqueOrThrow({
        where: { id: product.id },
        include: PRODUCT_INCLUDE,
      });
    });
  }

  async update(userId: number, productId: number, dto: UpdateProductDto) {
    const { vendor } = await this.vendorService.ensureVendorOwnsProduct(
      userId,
      productId,
    );

    const {
      images,
      variants,
      markets,
      inventories,
      restrictions,
      originCountryCode,
      weightKg,
      lengthCm,
      widthCm,
      heightCm,
      ...productData
    } = dto;

    if (productData.shippingProfileId !== undefined) {
      const profile = await this.prisma.shippingProfile.findUnique({
        where: { id: productData.shippingProfileId },
      });
      if (!profile || profile.vendorId !== vendor.id) {
        throw new ForbiddenException(
          "Invalid shippingProfileId for your vendor account",
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.ecomProduct.update({
        where: { id: productId },
        data: {
          ...productData,
          ...(originCountryCode !== undefined && {
            originCountryCode: originCountryCode.trim().toUpperCase(),
          }),
          ...(weightKg !== undefined && {
            weightKg: new Prisma.Decimal(weightKg.toFixed(3)),
          }),
          ...(lengthCm !== undefined && {
            lengthCm: new Prisma.Decimal(lengthCm.toFixed(2)),
          }),
          ...(widthCm !== undefined && {
            widthCm: new Prisma.Decimal(widthCm.toFixed(2)),
          }),
          ...(heightCm !== undefined && {
            heightCm: new Prisma.Decimal(heightCm.toFixed(2)),
          }),
        },
      });

      if (this.productMarketService) {
        if (markets && markets.length > 0) {
          await this.productMarketService.upsertProductMarketsInternal(
            productId,
            markets,
            tx,
          );
        }
        if (inventories && inventories.length > 0) {
          await this.productMarketService.upsertProductInventoriesInternal(
            productId,
            vendor.id,
            inventories,
            tx,
          );
        }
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
    destination?: {
      country?: string;
      region?: string;
      city?: string;
      zipcode?: string;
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

    if (destination?.country && this.deliveryEligibilityService) {
      const eligibility =
        await this.deliveryEligibilityService.checkProductEligibility({
          productId: product.id,
          variantId: destination.variantId,
          quantity: destination.quantity ?? 1,
          destination: {
            countryCode: destination.country,
            regionCode: destination.region,
            cityName: destination.city,
            postalCode: destination.zipcode,
          },
        });

      return {
        ...product,
        displayPrice: eligibility.marketPriceNumber ?? product.basePrice,
        currency: eligibility.currency ?? null,
        deliveryAvailability: {
          ...eligibility,
          requiresLocationSelection: false,
        },
      };
    }

    return {
      ...product,
      displayPrice: product.basePrice,
      deliveryAvailability: {
        deliverable: null,
        reason: "DESTINATION_NOT_SELECTED",
        requiresLocationSelection: true,
        message:
          "Select a delivery destination to verify product eligibility and market pricing",
      },
    };
  }

  async findAll(query: ProductQueryDto) {
    const {
      search,
      categoryId,
      vendorId,
      zipcode,
      country,
      region,
      city,
      includeUndeliverable = false,
      brand,
      sortBy = "newest",
      radiusKm = 50,
      minPrice,
      maxPrice,
      page = 1,
      limit = 20,
    } = query;
    const skip = (page - 1) * limit;

    // 1. International destination-aware listing mode (?country=US&region=CA&zipcode=90001)
    if (country && this.deliveryEligibilityService) {
      const countryCode = country.trim().toUpperCase();
      const baseWhere: any = {
        isActive: true,
        approvalStatus: "APPROVED",
        vendor: { isActive: true, approvalStatus: "APPROVED" },
        ...(categoryId && { categoryId }),
        ...(vendorId && { vendorId }),
        ...(brand && { brand: { contains: brand } }),
        ...(!includeUndeliverable && {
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

      const eligibilityMap =
        await this.deliveryEligibilityService.checkProductsEligibilityBatch(
          candidates.map((p) => p.id),
          {
            countryCode,
            regionCode: region,
            cityName: city,
            postalCode: zipcode,
          },
        );

      let enriched = candidates
        .map((product) => {
          const elig = eligibilityMap.get(product.id);
          const marketPrice = elig?.marketPriceNumber ?? product.basePrice;
          return {
            ...product,
            displayPrice: marketPrice,
            currency: elig?.currency ?? null,
            deliveryAvailability: {
              deliverable: elig?.deliverable ?? false,
              reason: elig?.reason ?? "INVALID_DESTINATION",
              message: elig?.message ?? "Delivery eligibility unavailable",
              warehouseId: elig?.warehouseId ?? null,
              availableStock: elig?.availableStock ?? 0,
              requiresLocationSelection: false,
            },
          };
        })
        .filter((item) => {
          if (!includeUndeliverable && !item.deliveryAvailability.deliverable) {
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
        destinationSelected: true,
        destination: {
          countryCode,
          regionCode: region?.trim() || null,
          cityName: city?.trim() || null,
          postalCode: zipcode?.trim() || null,
        },
        selectDeliveryLocationPrompt: false,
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

    // 2. Legacy location filter (zipcode radius) or no location selected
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
      ...(categoryId && { categoryId }),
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
            deliveryAvailability: {
              deliverable: null,
              reason: "DESTINATION_NOT_SELECTED",
              requiresLocationSelection: true,
              message:
                "Select a delivery location to verify whether this product can be delivered to your address",
            },
          }),
    }));

    return {
      data: mapped,
      destinationSelected: Boolean(zipcode),
      selectDeliveryLocationPrompt: !zipcode,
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
        return [{ avgRating: "desc" }, { createdAt: "desc" }];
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

    const { images, weightKg, lengthCm, widthCm, heightCm, ...variantData } = dto;
    const normalizedImages = this.normalizeImages(images);

    return this.prisma.ecomProductVariant.create({
      data: {
        productId,
        ...variantData,
        ...(weightKg !== undefined && {
          weightKg: new Prisma.Decimal(weightKg.toFixed(3)),
        }),
        ...(lengthCm !== undefined && {
          lengthCm: new Prisma.Decimal(lengthCm.toFixed(2)),
        }),
        ...(widthCm !== undefined && {
          widthCm: new Prisma.Decimal(widthCm.toFixed(2)),
        }),
        ...(heightCm !== undefined && {
          heightCm: new Prisma.Decimal(heightCm.toFixed(2)),
        }),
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

    const { images, weightKg, lengthCm, widthCm, heightCm, ...variantData } = dto;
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
        ...(weightKg !== undefined && {
          weightKg: new Prisma.Decimal(weightKg.toFixed(3)),
        }),
        ...(lengthCm !== undefined && {
          lengthCm: new Prisma.Decimal(lengthCm.toFixed(2)),
        }),
        ...(widthCm !== undefined && {
          widthCm: new Prisma.Decimal(widthCm.toFixed(2)),
        }),
        ...(heightCm !== undefined && {
          heightCm: new Prisma.Decimal(heightCm.toFixed(2)),
        }),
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
      categoryId,
      isActive,
      minPrice,
      maxPrice,
      page = 1,
      limit = 20,
    } = query;
    const term = search?.trim();

    const where: any = {
      vendorId: vendor.id,
      ...(categoryId && { categoryId }),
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
          { category: { name: { contains: term } } },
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
