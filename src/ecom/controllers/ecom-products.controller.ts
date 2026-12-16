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
  AdminApproveProductDto,
  AdminApproveProductMarketDto,
  ProductCountryQueryDto,
  CheckAvailabilityBatchDto,
} from "../dto/product.dto";

@ApiTags("E-Commerce / Products")
@Controller("ecom")
export class EcomProductsController {
  constructor(
    private readonly productsService: EcomProductsService,
    private readonly productMarketService: ProductMarketService,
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
    summary: "Get product detail with variants, reviews, and optional market price/availability",
  })
  @ApiParam({ name: "id", type: Number })
  findOne(
    @Param("id", ParseIntPipe) id: number,
    @Query() query: ProductCountryQueryDto,
  ) {
    return this.productsService.findOne(id, query);
  }

  @Get("products/:id/availability")
  @ApiOperation({
    summary: "Check country market availability, stock, and local price for a product",
  })
  @ApiParam({ name: "id", type: Number })
  checkProductAvailability(
    @Param("id", ParseIntPipe) productId: number,
    @Query() query: ProductCountryQueryDto,
  ) {
    return this.productMarketService.checkProductAvailability({
      productId,
      countryCode: query.country,
      variantId: query.variantId,
      quantity: query.quantity ?? 1,
    });
  }

  @Post("availability/check")
  @ApiOperation({
    summary: "Check country market availability for multiple products/variants",
  })
  async checkAvailabilityBatch(@Body() dto: CheckAvailabilityBatchDto) {
    const results = await Promise.all(
      dto.items.map((item) =>
        this.productMarketService.checkProductAvailability({
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity ?? 1,
          countryCode: dto.countryCode,
        }),
      ),
    );
    return {
      countryCode: dto.countryCode.trim().toUpperCase(),
      allAvailable: results.every((r) => r.available),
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
