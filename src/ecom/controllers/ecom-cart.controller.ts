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
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { EcomCartService } from "../services/ecom-cart.service";
import { AddToCartDto, UpdateCartItemDto } from "../dto/cart.dto";
import {
  CalculateShippingQuoteDto,
  SetCartDestinationDto,
} from "../dto/shipping.dto";

@ApiTags("E-Commerce / Cart")
@Controller("ecom/cart")
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class EcomCartController {
  constructor(private readonly cartService: EcomCartService) {}

  @Get()
  @ApiOperation({ summary: "Get my shopping cart" })
  getCart(@Request() req) {
    return this.cartService.getCart(req.user.id);
  }

  @Patch("destination")
  @ApiOperation({ summary: "Save delivery destination country/region/city/postal on cart and validate" })
  setDestination(@Request() req, @Body() dto: SetCartDestinationDto) {
    return this.cartService.setDestination(req.user.id, dto);
  }

  @Post("validate")
  @ApiOperation({ summary: "Validate cart items delivery eligibility against destination" })
  validateCart(@Request() req, @Body() dto?: SetCartDestinationDto) {
    return this.cartService.validateCart(
      req.user.id,
      dto?.countryCode ? dto : undefined,
    );
  }

  @Post("shipping-options")
  @ApiOperation({ summary: "Calculate multi-vendor shipping options and separate customs/duties" })
  calculateShippingOptions(
    @Request() req,
    @Body() dto?: CalculateShippingQuoteDto,
  ) {
    return this.cartService.calculateShippingOptions(req.user.id, dto);
  }

  @Post("items")
  @ApiOperation({ summary: "Add item to cart" })
  addItem(@Request() req, @Body() dto: AddToCartDto) {
    return this.cartService.addItem(req.user.id, dto);
  }

  @Patch("items/:itemId")
  @ApiOperation({ summary: "Update cart item quantity (set 0 to remove)" })
  @ApiParam({ name: "itemId", type: Number })
  updateItem(
    @Request() req,
    @Param("itemId", ParseIntPipe) itemId: number,
    @Body() dto: UpdateCartItemDto,
  ) {
    return this.cartService.updateItem(req.user.id, itemId, dto);
  }

  @Delete("items/:itemId")
  @ApiOperation({ summary: "Remove item from cart" })
  @ApiParam({ name: "itemId", type: Number })
  removeItem(@Request() req, @Param("itemId", ParseIntPipe) itemId: number) {
    return this.cartService.removeItem(req.user.id, itemId);
  }

  @Delete()
  @ApiOperation({ summary: "Clear all items from cart" })
  clearCart(@Request() req) {
    return this.cartService.clearCart(req.user.id);
  }
}
