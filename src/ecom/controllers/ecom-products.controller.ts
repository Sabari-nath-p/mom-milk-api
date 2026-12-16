import {
  Controller,
  Post,
  Put,
  Get,
  Patch,
  Delete,
  Body,
  Request,
  UseGuards,
  Param,
  ParseIntPipe,
  Query,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiParam,
  ApiQuery,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { AdminGuard } from "../../auth/guards/admin.guard";
import { EcomProductsService } from "../services/ecom-products.service";
import { ProductMarketService } from "../services/product-market.service";
import { DeliveryEligibilityService } from "../services/delivery-eligibility.service";
import {
  CreateProductDto,
  UpdateProductDto,
  ProductQueryDto,
  CreateVariantDto,
  UpdateVariantDto,
  CreateCategoryDto,
  UpdateCategoryDto,
  AddProductImagesDto,
  AddVariantImagesDto,
  UpsertProductMarketsDto,
  UpdateProductMarketDto,
  UpsertProductInventoriesDto,
  AssignShippingProfileDto,
  CreateProductRestrictionDto,
  AdminApproveProductDto,
  AdminApproveProductMarketDto,
  ProductDestinationQueryDto,
  CheckEligibilityBatchDto,
} from "../dto/product.dto";

@ApiTags("E-Commerce / Products")
@Controller("ecom")
export class EcomProductsController {
  constructor(
    private readonly productsService: EcomProductsService,
    private readonly productMarketService: ProductMarketService,
    private readonly deliveryEligibilityService: DeliveryEligibilityService,
  ) {}

  // ─── Categories (Public read, Admin write) ────────────────────────────────

  @Get("categories")
  @ApiOperation({ summary: "List all active product categories" })
  listCategories() {
    return this.productsService.listCategories();
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Post("admin/categories")
  @ApiOperation({ summary: "[Admin] Create product category" })
  createCategory(@Body() dto: CreateCategoryDto) {
    return this.productsService.createCategory(dto);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Patch("admin/categories/:id")
  @ApiOperation({ summary: "[Admin] Update product category" })
  @ApiParam({ name: "id", type: Number })
  updateCategory(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.productsService.updateCategory(id, dto);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Delete("admin/categories/:id")
  @ApiOperation({ summary: "[Admin] Delete product category" })
  @ApiParam({ name: "id", type: Number })
  deleteCategory(@Param("id", ParseIntPipe) id: number) {
    return this.productsService.deleteCategory(id);
  }

  // ─── Products (Public read) ───────────────────────────────────────────────

  @Get("products")
  @ApiOperation({
    summary: "Browse products with filters (search, category, location radius)",
  })
  findAll(@Query() query: ProductQueryDto) {
    return this.productsService.findAll(query);
  }

  @Get("products/:id")
  @ApiOperation({
    summary: "Get product detail with variants, reviews, and optional destination eligibility",
  })
  @ApiParam({ name: "id", type: Number })
  findOne(
    @Param("id", ParseIntPipe) id: number,
    @Query() destination: ProductDestinationQueryDto,
  ) {
    return this.productsService.findOne(id, destination);
  }

  @Get("products/:id/eligibility")
  @ApiOperation({
    summary: "Check delivery eligibility, warehouse availability, and local market price for a product",
  })
  @ApiParam({ name: "id", type: Number })
  checkProductEligibility(
    @Param("id", ParseIntPipe) productId: number,
    @Query() query: ProductDestinationQueryDto,
  ) {
    return this.deliveryEligibilityService.checkProductEligibility({
      productId,
      variantId: query.variantId,
      quantity: query.quantity ?? 1,
      destination: {
        countryCode: query.country,
        regionCode: query.region,
        cityName: query.city,
        postalCode: query.zipcode,
      },
    });
  }

  @Post("eligibility/check")
  @ApiOperation({
    summary: "Check delivery eligibility for multiple products/variants at a destination",
  })
  async checkEligibilityBatch(@Body() dto: CheckEligibilityBatchDto) {
    const results = await Promise.all(
      dto.items.map((item) =>
        this.deliveryEligibilityService.checkProductEligibility({
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity ?? 1,
          destination: {
            countryCode: dto.countryCode,
            regionCode: dto.regionCode,
            cityName: dto.cityName,
            postalCode: dto.postalCode,
          },
        }),
      ),
    );
    return {
      destination: {
        countryCode: dto.countryCode.trim().toUpperCase(),
        regionCode: dto.regionCode?.trim() || null,
        cityName: dto.cityName?.trim() || null,
        postalCode: dto.postalCode?.trim() || null,
      },
      allDeliverable: results.every((r) => r.deliverable),
      items: results,
    };
  }

  // ─── Vendor Products (Auth required) ─────────────────────────────────────

  // GET /ecom/vendor/my-products lives in VendorController (route order).

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("products")
  @ApiOperation({
    summary: "[Vendor] Create a new product",
    description:
      "Creates a new product with optional product-level images and variants (each variant also supports its own images array).",
  })
  create(@Request() req, @Body() dto: CreateProductDto) {
    return this.productsService.create(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Patch("products/:id")
  @ApiOperation({ summary: "[Vendor] Update a product" })
  @ApiParam({ name: "id", type: Number })
  update(
    @Request() req,
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateProductDto,
  ) {
    return this.productsService.update(req.user.id, id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Delete("products/:id")
  @ApiOperation({ summary: "[Vendor] Delete a product" })
  @ApiParam({ name: "id", type: Number })
  delete(@Request() req, @Param("id", ParseIntPipe) id: number) {
    return this.productsService.delete(req.user.id, id);
  }

  // ─── Variants ─────────────────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("products/:id/variants")
  @ApiOperation({ summary: "[Vendor] Add a variant to a product" })
  @ApiParam({ name: "id", type: Number })
  addVariant(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Body() dto: CreateVariantDto,
  ) {
    return this.productsService.addVariant(req.user.id, productId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Patch("products/:id/variants/:variantId")
  @ApiOperation({ summary: "[Vendor] Update a variant" })
  @ApiParam({ name: "id", type: Number })
  @ApiParam({ name: "variantId", type: Number })
  updateVariant(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Param("variantId", ParseIntPipe) variantId: number,
    @Body() dto: UpdateVariantDto,
  ) {
    return this.productsService.updateVariant(
      req.user.id,
      productId,
      variantId,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Delete("products/:id/variants/:variantId")
  @ApiOperation({ summary: "[Vendor] Delete a variant" })
  @ApiParam({ name: "id", type: Number })
  @ApiParam({ name: "variantId", type: Number })
  deleteVariant(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Param("variantId", ParseIntPipe) variantId: number,
  ) {
    return this.productsService.deleteVariant(
      req.user.id,
      productId,
      variantId,
    );
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("products/:id/variants/:variantId/images")
  @ApiOperation({ summary: "[Vendor] Add images to a product variant" })
  @ApiParam({ name: "id", type: Number })
  @ApiParam({ name: "variantId", type: Number })
  addVariantImages(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Param("variantId", ParseIntPipe) variantId: number,
    @Body() body: AddVariantImagesDto,
  ) {
    return this.productsService.addVariantImages(
      req.user.id,
      productId,
      variantId,
      body.images,
    );
  }

  // ─── Images ───────────────────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("products/:id/images")
  @ApiOperation({ summary: "[Vendor] Add images to a product (or specific variant via variantId)" })
  @ApiParam({ name: "id", type: Number })
  addImages(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Body() body: AddProductImagesDto,
  ) {
    return this.productsService.addImages(req.user.id, productId, body.images);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Delete("images/:imageId")
  @ApiOperation({ summary: "[Vendor] Delete a product image" })
  @ApiParam({ name: "imageId", type: Number })
  deleteImage(@Request() req, @Param("imageId", ParseIntPipe) imageId: number) {
    return this.productsService.deleteImage(req.user.id, imageId);
  }

  // ─── International Markets, Inventory, Restrictions & Shipping Profiles ───

  @Get("products/:id/markets")
  @ApiOperation({ summary: "List configured country markets for a product" })
  @ApiParam({ name: "id", type: Number })
  listProductMarkets(@Param("id", ParseIntPipe) productId: number) {
    return this.productMarketService.listProductMarkets(productId);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Put("products/:id/markets")
  @ApiOperation({ summary: "[Vendor] Configure or update selling country markets for a product" })
  @ApiParam({ name: "id", type: Number })
  upsertProductMarkets(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Body() dto: UpsertProductMarketsDto,
  ) {
    return this.productMarketService.upsertProductMarkets(
      req.user.id,
      productId,
      dto.markets,
    );
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Patch("products/:id/markets/:countryCode")
  @ApiOperation({ summary: "[Vendor] Update country-specific pricing or availability" })
  updateProductMarket(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Param("countryCode") countryCode: string,
    @Body() dto: UpdateProductMarketDto,
  ) {
    return this.productMarketService.updateProductMarket(
      req.user.id,
      productId,
      countryCode,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Delete("products/:id/markets/:countryCode")
  @ApiOperation({ summary: "[Vendor] Remove a country market listing from product" })
  deleteProductMarket(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Param("countryCode") countryCode: string,
  ) {
    return this.productMarketService.deleteProductMarket(
      req.user.id,
      productId,
      countryCode,
    );
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get("products/:id/inventory")
  @ApiOperation({ summary: "[Vendor] Get warehouse inventory for a product" })
  getProductInventory(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
  ) {
    return this.productMarketService.getProductInventory(req.user.id, productId);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Put("products/:id/inventory")
  @ApiOperation({ summary: "[Vendor] Upsert warehouse inventory for product and variants" })
  upsertProductInventory(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Body() dto: UpsertProductInventoriesDto,
  ) {
    return this.productMarketService.upsertProductInventories(
      req.user.id,
      productId,
      dto.inventories,
    );
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get("products/:id/restrictions")
  @ApiOperation({ summary: "[Vendor] List product shipping restrictions" })
  listProductRestrictions(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
  ) {
    return this.productMarketService.listProductRestrictions(
      req.user.id,
      productId,
    );
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("products/:id/restrictions")
  @ApiOperation({ summary: "[Vendor] Add a product shipping restriction" })
  addProductRestriction(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Body() dto: CreateProductRestrictionDto,
  ) {
    return this.productMarketService.addProductRestriction(
      req.user.id,
      productId,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Delete("products/:id/restrictions/:restrictionId")
  @ApiOperation({ summary: "[Vendor] Delete a product shipping restriction" })
  deleteProductRestriction(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Param("restrictionId", ParseIntPipe) restrictionId: number,
  ) {
    return this.productMarketService.deleteProductRestriction(
      req.user.id,
      productId,
      restrictionId,
    );
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Patch("products/:id/shipping-profile")
  @ApiOperation({ summary: "[Vendor] Assign or clear a reusable shipping profile" })
  assignShippingProfile(
    @Request() req,
    @Param("id", ParseIntPipe) productId: number,
    @Body() dto: AssignShippingProfileDto,
  ) {
    return this.productMarketService.assignShippingProfile(
      req.user.id,
      productId,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Patch("admin/products/:id/approval")
  @ApiOperation({ summary: "[Admin] Approve or reject master product" })
  adminApproveProduct(
    @Param("id", ParseIntPipe) productId: number,
    @Body() dto: AdminApproveProductDto,
  ) {
    return this.productMarketService.adminUpdateProductApproval(productId, dto);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Patch("admin/products/:id/markets/:countryCode/approval")
  @ApiOperation({ summary: "[Admin] Approve or reject a product listing for a specific country" })
  adminApproveProductMarket(
    @Param("id", ParseIntPipe) productId: number,
    @Param("countryCode") countryCode: string,
    @Body() dto: AdminApproveProductMarketDto,
  ) {
    return this.productMarketService.adminUpdateProductMarketApproval(
      productId,
      countryCode,
      dto,
    );
  }
}
