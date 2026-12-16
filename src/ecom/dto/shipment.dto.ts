import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { EcomOrderStatus, ShipmentStatus } from "@prisma/client";
import { Type } from "class-transformer";
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export class ShipmentItemInputDto {
  @ApiProperty({ example: 101 })
  @Type(() => Number)
  @IsInt()
  orderItemId: number;

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity: number;
}

export class CreateShipmentDto {
  @ApiProperty({ example: 12, description: "VendorOrder ID to fulfil" })
  @Type(() => Number)
  @IsInt()
  vendorOrderId: number;

  @ApiPropertyOptional({ description: "Fulfilment warehouse ID (defaults to VendorOrder warehouse)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  warehouseId?: number;

  @ApiPropertyOptional({ description: "Shipping method ID (defaults to VendorOrder shippingMethod)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  shippingMethodId?: number;

  @ApiPropertyOptional({ example: "DHL", default: "MANUAL" })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  carrierCode?: string;

  @ApiPropertyOptional({ example: "DHL Express" })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  carrierName?: string;

  @ApiPropertyOptional({ example: "DHL-987654321" })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  trackingNumber?: string;

  @ApiPropertyOptional({ example: "https://www.dhl.com/..." })
  @IsOptional()
  @IsString()
  trackingUrl?: string;

  @ApiPropertyOptional({ example: "2026-12-22T00:00:00.000Z" })
  @IsOptional()
  @IsDateString()
  estimatedDelivery?: string;

  @ApiPropertyOptional({ example: "Dispatched from CA fulfillment hub" })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({
    enum: ShipmentStatus,
    default: ShipmentStatus.LABEL_CREATED,
  })
  @IsOptional()
  @IsEnum(ShipmentStatus)
  initialStatus?: ShipmentStatus;

  @ApiProperty({ type: [ShipmentItemInputDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ShipmentItemInputDto)
  items: ShipmentItemInputDto[];
}

export class UpdateShipmentStatusDto {
  @ApiProperty({ enum: ShipmentStatus })
  @IsEnum(ShipmentStatus)
  status: ShipmentStatus;

  @ApiPropertyOptional({ example: "Los Angeles Gateway" })
  @IsOptional()
  @IsString()
  @MaxLength(191)
  location?: string;

  @ApiPropertyOptional({ example: "Departed sorting facility" })
  @IsOptional()
  @IsString()
  @MaxLength(191)
  description?: string;

  @ApiPropertyOptional({ example: "DHL-987654321" })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  trackingNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  trackingUrl?: string;

  @ApiPropertyOptional({ example: "Recipient not available at delivery address" })
  @IsOptional()
  @IsString()
  @MaxLength(191)
  failureReason?: string;

  @ApiPropertyOptional({ example: "Customer requested return - damaged box" })
  @IsOptional()
  @IsString()
  @MaxLength(191)
  returnReason?: string;

  @ApiPropertyOptional({ example: "2026-12-23T00:00:00.000Z" })
  @IsOptional()
  @IsDateString()
  estimatedDelivery?: string;
}

export class RequestShipmentReturnDto {
  @ApiProperty({ example: "Wrong size delivered" })
  @IsString()
  @MaxLength(191)
  returnReason: string;
}

export class UpdateVendorOrderStatusDto {
  @ApiProperty({ enum: EcomOrderStatus })
  @IsEnum(EcomOrderStatus)
  status: EcomOrderStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
