import {
  Controller,
  Post,
  Get,
  Patch,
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
import { EcomOrdersService } from "../services/ecom-orders.service";
import { ShipmentsService } from "../services/shipments.service";
import {
  PlaceOrderDto,
  UpdateOrderStatusDto,
  UpdateOrderTrackingDto,
  OrderQueryDto,
  VendorOrderQueryDto,
  VendorOrderSummaryDto,
  OrderTrackingDetailDto,
  CreateShipmentDto,
  UpdateShipmentStatusDto,
  RequestShipmentReturnDto,
  UpdateVendorOrderStatusDto,
} from "../dto/order.dto";

@ApiTags("E-Commerce / Orders")
@Controller("ecom/orders")
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class EcomOrdersController {
  constructor(
    private readonly ordersService: EcomOrdersService,
    private readonly shipmentsService: ShipmentsService,
  ) {}

  // ─── Buyer ────────────────────────────────────────────────────────────────

  @Post()
  @ApiOperation({ summary: "Place an order from cart (checkout)" })
  placeOrder(@Request() req, @Body() dto: PlaceOrderDto) {
    return this.ordersService.placeOrder(req.user.id, dto);
  }

  @Get("my")
  @ApiOperation({ summary: "Get my order history" })
  getMyOrders(@Request() req, @Query() query: OrderQueryDto) {
    return this.ordersService.getMyOrders(req.user.id, query);
  }

  @Get("my/:orderId")
  @ApiOperation({ summary: "Get order detail for customer" })
  @ApiParam({ name: "orderId", type: Number })
  getOrderDetail(
    @Request() req,
    @Param("orderId", ParseIntPipe) orderId: number,
  ) {
    return this.ordersService.getOrderDetail(req.user.id, orderId);
  }

  @Get("my/:orderId/tracking")
  @ApiOperation({ summary: "Track customer order with milestone timeline" })
  @ApiParam({ name: "orderId", type: Number })
  @ApiResponse({
    status: 200,
    description: "Tracking information and milestone timeline",
    type: OrderTrackingDetailDto,
  })
  getBuyerOrderTracking(
    @Request() req,
    @Param("orderId", ParseIntPipe) orderId: number,
  ) {
    return this.ordersService.getBuyerOrderTracking(req.user.id, orderId);
  }

  @Patch("my/:orderId/cancel")
  @ApiOperation({ summary: "Cancel an order (PENDING or CONFIRMED only)" })
  @ApiParam({ name: "orderId", type: Number })
  cancelOrder(@Request() req, @Param("orderId", ParseIntPipe) orderId: number) {
    return this.ordersService.cancelOrder(req.user.id, orderId);
  }

  @Get("my/:orderId/shipments")
  @ApiOperation({ summary: "List all shipments and tracking events across vendors for my order" })
  @ApiParam({ name: "orderId", type: Number })
  listOrderShipments(
    @Request() req,
    @Param("orderId", ParseIntPipe) orderId: number,
  ) {
    return this.shipmentsService.listOrderShipments(req.user.id, orderId);
  }

  @Get("shipments/:shipmentId/tracking")
  @ApiOperation({ summary: "Get tracking timeline and carrier link for a specific shipment" })
  @ApiParam({ name: "shipmentId", type: Number })
  getShipmentTracking(
    @Request() req,
    @Param("shipmentId", ParseIntPipe) shipmentId: number,
  ) {
    return this.shipmentsService.getShipmentTracking(req.user.id, shipmentId);
  }

  @Post("shipments/:shipmentId/return-request")
  @ApiOperation({ summary: "Request a return for a delivered shipment" })
  @ApiParam({ name: "shipmentId", type: Number })
  requestShipmentReturn(
    @Request() req,
    @Param("shipmentId", ParseIntPipe) shipmentId: number,
    @Body() dto: RequestShipmentReturnDto,
  ) {
    return this.shipmentsService.requestReturn(req.user.id, shipmentId, dto);
  }

  // ─── Vendor: Incoming Orders, Sub-Orders, Shipments & Tracking ────────────

  @UseGuards(VendorGuard)
  @Get("vendor/sub-orders")
  @ApiOperation({ summary: "[Vendor] List vendor-specific order fulfilment records" })
  listVendorSubOrders(@Request() req, @Query() query: VendorOrderQueryDto) {
    return this.shipmentsService.listVendorSubOrders(req.user.id, {
      status: query.status,
      page: query.page,
      limit: query.limit,
    });
  }

  @UseGuards(VendorGuard)
  @Get("vendor/sub-orders/:vendorOrderId")
  @ApiOperation({ summary: "[Vendor] Get vendor sub-order detail with shipments" })
  getVendorSubOrderDetail(
    @Request() req,
    @Param("vendorOrderId", ParseIntPipe) vendorOrderId: number,
  ) {
    return this.shipmentsService.getVendorSubOrderDetail(
      req.user.id,
      vendorOrderId,
    );
  }

  @UseGuards(VendorGuard)
  @Patch("vendor/sub-orders/:vendorOrderId/status")
  @ApiOperation({ summary: "[Vendor] Update vendor sub-order status (aggregates to parent order)" })
  updateVendorSubOrderStatus(
    @Request() req,
    @Param("vendorOrderId", ParseIntPipe) vendorOrderId: number,
    @Body() dto: UpdateVendorOrderStatusDto,
  ) {
    return this.shipmentsService.updateVendorOrderStatus(
      req.user.id,
      vendorOrderId,
      dto,
    );
  }

  @UseGuards(VendorGuard)
  @Post("vendor/shipments")
  @ApiOperation({ summary: "[Vendor] Create a shipment for full or partial items of a vendor sub-order" })
  createShipment(@Request() req, @Body() dto: CreateShipmentDto) {
    return this.shipmentsService.createShipment(req.user.id, dto);
  }

  @UseGuards(VendorGuard)
  @Patch("vendor/shipments/:shipmentId/status")
  @ApiOperation({ summary: "[Vendor] Update shipment status and append tracking history event" })
  updateShipmentStatus(
    @Request() req,
    @Param("shipmentId", ParseIntPipe) shipmentId: number,
    @Body() dto: UpdateShipmentStatusDto,
  ) {
    return this.shipmentsService.updateShipmentStatus(
      req.user.id,
      shipmentId,
      dto,
    );
  }

  @UseGuards(VendorGuard)
  @Get("vendor/summary")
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

  @UseGuards(VendorGuard)
  @Get("vendor")
  @ApiOperation({
    summary: "[Vendor] See order requests for products sold by this vendor",
    description:
      "Lists incoming order requests with customer contact info, vendor items, vendor subtotal, search, date filtering, and tracking status.",
  })
  getVendorOrders(@Request() req, @Query() query: VendorOrderQueryDto) {
    return this.ordersService.getVendorOrders(req.user.id, query);
  }

  @UseGuards(VendorGuard)
  @Get("vendor/:orderId")
  @ApiOperation({
    summary: "[Vendor] View full order details page for an order request",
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

  @UseGuards(VendorGuard)
  @Patch("vendor/:orderId/tracking")
  @ApiOperation({
    summary: "[Vendor] Manually update order tracking and dispatch details",
    description:
      "Allows the vendor to manually assign courier name, tracking number, tracking URL, estimated delivery date, dispatch notes, and advance status (e.g. to SHIPPED or DELIVERED). Automatically notifies the customer via email and push notification.",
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

  @UseGuards(VendorGuard)
  @Patch("vendor/:orderId/status")
  @ApiOperation({ summary: "[Vendor] Update order status" })
  @ApiParam({ name: "orderId", type: Number })
  updateOrderStatus(
    @Request() req,
    @Param("orderId", ParseIntPipe) orderId: number,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.ordersService.updateOrderStatus(
      req.user.id,
      orderId,
      dto,
      false,
    );
  }

  // ─── Admin ────────────────────────────────────────────────────────────────

  @UseGuards(AdminGuard)
  @Get("admin")
  @ApiOperation({ summary: "[Admin] List all orders" })
  adminGetAllOrders(@Query() query: OrderQueryDto) {
    return this.ordersService.adminGetAllOrders(query);
  }

  @UseGuards(AdminGuard)
  @Patch("admin/:orderId/tracking")
  @ApiOperation({ summary: "[Admin] Update tracking for any order" })
  @ApiParam({ name: "orderId", type: Number })
  adminUpdateTracking(
    @Request() req,
    @Param("orderId", ParseIntPipe) orderId: number,
    @Body() dto: UpdateOrderTrackingDto,
  ) {
    return this.ordersService.updateOrderTracking(
      req.user.id,
      orderId,
      dto,
      true,
    );
  }

  @UseGuards(AdminGuard)
  @Patch("admin/:orderId/status")
  @ApiOperation({ summary: "[Admin] Update any order status" })
  @ApiParam({ name: "orderId", type: Number })
  adminUpdateStatus(
    @Request() req,
    @Param("orderId", ParseIntPipe) orderId: number,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.ordersService.updateOrderStatus(
      req.user.id,
      orderId,
      dto,
      true,
    );
  }

  @UseGuards(AdminGuard)
  @Post("admin/shipments")
  @ApiOperation({ summary: "[Admin] Create shipment for any vendor sub-order" })
  adminCreateShipment(@Request() req, @Body() dto: CreateShipmentDto) {
    return this.shipmentsService.createShipment(req.user.id, dto, true);
  }

  @UseGuards(AdminGuard)
  @Patch("admin/shipments/:shipmentId/status")
  @ApiOperation({ summary: "[Admin] Update status/tracking event for any shipment" })
  adminUpdateShipmentStatus(
    @Request() req,
    @Param("shipmentId", ParseIntPipe) shipmentId: number,
    @Body() dto: UpdateShipmentStatusDto,
  ) {
    return this.shipmentsService.updateShipmentStatus(
      req.user.id,
      shipmentId,
      dto,
      true,
    );
  }
}
