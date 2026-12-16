import { Prisma, ShipmentStatus } from "@prisma/client";

export interface CarrierQuoteRequest {
  carrierCode: string;
  originCountryCode?: string | null;
  originPostalCode?: string | null;
  destinationCountryCode: string;
  destinationRegionCode?: string | null;
  destinationPostalCode?: string | null;
  actualWeightKg: number;
  billableWeightKg: number;
  itemCount: number;
  orderSubtotal: Prisma.Decimal;
  currency: string;
}

export interface CarrierQuoteResult {
  carrierCode: string;
  serviceName: string;
  rateDecimal: Prisma.Decimal;
  currency: string;
  estimatedMinDays: number;
  estimatedMaxDays: number;
  quoteReference?: string;
}

export interface CarrierTrackingEventSnapshot {
  status: ShipmentStatus;
  location?: string;
  description?: string;
  occurredAt: Date;
}

export interface CarrierTrackingSnapshot {
  carrierCode: string;
  trackingNumber: string;
  trackingUrl: string | null;
  status: ShipmentStatus;
  events: CarrierTrackingEventSnapshot[];
}

export interface CarrierAdapter {
  readonly carrierCode: string;
  readonly displayName: string;
  calculateRate(request: CarrierQuoteRequest): Promise<CarrierQuoteResult>;
  buildTrackingUrl(trackingNumber: string): string | null;
  fetchTracking?(trackingNumber: string): Promise<CarrierTrackingSnapshot | null>;
}
