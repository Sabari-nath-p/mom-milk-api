import {
  Controller,
  Post,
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
import { OptionalJwtAuthGuard } from "../../auth/guards/optional-jwt-auth.guard";
import { AdminGuard } from "../../auth/guards/admin.guard";
import { MarketplaceService } from "../services/marketplace.service";
import {
  CreateListingDto,
  UpdateListingDto,
  UpdateListingStatusDto,
  ListingQueryDto,
} from "../dto/listing.dto";
import { MarketplaceImageDto } from "../dto/listing.dto";

@ApiTags("Marketplace")
@Controller("marketplace")
export class MarketplaceController {
  constructor(private readonly marketplaceService: MarketplaceService) {}

  private parsePositiveInt(value: unknown, fallback: number) {
    if (value === undefined || value === null || value === "") return fallback;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    const intValue = Math.floor(parsed);
    return intValue > 0 ? intValue : fallback;
  }

  private parseOptionalPositiveInt(value: unknown): number | undefined {
    if (value === undefined || value === null || value === "") return undefined;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return undefined;
    const intValue = Math.floor(parsed);
    return intValue > 0 ? intValue : undefined;
  }

  private parseOptionalFiniteNumber(value: unknown): number | undefined {
    if (value === undefined || value === null || value === "") return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  // ─── Public: Browse ───────────────────────────────────────────────────────

  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth()
  @Get("listings")
  @ApiOperation({
    summary:
      "Browse active marketplace listings (P2P sorted nearby-to-farther across countries by default unless strictCountry=true) and vendor products (filtered by country)",
  })
  browse(@Query() query: ListingQueryDto, @Request() req?: any) {
    return this.marketplaceService.browse(query, req?.user?.id ?? null);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth()
  @Get("currency")
  @ApiOperation({
    summary:
      "Get currency symbol, code, and decimal precision matching country/zipcode/pincode/coordinates or selected address",
  })
  @ApiQuery({
    name: "zipcode",
    required: false,
    description: "Zipcode to resolve currency for (e.g. 600001 → INR ₹)",
  })
  @ApiQuery({ name: "pincode", required: false })
  @ApiQuery({ name: "country", required: false, example: "India" })
  @ApiQuery({ name: "addressId", required: false, type: Number })
  @ApiQuery({ name: "latitude", required: false, type: Number })
  @ApiQuery({ name: "longitude", required: false, type: Number })
  @ApiQuery({ name: "lat", required: false, type: Number })
  @ApiQuery({ name: "lng", required: false, type: Number })
  @ApiQuery({ name: "lon", required: false, type: Number })
  getCurrency(
    @Query("zipcode") zipcode?: string,
    @Query("pincode") pincode?: string,
    @Query("country") country?: string,
    @Query("addressId") addressId?: string,
    @Query("latitude") latitude?: string,
    @Query("longitude") longitude?: string,
    @Query("lat") lat?: string,
    @Query("lng") lng?: string,
    @Query("lon") lon?: string,
    @Request() req?: any,
  ) {
    if (
      zipcode &&
      !pincode &&
      !country &&
      !addressId &&
      !latitude &&
      !longitude &&
      !lat &&
      !lng &&
      !lon
    ) {
      return this.marketplaceService.getCurrencyByZipcode(zipcode);
    }
    return this.marketplaceService.resolveCurrency({
      userId: req?.user?.id ?? null,
      addressId: this.parseOptionalPositiveInt(addressId),
      zipcode,
      pincode,
      country,
      latitude: this.parseOptionalFiniteNumber(latitude ?? lat),
      longitude: this.parseOptionalFiniteNumber(longitude ?? lng ?? lon),
    });
  }

  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth()
  @Get("vendor-products/:id")
  @ApiOperation({
    summary: "Get vendor product details by ID for marketplace users",
  })
  @ApiParam({ name: "id", type: Number, description: "Vendor EcomProduct ID" })
  @ApiQuery({
    name: "zipcode",
    required: false,
    description: "Your zipcode/pincode to compute distance",
  })
  @ApiQuery({
    name: "pincode",
    required: false,
    description: "Alias for zipcode",
  })
  @ApiQuery({
    name: "addressId",
    required: false,
    description: "Saved address ID for authenticated user distance lookup",
  })
  @ApiQuery({ name: "latitude", required: false, type: Number })
  @ApiQuery({ name: "longitude", required: false, type: Number })
  @ApiQuery({ name: "lat", required: false, type: Number })
  @ApiQuery({ name: "lng", required: false, type: Number })
  @ApiQuery({ name: "lon", required: false, type: Number })
  getVendorProductDetail(
    @Param("id", ParseIntPipe) id: number,
    @Query("zipcode") zipcode?: string,
    @Query("pincode") pincode?: string,
    @Query("addressId") addressId?: string,
    @Request() req?: any,
    @Query("latitude") latitude?: string,
    @Query("longitude") longitude?: string,
    @Query("lat") lat?: string,
    @Query("lng") lng?: string,
    @Query("lon") lon?: string,
  ) {
    return this.marketplaceService.getVendorProductDetail(id, {
      zipcode,
      pincode,
      addressId: this.parseOptionalPositiveInt(addressId),
      userId: req?.user?.id ?? null,
      latitude: this.parseOptionalFiniteNumber(latitude ?? lat),
      longitude: this.parseOptionalFiniteNumber(longitude ?? lng ?? lon),
    });
  }

  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth()
  @Get("listings/:id")
  @ApiOperation({
    summary:
      "Get marketplace listing detail (pass isFromVendor=true for vendor products)",
  })
  @ApiParam({ name: "id", type: Number })
  @ApiQuery({ name: "zipcode", required: false, description: "Your zipcode to compute distance" })
  @ApiQuery({
    name: "isFromVendor",
    required: false,
    type: Boolean,
    description:
      "Set to true when fetching details for a vendor e-commerce product from /marketplace/listings",
  })
  @ApiQuery({
    name: "pincode",
    required: false,
    description: "Alias for zipcode",
  })
  @ApiQuery({
    name: "addressId",
    required: false,
    description: "Saved address ID for authenticated user distance lookup",
  })
  @ApiQuery({ name: "latitude", required: false, type: Number })
  @ApiQuery({ name: "longitude", required: false, type: Number })
  @ApiQuery({ name: "lat", required: false, type: Number })
  @ApiQuery({ name: "lng", required: false, type: Number })
  @ApiQuery({ name: "lon", required: false, type: Number })
  getOne(
    @Param("id", ParseIntPipe) id: number,
    @Query("zipcode") zipcode?: string,
    @Query("isFromVendor") isFromVendor?: string,
    @Query("pincode") pincode?: string,
    @Query("addressId") addressId?: string,
    @Request() req?: any,
    @Query("latitude") latitude?: string,
    @Query("longitude") longitude?: string,
    @Query("lat") lat?: string,
    @Query("lng") lng?: string,
    @Query("lon") lon?: string,
  ) {
    return this.marketplaceService.getOne(id, {
      zipcode,
      pincode,
      addressId: this.parseOptionalPositiveInt(addressId),
      userId: req?.user?.id ?? null,
      isFromVendor: isFromVendor === "true" || isFromVendor === "1",
      latitude: this.parseOptionalFiniteNumber(latitude ?? lat),
      longitude: this.parseOptionalFiniteNumber(longitude ?? lng ?? lon),
    });
  }

  // ─── Authenticated: Create & Manage own listings ──────────────────────────

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("listings")
  @ApiOperation({ summary: "Create a marketplace listing" })
  create(@Request() req, @Body() dto: CreateListingDto) {
    return this.marketplaceService.create(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Patch("listings/:id")
  @ApiOperation({ summary: "Update your listing" })
  @ApiParam({ name: "id", type: Number })
  update(
    @Request() req,
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateListingDto,
  ) {
    return this.marketplaceService.update(req.user.id, id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Delete("listings/:id")
  @ApiOperation({ summary: "Delete your listing" })
  @ApiParam({ name: "id", type: Number })
  delete(@Request() req, @Param("id", ParseIntPipe) id: number) {
    return this.marketplaceService.delete(req.user.id, id);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Patch("listings/:id/status")
  @ApiOperation({ summary: "Update listing status (ACTIVE, SOLD, EXPIRED)" })
  @ApiParam({ name: "id", type: Number })
  updateStatus(
    @Request() req,
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateListingStatusDto,
  ) {
    return this.marketplaceService.updateStatus(req.user.id, id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get("my-listings")
  @ApiOperation({ summary: "Get my listings" })
  @ApiQuery({ name: "page", required: false })
  @ApiQuery({ name: "limit", required: false })
  getMyListings(
    @Request() req,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.marketplaceService.getMyListings(
      req.user.id,
      this.parsePositiveInt(page, 1),
      this.parsePositiveInt(limit, 20),
    );
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("listings/:id/buy")
  @ApiOperation({ summary: "Initiate purchase chat for a listing" })
  @ApiParam({ name: "id", type: Number })
  buyListing(@Request() req, @Param("id", ParseIntPipe) id: number) {
    return this.marketplaceService.initiatePurchaseChat(req.user.id, id);
  }

  // ─── Images ───────────────────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("listings/:id/images")
  @ApiOperation({ summary: "Add images to a listing" })
  @ApiParam({ name: "id", type: Number })
  addImages(
    @Request() req,
    @Param("id", ParseIntPipe) id: number,
    @Body() body: { images: MarketplaceImageDto[] },
  ) {
    return this.marketplaceService.addImages(req.user.id, id, body.images);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Delete("images/:imageId")
  @ApiOperation({ summary: "Delete an image from your listing" })
  @ApiParam({ name: "imageId", type: Number })
  deleteImage(@Request() req, @Param("imageId", ParseIntPipe) imageId: number) {
    return this.marketplaceService.deleteImage(req.user.id, imageId);
  }

  // ─── Save / Bookmark ──────────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("listings/:id/save")
  @ApiOperation({ summary: "Save/bookmark a listing" })
  @ApiParam({ name: "id", type: Number })
  saveListing(@Request() req, @Param("id", ParseIntPipe) id: number) {
    return this.marketplaceService.saveListing(req.user.id, id);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Delete("listings/:id/save")
  @ApiOperation({ summary: "Unsave/unbookmark a listing" })
  @ApiParam({ name: "id", type: Number })
  unsaveListing(@Request() req, @Param("id", ParseIntPipe) id: number) {
    return this.marketplaceService.unsaveListing(req.user.id, id);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get("saved")
  @ApiOperation({ summary: "Get my saved listings" })
  @ApiQuery({ name: "page", required: false })
  @ApiQuery({ name: "limit", required: false })
  getSaved(
    @Request() req,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.marketplaceService.getSavedListings(
      req.user.id,
      this.parsePositiveInt(page, 1),
      this.parsePositiveInt(limit, 20),
    );
  }

  // ─── Admin ────────────────────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Get("admin/listings")
  @ApiOperation({ summary: "[Admin] List all marketplace listings" })
  adminGetAll(@Query() query: ListingQueryDto) {
    return this.marketplaceService.adminGetAllListings(query);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Patch("admin/listings/:id/remove")
  @ApiOperation({ summary: "[Admin] Remove an inappropriate listing" })
  @ApiParam({ name: "id", type: Number })
  adminRemove(@Param("id", ParseIntPipe) id: number) {
    return this.marketplaceService.adminRemoveListing(id);
  }
}
