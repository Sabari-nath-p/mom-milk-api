import { Prisma } from "@prisma/client";
import {
  CarrierAdapter,
  CarrierQuoteRequest,
  CarrierQuoteResult,
} from "./carrier-adapter.interface";

abstract class BaseInternationalCarrierAdapter implements CarrierAdapter {
  abstract readonly carrierCode: string;
  abstract readonly displayName: string;
  protected abstract readonly baseDomesticRate: number;
  protected abstract readonly baseInternationalRate: number;
  protected abstract readonly perKgRate: number;
  protected abstract readonly minDaysDomestic: number;
  protected abstract readonly maxDaysDomestic: number;
  protected abstract readonly minDaysIntl: number;
  protected abstract readonly maxDaysIntl: number;

  async calculateRate(request: CarrierQuoteRequest): Promise<CarrierQuoteResult> {
    const isIntl =
      Boolean(request.originCountryCode) &&
      request.originCountryCode!.toUpperCase() !==
        request.destinationCountryCode.toUpperCase();

    const base = isIntl ? this.baseInternationalRate : this.baseDomesticRate;
    const weightKg = Math.max(request.billableWeightKg, 0.5);
    const amount = new Prisma.Decimal(base)
      .plus(new Prisma.Decimal(weightKg).mul(this.perKgRate))
      .toDecimalPlaces(2);

    return {
      carrierCode: this.carrierCode,
      serviceName: `${this.displayName} ${isIntl ? "International Priority" : "Express"}`,
      rateDecimal: amount,
      currency: request.currency || "USD",
      estimatedMinDays: isIntl ? this.minDaysIntl : this.minDaysDomestic,
      estimatedMaxDays: isIntl ? this.maxDaysIntl : this.maxDaysDomestic,
    };
  }

  abstract buildTrackingUrl(trackingNumber: string): string | null;
}

export class ManualCarrierAdapter implements CarrierAdapter {
  readonly carrierCode = "MANUAL";
  readonly displayName = "Vendor Direct / Manual Courier";

  async calculateRate(request: CarrierQuoteRequest): Promise<CarrierQuoteResult> {
    return {
      carrierCode: this.carrierCode,
      serviceName: this.displayName,
      rateDecimal: new Prisma.Decimal(0),
      currency: request.currency || "USD",
      estimatedMinDays: 2,
      estimatedMaxDays: 7,
    };
  }

  buildTrackingUrl(): string | null {
    return null;
  }
}

export class DhlCarrierAdapter extends BaseInternationalCarrierAdapter {
  readonly carrierCode = "DHL";
  readonly displayName = "DHL Express";
  protected readonly baseDomesticRate = 12;
  protected readonly baseInternationalRate = 28;
  protected readonly perKgRate = 6.5;
  protected readonly minDaysDomestic = 1;
  protected readonly maxDaysDomestic = 3;
  protected readonly minDaysIntl = 3;
  protected readonly maxDaysIntl = 6;

  buildTrackingUrl(trackingNumber: string): string | null {
    return `https://www.dhl.com/global-en/home/tracking.html?tracking-id=${encodeURIComponent(trackingNumber)}`;
  }
}

export class FedexCarrierAdapter extends BaseInternationalCarrierAdapter {
  readonly carrierCode = "FEDEX";
  readonly displayName = "FedEx";
  protected readonly baseDomesticRate = 11;
  protected readonly baseInternationalRate = 26;
  protected readonly perKgRate = 6;
  protected readonly minDaysDomestic = 1;
  protected readonly maxDaysDomestic = 4;
  protected readonly minDaysIntl = 3;
  protected readonly maxDaysIntl = 7;

  buildTrackingUrl(trackingNumber: string): string | null {
    return `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(trackingNumber)}`;
  }
}

export class UpsCarrierAdapter extends BaseInternationalCarrierAdapter {
  readonly carrierCode = "UPS";
  readonly displayName = "UPS";
  protected readonly baseDomesticRate = 10;
  protected readonly baseInternationalRate = 25;
  protected readonly perKgRate = 5.75;
  protected readonly minDaysDomestic = 2;
  protected readonly maxDaysDomestic = 5;
  protected readonly minDaysIntl = 4;
  protected readonly maxDaysIntl = 8;

  buildTrackingUrl(trackingNumber: string): string | null {
    return `https://www.ups.com/track?tracknum=${encodeURIComponent(trackingNumber)}`;
  }
}

export class UspsCarrierAdapter extends BaseInternationalCarrierAdapter {
  readonly carrierCode = "USPS";
  readonly displayName = "USPS";
  protected readonly baseDomesticRate = 6.5;
  protected readonly baseInternationalRate = 22;
  protected readonly perKgRate = 4.25;
  protected readonly minDaysDomestic = 2;
  protected readonly maxDaysDomestic = 6;
  protected readonly minDaysIntl = 6;
  protected readonly maxDaysIntl = 14;

  buildTrackingUrl(trackingNumber: string): string | null {
    return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(trackingNumber)}`;
  }
}
