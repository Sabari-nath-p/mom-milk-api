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
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiParam,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { EcomCartService } from "../services/ecom-cart.service";
import {
  AddToCartDto,
  SetCartCountryDto,
  UpdateCartItemDto,
} from "../dto/cart.dto";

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

  @Patch("country")
  @ApiOperation({ summary: "Select delivery country/address on cart and validate availability" })
  setCountry(@Request() req, @Body() dto: SetCartCountryDto) {
    return this.cartService.setCountryDestination(req.user.id, dto);
  }

  @Patch("destination")
  @ApiOperation({ summary: "Save delivery country/address on cart and validate availability" })
  setDestination(@Request() req, @Body() dto: SetCartCountryDto) {
    return this.cartService.setCountryDestination(req.user.id, dto);
  }

  @Post("validate")
  @ApiOperation({ summary: "Validate cart items against country availability, price, and inventory" })
  validateCart(@Request() req, @Body() dto?: SetCartCountryDto) {
    return this.cartService.validateCart(
      req.user.id,
      dto?.countryCode ? dto.countryCode : undefined,
    );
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
