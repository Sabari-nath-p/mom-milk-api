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
  ApiResponse,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { AdminGuard } from "../../auth/guards/admin.guard";
import { VendorGuard } from "../../auth/guards/vendor.guard";
import { VendorService } from "../services/vendor.service";
import { VendorMarketService } from "../services/vendor-market.service";
import { ProductMarketService } from "../services/product-market.service";
import { ShippingCalculationService } from "../services/shipping-calculation.service";
import { CarrierRegistryService } from "../carriers/carrier-registry.service";
import { AuthService } from "../../auth/auth.service";
import { EcomOrdersService } from "../services/ecom-orders.service";
import { EcomProductsService } from "../services/ecom-products.service";
import {
  CreateVendorDto,
  UpdateVendorDto,
  AdminUpdateVendorDto,
  AdminUpdateVendorApprovalDto,
  ConfigureVendorMarketsDto,
  UpsertVendorMarketDto,
  UpdateVendorMarketDto,
  CreateVendorWarehouseDto,
  UpdateVendorWarehouseDto,
  CreateDeliveryZoneDto,
  UpdateDeliveryZoneDto,
  CreateDeliveryExclusionDto,
  UpdateDeliveryExclusionDto,
  RegisterVendorDto,
  VendorSendOtpDto,
  VendorLoginDto,
  VendorPasswordLoginDto,
  UpdateVendorPasswordDto,
  VendorAuthResponseDto,
  VendorRegisterResponseDto,
} from "../dto/vendor.dto";
import {
  VendorOrderQueryDto,
  VendorNotificationQueryDto,
  UpdateOrderTrackingDto,
  VendorOrderSummaryDto,
} from "../dto/order.dto";
import {
  CreateShippingProfileDto,
  UpdateShippingProfileDto,
  VendorProductQueryDto,
} from "../dto/product.dto";
import {
  CreateShippingMethodDto,
  CreateShippingRateRuleDto,
  UpdateShippingMethodDto,
  UpdateShippingRateRuleDto,
} from "../dto/shipping.dto";
import { OtpResponseDto, UpdateFcmTokenDto } from "../../auth/dto/auth.dto";

@ApiTags("E-Commerce / Vendor")
@Controller("ecom/vendor")
export class VendorController {
  constructor(
    private readonly vendorService: VendorService,
    private readonly vendorMarketService: VendorMarketService,
    private readonly productMarketService: ProductMarketService,
    private readonly shippingCalculationService: ShippingCalculationService,
    private readonly carrierRegistry: CarrierRegistryService,
    private readonly authService: AuthService,
    private readonly ordersService: EcomOrdersService,
    private readonly productsService: EcomProductsService,
  ) {}

  // ─── Vendor Registration & Authentication ───────────────────────────────────

  @Post("register")
  @ApiOperation({
    summary: "Register as a vendor / seller (Direct Registration)",
    description:
      "Direct public registration for new vendors with owner details, password, and store information. Generates and sends OTP to email for verification. Use vendor verify-otp (login) endpoint to verify OTP and obtain access token.",
  })
  @ApiResponse({
    status: 201,
    description: "Vendor registered successfully and OTP sent to email",
    type: VendorRegisterResponseDto,
  })
  @ApiResponse({ status: 409, description: "Vendor already exists with this email" })
  register(@Body() dto: RegisterVendorDto): Promise<VendorRegisterResponseDto> {
    return this.vendorService.directRegister(dto);
  }

  @Post("auth/register")
  @ApiOperation({
    summary: "Register as a vendor / seller (Auth namespace alias)",
    description:
      "Alias endpoint for vendor direct registration under /ecom/vendor/auth/register. Generates and sends OTP to email for verification.",
  })
  @ApiResponse({
    status: 201,
    description: "Vendor registered successfully and OTP sent to email",
    type: VendorRegisterResponseDto,
  })
  registerAuthAlias(@Body() dto: RegisterVendorDto): Promise<VendorRegisterResponseDto> {
    return this.vendorService.directRegister(dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("register-profile")
  @ApiOperation({
    summary: "Register vendor profile for an existing authenticated user",
    description:
      "Allows an already logged-in user (Buyer/Donor) to upgrade their account to become a vendor.",
  })
  registerProfile(@Request() req, @Body() dto: CreateVendorDto) {
    return this.vendorService.register(req.user.id, dto);
  }

  @Post("auth/send-otp")
  @ApiOperation({
    summary: "Send OTP to vendor email for login",
    description:
      "Validates that the email belongs to a registered active vendor, then sends an OTP.",
  })
  @ApiResponse({
    status: 200,
    description: "OTP sent successfully to vendor email",
    type: OtpResponseDto,
  })
  sendOtp(@Body() dto: VendorSendOtpDto): Promise<OtpResponseDto> {
    return this.authService.sendVendorOtp(dto);
  }

  @Post("auth/login-password")
  @ApiOperation({
    summary: "Login as a vendor using email and password",
    description:
      "Authenticates vendor credentials using password and returns JWT token with vendor profile.",
  })
  @ApiResponse({
    status: 200,
    description: "Vendor authenticated successfully",
    type: VendorAuthResponseDto,
  })
  @ApiResponse({ status: 401, description: "Invalid email or password" })
  loginPassword(@Body() dto: VendorPasswordLoginDto): Promise<VendorAuthResponseDto> {
    return this.authService.vendorPasswordLogin(dto);
  }

  @Post("auth/login")
  @ApiOperation({
    summary: "Login as a vendor using email with password or OTP",
    description:
      "Verifies credentials (password or 6-digit OTP), checks vendor status, and returns JWT token with vendor profile.",
  })
  @ApiResponse({
    status: 200,
    description: "Vendor authenticated successfully",
    type: VendorAuthResponseDto,
  })
  login(@Body() dto: VendorLoginDto): Promise<VendorAuthResponseDto> {
    return this.authService.vendorLogin(dto);
  }

  // ─── Vendor Profile Management ─────────────────────────────────────────────

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get("me")
  @ApiOperation({ summary: "Get my vendor profile" })
  getMyProfile(@Request() req) {
    return this.vendorService.getMyProfile(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Patch("me")
  @ApiOperation({ summary: "Update my vendor profile" })
  update(@Request() req, @Body() dto: UpdateVendorDto) {
    return this.vendorService.update(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("password")
  @ApiOperation({
    summary: "Change or set vendor account password",
    description:
      "Allows an authenticated vendor to change their password for password login.",
  })
  updatePassword(@Request() req, @Body() dto: UpdateVendorPasswordDto) {
    return this.vendorService.updatePassword(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("fcm-token")
  @ApiOperation({
    summary: "Register or update FCM token for vendor push notifications",
    description:
      "Updates the authenticated vendor user's Firebase Cloud Messaging (FCM) token so the vendor receives push notifications when new orders arrive.",
  })
  updateFcmToken(@Request() req, @Body() dto: UpdateFcmTokenDto) {
    return this.authService.updateFcmToken(req.user.id, dto);
  }

  // ─── Vendor Order Requests & Details (Vendor Portal) ───────────────────────

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Get("orders/summary")
  @ApiOperation({
    summary: "[Vendor] Get dashboard summary of incoming orders and revenue",
  })
  @ApiResponse({
    status: 200,
    description: "Orders count by status and total revenue",
    type: VendorOrderSummaryDto,
  })
  getVendorOrderSummary(@Request() req) {
    return this.ordersService.getVendorOrderSummary(req.user.id);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Get("orders")
  @ApiOperation({
    summary: "[Vendor] See incoming order requests for vendor products",
    description:
      "Lists order requests containing products from this vendor with buyer info, vendor items, vendor subtotal, search, and tracking.",
  })
  getVendorOrders(@Request() req, @Query() query: VendorOrderQueryDto) {
    return this.ordersService.getVendorOrders(req.user.id, query);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Get("orders/:orderId")
  @ApiOperation({
    summary: "[Vendor] View order details page for an order request",
    description:
      "Returns comprehensive order information including customer info, delivery address, ordered items with images and subtotal, full tracking details, history log, and milestone timeline.",
  })
  @ApiParam({ name: "orderId", type: Number })
  getVendorOrderDetail(
    @Request() req,
    @Param("orderId", ParseIntPipe) orderId: number,
  ) {
    return this.ordersService.getVendorOrderDetail(req.user.id, orderId);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("orders/:orderId/tracking")
  @ApiOperation({
    summary: "[Vendor] Manually update order tracking and dispatch details",
    description:
      "Allows the vendor to assign courier name, tracking number, tracking URL, estimated delivery date, dispatch notes, and advance status (e.g. to SHIPPED or DELIVERED). Automatically notifies the customer via email and push notification.",
  })
  @ApiParam({ name: "orderId", type: Number })
  updateOrderTracking(
    @Request() req,
    @Param("orderId", ParseIntPipe) orderId: number,
    @Body() dto: UpdateOrderTrackingDto,
  ) {
    return this.ordersService.updateOrderTracking(
      req.user.id,
      orderId,
      dto,
      false,
    );
  }

  // ─── Vendor Notifications ─────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Get("notifications")
  @ApiOperation({
    summary: "[Vendor] Get vendor notification list",
    description:
      "Returns paginated order/vendor notifications for the authenticated vendor, including unread count and linked order metadata.",
  })
  getVendorNotifications(
    @Request() req,
    @Query() query: VendorNotificationQueryDto,
  ) {
    return this.ordersService.getVendorNotifications(req.user.id, query);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("notifications/mark-all-read")
  @ApiOperation({ summary: "[Vendor] Mark all vendor notifications as read" })
  markAllVendorNotificationsAsRead(@Request() req) {
    return this.ordersService.markAllVendorNotificationsAsRead(req.user.id);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("notifications/:notificationId/read")
  @ApiOperation({ summary: "[Vendor] Mark a vendor notification as read" })
  @ApiParam({ name: "notificationId", type: Number })
  markVendorNotificationAsRead(
    @Request() req,
    @Param("notificationId", ParseIntPipe) notificationId: number,
  ) {
    return this.ordersService.markVendorNotificationAsRead(
      req.user.id,
      notificationId,
    );
  }

  // ─── Vendor Products ───────────────────────────────────────────────────────
  // Must be declared before the ":vendorId" route, otherwise "my-products"
  // is matched as a vendorId and rejected by ParseIntPipe.

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get("my-products")
  @ApiOperation({ summary: "[Vendor] Get my products" })
  getMyProducts(@Request() req, @Query() query: VendorProductQueryDto) {
    return this.productsService.getMyProducts(req.user.id, query);
  }

  // ─── International Markets, Warehouses, Delivery Zones & Exclusions ────────

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Get("markets")
  @ApiOperation({ summary: "[Vendor] List operating country markets" })
  listMarkets(@Request() req) {
    return this.vendorMarketService.listMarkets(req.vendor.id);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Put("markets")
  @ApiOperation({ summary: "[Vendor] Configure operating markets and primary business country" })
  configureMarkets(@Request() req, @Body() dto: ConfigureVendorMarketsDto) {
    return this.vendorMarketService.configureMarkets(req.vendor.id, dto);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Post("markets")
  @ApiOperation({ summary: "[Vendor] Add or upsert a single operating market" })
  upsertMarket(@Request() req, @Body() dto: UpsertVendorMarketDto) {
    return this.vendorMarketService.upsertMarket(req.vendor.id, dto);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("markets/:countryCode")
  @ApiOperation({ summary: "[Vendor] Update an operating market" })
  updateMarket(
    @Request() req,
    @Param("countryCode") countryCode: string,
    @Body() dto: UpdateVendorMarketDto,
  ) {
    return this.vendorMarketService.updateMarket(req.vendor.id, countryCode, dto);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Delete("markets/:countryCode")
  @ApiOperation({ summary: "[Vendor] Remove an operating market" })
  deleteMarket(@Request() req, @Param("countryCode") countryCode: string) {
    return this.vendorMarketService.deleteMarket(req.vendor.id, countryCode);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Get("warehouses")
  @ApiOperation({ summary: "[Vendor] List vendor warehouses" })
  listWarehouses(@Request() req) {
    return this.vendorMarketService.listWarehouses(req.vendor.id);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Post("warehouses")
  @ApiOperation({ summary: "[Vendor] Create a fulfillment warehouse" })
  createWarehouse(@Request() req, @Body() dto: CreateVendorWarehouseDto) {
    return this.vendorMarketService.createWarehouse(req.vendor.id, dto);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("warehouses/:warehouseId")
  @ApiOperation({ summary: "[Vendor] Update a fulfillment warehouse" })
  updateWarehouse(
    @Request() req,
    @Param("warehouseId", ParseIntPipe) warehouseId: number,
    @Body() dto: UpdateVendorWarehouseDto,
  ) {
    return this.vendorMarketService.updateWarehouse(req.vendor.id, warehouseId, dto);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Delete("warehouses/:warehouseId")
  @ApiOperation({ summary: "[Vendor] Delete a fulfillment warehouse" })
  deleteWarehouse(
    @Request() req,
    @Param("warehouseId", ParseIntPipe) warehouseId: number,
  ) {
    return this.vendorMarketService.deleteWarehouse(req.vendor.id, warehouseId);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Get("delivery-zones")
  @ApiOperation({ summary: "[Vendor] List delivery coverage zones" })
  listDeliveryZones(@Request() req, @Query("countryCode") countryCode?: string) {
    return this.vendorMarketService.listDeliveryZones(req.vendor.id, countryCode);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Post("delivery-zones")
  @ApiOperation({ summary: "[Vendor] Create a delivery coverage zone" })
  createDeliveryZone(@Request() req, @Body() dto: CreateDeliveryZoneDto) {
    return this.vendorMarketService.createDeliveryZone(req.vendor.id, dto);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("delivery-zones/:zoneId")
  @ApiOperation({ summary: "[Vendor] Update a delivery coverage zone" })
  updateDeliveryZone(
    @Request() req,
    @Param("zoneId", ParseIntPipe) zoneId: number,
    @Body() dto: UpdateDeliveryZoneDto,
  ) {
    return this.vendorMarketService.updateDeliveryZone(req.vendor.id, zoneId, dto);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Delete("delivery-zones/:zoneId")
  @ApiOperation({ summary: "[Vendor] Delete a delivery coverage zone" })
  deleteDeliveryZone(
    @Request() req,
    @Param("zoneId", ParseIntPipe) zoneId: number,
  ) {
    return this.vendorMarketService.deleteDeliveryZone(req.vendor.id, zoneId);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Get("delivery-exclusions")
  @ApiOperation({ summary: "[Vendor] List delivery exclusions" })
  listDeliveryExclusions(
    @Request() req,
    @Query("countryCode") countryCode?: string,
  ) {
    return this.vendorMarketService.listDeliveryExclusions(
      req.vendor.id,
      countryCode,
    );
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Post("delivery-exclusions")
  @ApiOperation({ summary: "[Vendor] Create a delivery exclusion rule" })
  createDeliveryExclusion(
    @Request() req,
    @Body() dto: CreateDeliveryExclusionDto,
  ) {
    return this.vendorMarketService.createDeliveryExclusion(req.vendor.id, dto);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("delivery-exclusions/:exclusionId")
  @ApiOperation({ summary: "[Vendor] Update a delivery exclusion rule" })
  updateDeliveryExclusion(
    @Request() req,
    @Param("exclusionId", ParseIntPipe) exclusionId: number,
    @Body() dto: UpdateDeliveryExclusionDto,
  ) {
    return this.vendorMarketService.updateDeliveryExclusion(
      req.vendor.id,
      exclusionId,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Delete("delivery-exclusions/:exclusionId")
  @ApiOperation({ summary: "[Vendor] Delete a delivery exclusion rule" })
  deleteDeliveryExclusion(
    @Request() req,
    @Param("exclusionId", ParseIntPipe) exclusionId: number,
  ) {
    return this.vendorMarketService.deleteDeliveryExclusion(
      req.vendor.id,
      exclusionId,
    );
  }

  // ─── Vendor Shipping Profiles ──────────────────────────────────────────────

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Get("shipping-profiles")
  @ApiOperation({ summary: "[Vendor] List reusable shipping profiles" })
  listShippingProfiles(@Request() req) {
    return this.productMarketService.listShippingProfiles(req.vendor.id);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Post("shipping-profiles")
  @ApiOperation({ summary: "[Vendor] Create a reusable shipping profile" })
  createShippingProfile(
    @Request() req,
    @Body() dto: CreateShippingProfileDto,
  ) {
    return this.productMarketService.createShippingProfile(req.vendor.id, dto);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("shipping-profiles/:profileId")
  @ApiOperation({ summary: "[Vendor] Update a reusable shipping profile" })
  updateShippingProfile(
    @Request() req,
    @Param("profileId", ParseIntPipe) profileId: number,
    @Body() dto: UpdateShippingProfileDto,
  ) {
    return this.productMarketService.updateShippingProfile(
      req.vendor.id,
      profileId,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Delete("shipping-profiles/:profileId")
  @ApiOperation({ summary: "[Vendor] Delete a reusable shipping profile" })
  deleteShippingProfile(
    @Request() req,
    @Param("profileId", ParseIntPipe) profileId: number,
  ) {
    return this.productMarketService.deleteShippingProfile(
      req.vendor.id,
      profileId,
    );
  }

  // ─── Vendor Shipping Methods & Rate Rules ─────────────────────────────────

  @Get("shipping-carriers")
  @ApiOperation({ summary: "List supported international carrier adapters" })
  listShippingCarriers() {
    return this.carrierRegistry.listSupportedCarriers();
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Get("shipping-methods")
  @ApiOperation({ summary: "[Vendor] List shipping methods and rate rules" })
  listShippingMethods(@Request() req) {
    return this.shippingCalculationService.listShippingMethods(req.vendor.id);
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Post("shipping-methods")
  @ApiOperation({ summary: "[Vendor] Create a shipping method with optional rate rules" })
  createShippingMethod(
    @Request() req,
    @Body() dto: CreateShippingMethodDto,
  ) {
    return this.shippingCalculationService.createShippingMethod(
      req.vendor.id,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("shipping-methods/:methodId")
  @ApiOperation({ summary: "[Vendor] Update a shipping method" })
  updateShippingMethod(
    @Request() req,
    @Param("methodId", ParseIntPipe) methodId: number,
    @Body() dto: UpdateShippingMethodDto,
  ) {
    return this.shippingCalculationService.updateShippingMethod(
      req.vendor.id,
      methodId,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Delete("shipping-methods/:methodId")
  @ApiOperation({ summary: "[Vendor] Delete a shipping method" })
  deleteShippingMethod(
    @Request() req,
    @Param("methodId", ParseIntPipe) methodId: number,
  ) {
    return this.shippingCalculationService.deleteShippingMethod(
      req.vendor.id,
      methodId,
    );
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Post("shipping-methods/:methodId/rate-rules")
  @ApiOperation({ summary: "[Vendor] Add a country/region shipping rate rule to a method" })
  addRateRule(
    @Request() req,
    @Param("methodId", ParseIntPipe) methodId: number,
    @Body() dto: CreateShippingRateRuleDto,
  ) {
    return this.shippingCalculationService.addRateRule(
      req.vendor.id,
      methodId,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Patch("shipping-rate-rules/:ruleId")
  @ApiOperation({ summary: "[Vendor] Update a shipping rate rule" })
  updateRateRule(
    @Request() req,
    @Param("ruleId", ParseIntPipe) ruleId: number,
    @Body() dto: UpdateShippingRateRuleDto,
  ) {
    return this.shippingCalculationService.updateRateRule(
      req.vendor.id,
      ruleId,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, VendorGuard)
  @ApiBearerAuth()
  @Delete("shipping-rate-rules/:ruleId")
  @ApiOperation({ summary: "[Vendor] Delete a shipping rate rule" })
  deleteRateRule(
    @Request() req,
    @Param("ruleId", ParseIntPipe) ruleId: number,
  ) {
    return this.shippingCalculationService.deleteRateRule(
      req.vendor.id,
      ruleId,
    );
  }

  // ─── Public Vendor Profile ──────────────────────────────────────────────────

  @Get(":vendorId")
  @ApiOperation({ summary: "Get public vendor profile" })
  @ApiParam({ name: "vendorId", type: Number })
  getPublicProfile(@Param("vendorId", ParseIntPipe) vendorId: number) {
    return this.vendorService.getPublicProfile(vendorId);
  }

  // ─── Admin Endpoints ────────────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Get()
  @ApiOperation({ summary: "[Admin] List all vendors" })
  listAll(@Query("page") page?: number, @Query("limit") limit?: number) {
    return this.vendorService.listAll(page, limit);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Patch(":vendorId/admin")
  @ApiOperation({ summary: "[Admin] Verify or activate/deactivate a vendor" })
  @ApiParam({ name: "vendorId", type: Number })
  adminUpdate(
    @Param("vendorId", ParseIntPipe) vendorId: number,
    @Body() dto: AdminUpdateVendorDto,
  ) {
    return this.vendorService.adminUpdate(vendorId, dto);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Patch(":vendorId/approval")
  @ApiOperation({ summary: "[Admin] Update vendor approval status" })
  @ApiParam({ name: "vendorId", type: Number })
  adminUpdateApproval(
    @Param("vendorId", ParseIntPipe) vendorId: number,
    @Body() dto: AdminUpdateVendorApprovalDto,
  ) {
    return this.vendorService.updateApproval(vendorId, dto);
  }
}
