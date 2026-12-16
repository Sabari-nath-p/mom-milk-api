import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma, ShippingRateType } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { GeolocationService } from "../../requests/services/geolocation.service";
import { CarrierRegistryService } from "../carriers/carrier-registry.service";
import {
  CreateShippingMethodDto,
  CreateShippingRateRuleDto,
  UpdateShippingMethodDto,
  UpdateShippingRateRuleDto,
} from "../dto/shipping.dto";
import { DestinationAddress } from "./delivery-eligibility.service";

export interface ShippingCalcItemInput {
  product: {
    id: number;
    vendorId: number;
    weightKg?: any;
    lengthCm?: any;
    widthCm?: any;
    heightCm?: any;
    shippingProfileId?: number | null;
    shippingProfile?: {
      defaultWeightKg?: any;
      defaultLengthCm?: any;
      defaultWidthCm?: any;
      defaultHeightCm?: any;
      dimensionalDivisor?: number;
      handlingFee?: any;
    } | null;
  };
  variant?: {
    id: number;
    weightKg?: any;
    lengthCm?: any;
    widthCm?: any;
    heightCm?: any;
  } | null;
  quantity: number;
  unitPriceDecimal: Prisma.Decimal;
  currency: string;
}

export interface ShippingOptionQuote {
  shippingMethodId: number;
  code: string;
  name: string;
  carrierCode: string;
  rateType: ShippingRateType;
  currency: string;
  baseShippingAmount: string;
  handlingFeeAmount: string;
  remoteAreaSurchargeAmount: string;
  shippingAmount: string;
  customsDutyAmount: string;
  totalChargeAmount: string;
  shippingAmountNumber: number;
  customsDutyAmountNumber: number;
  totalChargeNumber: number;
  freeShippingApplied: boolean;
  isInternational: boolean;
  isRemoteArea: boolean;
  actualWeightKg: number;
  volumetricWeightKg: number;
  billableWeightKg: number;
  distanceKm: number | null;
  estimatedMinDays: number;
  estimatedMaxDays: number;
}

@Injectable()
export class ShippingCalculationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly carrierRegistry: CarrierRegistryService,
    @Optional() private readonly geoService?: GeolocationService,
  ) {}

  private toNum(val: any): number {
    if (val === null || val === undefined) return 0;
    return Number(val);
  }

  private toDec(val: any): Prisma.Decimal {
    if (val === null || val === undefined) return new Prisma.Decimal(0);
    if (val instanceof Prisma.Decimal) return val;
    return new Prisma.Decimal(val.toString());
  }

  private normUpper(val?: string | null): string {
    return (val ?? "").trim().toUpperCase();
  }

  private async ensureCountryOptional(countryCode?: string) {
    if (!countryCode) return undefined;
    const code = this.normUpper(countryCode);
    const country = await this.prisma.country.findUnique({ where: { code } });
    if (!country || !country.isActive) {
      throw new BadRequestException(`Unsupported or inactive country '${code}'`);
    }
    return country.code;
  }

  // ─── Vendor Shipping Method & Rate Rule CRUD ───────────────────────────────

  async listShippingMethods(vendorId: number) {
    return this.prisma.shippingMethod.findMany({
      where: { vendorId },
      include: {
        warehouse: true,
        shippingProfile: true,
        rateRules: { orderBy: [{ priority: "desc" }, { id: "asc" }] },
      },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    });
  }

  async createShippingMethod(vendorId: number, dto: CreateShippingMethodDto) {
    const code = this.normUpper(dto.code);
    const dup = await this.prisma.shippingMethod.findUnique({
      where: { vendorId_code: { vendorId, code } },
    });
    if (dup) {
      throw new ConflictException(`Shipping method code '${code}' already exists`);
    }

    if (dto.warehouseId !== undefined) {
      const wh = await this.prisma.vendorWarehouse.findUnique({
        where: { id: dto.warehouseId },
      });
      if (!wh || wh.vendorId !== vendorId) {
        throw new ForbiddenException("Invalid warehouseId for vendor");
      }
    }

    if (dto.shippingProfileId !== undefined) {
      const sp = await this.prisma.shippingProfile.findUnique({
        where: { id: dto.shippingProfileId },
      });
      if (!sp || sp.vendorId !== vendorId) {
        throw new ForbiddenException("Invalid shippingProfileId for vendor");
      }
    }

    const originCountryCode = await this.ensureCountryOptional(dto.originCountryCode);
    const destinationCountryCode = await this.ensureCountryOptional(
      dto.destinationCountryCode,
    );

    const rulesCreate = await this.mapRateRulesCreate(dto.rateRules ?? []);

    return this.prisma.shippingMethod.create({
      data: {
        vendorId,
        warehouseId: dto.warehouseId,
        shippingProfileId: dto.shippingProfileId,
        name: dto.name.trim(),
        code,
        carrierCode: this.normUpper(dto.carrierCode || "MANUAL"),
        rateType: dto.rateType,
        originCountryCode,
        destinationCountryCode,
        estimatedMinDays: dto.estimatedMinDays ?? 2,
        estimatedMaxDays: dto.estimatedMaxDays ?? 7,
        isActive: dto.isActive ?? true,
        sortOrder: dto.sortOrder ?? 0,
        ...(rulesCreate.length > 0 && { rateRules: { create: rulesCreate } }),
      },
      include: {
        rateRules: { orderBy: [{ priority: "desc" }, { id: "asc" }] },
      },
    });
  }

  async updateShippingMethod(
    vendorId: number,
    methodId: number,
    dto: UpdateShippingMethodDto,
  ) {
    const existing = await this.prisma.shippingMethod.findUnique({
      where: { id: methodId },
    });
    if (!existing || existing.vendorId !== vendorId) {
      throw new NotFoundException(`Shipping method #${methodId} not found`);
    }

    const originCountryCode =
      dto.originCountryCode !== undefined
        ? await this.ensureCountryOptional(dto.originCountryCode)
        : existing.originCountryCode;
    const destinationCountryCode =
      dto.destinationCountryCode !== undefined
        ? await this.ensureCountryOptional(dto.destinationCountryCode)
        : existing.destinationCountryCode;

    return this.prisma.shippingMethod.update({
      where: { id: methodId },
      data: {
        ...(dto.warehouseId !== undefined && { warehouseId: dto.warehouseId }),
        ...(dto.shippingProfileId !== undefined && {
          shippingProfileId: dto.shippingProfileId,
        }),
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.code !== undefined && { code: this.normUpper(dto.code) }),
        ...(dto.carrierCode !== undefined && {
          carrierCode: this.normUpper(dto.carrierCode),
        }),
        ...(dto.rateType !== undefined && { rateType: dto.rateType }),
        originCountryCode,
        destinationCountryCode,
        ...(dto.estimatedMinDays !== undefined && {
          estimatedMinDays: dto.estimatedMinDays,
        }),
        ...(dto.estimatedMaxDays !== undefined && {
          estimatedMaxDays: dto.estimatedMaxDays,
        }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        ...(dto.sortOrder !== undefined && { sortOrder: dto.sortOrder }),
      },
      include: {
        rateRules: { orderBy: [{ priority: "desc" }, { id: "asc" }] },
      },
    });
  }

  async deleteShippingMethod(vendorId: number, methodId: number) {
    const existing = await this.prisma.shippingMethod.findUnique({
      where: { id: methodId },
    });
    if (!existing || existing.vendorId !== vendorId) {
      throw new NotFoundException(`Shipping method #${methodId} not found`);
    }
    await this.prisma.shippingMethod.delete({ where: { id: methodId } });
    return { message: `Shipping method #${methodId} deleted`, id: methodId };
  }

  async addRateRule(
    vendorId: number,
    methodId: number,
    dto: CreateShippingRateRuleDto,
  ) {
    const method = await this.prisma.shippingMethod.findUnique({
      where: { id: methodId },
    });
    if (!method || method.vendorId !== vendorId) {
      throw new NotFoundException(`Shipping method #${methodId} not found`);
    }

    const [ruleData] = await this.mapRateRulesCreate([dto]);
    return this.prisma.shippingRateRule.create({
      data: {
        shippingMethodId: methodId,
        ...ruleData,
      },
    });
  }

  async updateRateRule(
    vendorId: number,
    ruleId: number,
    dto: UpdateShippingRateRuleDto,
  ) {
    const rule = await this.prisma.shippingRateRule.findUnique({
      where: { id: ruleId },
      include: { shippingMethod: true },
    });
    if (!rule || rule.shippingMethod.vendorId !== vendorId) {
      throw new NotFoundException(`Rate rule #${ruleId} not found`);
    }

    const countryCode =
      dto.countryCode !== undefined
        ? await this.ensureCountryOptional(dto.countryCode)
        : undefined;

    return this.prisma.shippingRateRule.update({
      where: { id: ruleId },
      data: {
        ...(countryCode !== undefined && { countryCode }),
        ...(dto.regionCode !== undefined && {
          regionCode: dto.regionCode.trim().toUpperCase(),
        }),
        ...(dto.currency !== undefined && {
          currency: this.normUpper(dto.currency),
        }),
        ...(dto.baseRate !== undefined && {
          baseRate: new Prisma.Decimal(dto.baseRate.toFixed(2)),
        }),
        ...(dto.perKgRate !== undefined && {
          perKgRate: new Prisma.Decimal(dto.perKgRate.toFixed(2)),
        }),
        ...(dto.perItemRate !== undefined && {
          perItemRate: new Prisma.Decimal(dto.perItemRate.toFixed(2)),
        }),
        ...(dto.perKmRate !== undefined && {
          perKmRate: new Prisma.Decimal(dto.perKmRate.toFixed(2)),
        }),
        ...(dto.minOrderValue !== undefined && {
          minOrderValue: new Prisma.Decimal(dto.minOrderValue.toFixed(2)),
        }),
        ...(dto.maxOrderValue !== undefined && {
          maxOrderValue: new Prisma.Decimal(dto.maxOrderValue.toFixed(2)),
        }),
        ...(dto.freeShippingThreshold !== undefined && {
          freeShippingThreshold: new Prisma.Decimal(
            dto.freeShippingThreshold.toFixed(2),
          ),
        }),
        ...(dto.minWeightKg !== undefined && {
          minWeightKg: new Prisma.Decimal(dto.minWeightKg.toFixed(3)),
        }),
        ...(dto.maxWeightKg !== undefined && {
          maxWeightKg: new Prisma.Decimal(dto.maxWeightKg.toFixed(3)),
        }),
        ...(dto.remoteAreaSurcharge !== undefined && {
          remoteAreaSurcharge: new Prisma.Decimal(
            dto.remoteAreaSurcharge.toFixed(2),
          ),
        }),
        ...(dto.customsDutyPercent !== undefined && {
          customsDutyPercent: new Prisma.Decimal(
            dto.customsDutyPercent.toFixed(2),
          ),
        }),
        ...(dto.customsFlatFee !== undefined && {
          customsFlatFee: new Prisma.Decimal(dto.customsFlatFee.toFixed(2)),
        }),
        ...(dto.priority !== undefined && { priority: dto.priority }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      },
    });
  }

  async deleteRateRule(vendorId: number, ruleId: number) {
    const rule = await this.prisma.shippingRateRule.findUnique({
      where: { id: ruleId },
      include: { shippingMethod: true },
    });
    if (!rule || rule.shippingMethod.vendorId !== vendorId) {
      throw new NotFoundException(`Rate rule #${ruleId} not found`);
    }
    await this.prisma.shippingRateRule.delete({ where: { id: ruleId } });
    return { message: `Rate rule #${ruleId} deleted`, id: ruleId };
  }

  private async mapRateRulesCreate(rules: CreateShippingRateRuleDto[]) {
    const mapped = [];
    for (const r of rules) {
      const countryCode = await this.ensureCountryOptional(r.countryCode);
      mapped.push({
        countryCode,
        regionCode: r.regionCode?.trim().toUpperCase(),
        currency: this.normUpper(r.currency || "USD"),
        baseRate: new Prisma.Decimal(r.baseRate.toFixed(2)),
        perKgRate: new Prisma.Decimal((r.perKgRate ?? 0).toFixed(2)),
        perItemRate: new Prisma.Decimal((r.perItemRate ?? 0).toFixed(2)),
        perKmRate: new Prisma.Decimal((r.perKmRate ?? 0).toFixed(2)),
        ...(r.minOrderValue !== undefined && {
          minOrderValue: new Prisma.Decimal(r.minOrderValue.toFixed(2)),
        }),
        ...(r.maxOrderValue !== undefined && {
          maxOrderValue: new Prisma.Decimal(r.maxOrderValue.toFixed(2)),
        }),
        ...(r.freeShippingThreshold !== undefined && {
          freeShippingThreshold: new Prisma.Decimal(
            r.freeShippingThreshold.toFixed(2),
          ),
        }),
        ...(r.minWeightKg !== undefined && {
          minWeightKg: new Prisma.Decimal(r.minWeightKg.toFixed(3)),
        }),
        ...(r.maxWeightKg !== undefined && {
          maxWeightKg: new Prisma.Decimal(r.maxWeightKg.toFixed(3)),
        }),
        remoteAreaSurcharge: new Prisma.Decimal(
          (r.remoteAreaSurcharge ?? 0).toFixed(2),
        ),
        customsDutyPercent: new Prisma.Decimal(
          (r.customsDutyPercent ?? 0).toFixed(2),
        ),
        customsFlatFee: new Prisma.Decimal((r.customsFlatFee ?? 0).toFixed(2)),
        priority: r.priority ?? 0,
        isActive: r.isActive ?? true,
      });
    }
    return mapped;
  }

  // ─── Reusable Rate Calculation Engine ──────────────────────────────────────

  async calculateShippingOptions(input: {
    vendorId: number;
    warehouseId?: number | null;
    destination: DestinationAddress;
    items: ShippingCalcItemInput[];
    isRemoteArea?: boolean;
  }): Promise<ShippingOptionQuote[]> {
    const destCountry = this.normUpper(input.destination.countryCode);
    const destRegion = this.normUpper(input.destination.regionCode);
    const destCity = (input.destination.cityName ?? "").trim();
    const destPostal = (input.destination.postalCode ?? "").trim();

    if (!destCountry || input.items.length === 0) return [];

    // Aggregate shipment weight, volumetric weight, subtotal, quantity & handling fees
    let subtotalDecimal = new Prisma.Decimal(0);
    let handlingFeeDecimal = new Prisma.Decimal(0);
    let totalQuantity = 0;
    let actualWeightKg = 0;
    let volumetricWeightKg = 0;
    const profileIds = new Set<number>();

    for (const item of input.items) {
      const qty = item.quantity;
      totalQuantity += qty;
      subtotalDecimal = subtotalDecimal.plus(item.unitPriceDecimal.mul(qty));

      const p = item.product;
      const v = item.variant;
      const profile = p.shippingProfile;
      if (p.shippingProfileId) profileIds.add(p.shippingProfileId);

      const unitWeight =
        this.toNum(v?.weightKg) ||
        this.toNum(p.weightKg) ||
        this.toNum(profile?.defaultWeightKg);

      const l =
        this.toNum(v?.lengthCm) ||
        this.toNum(p.lengthCm) ||
        this.toNum(profile?.defaultLengthCm);
      const w =
        this.toNum(v?.widthCm) ||
        this.toNum(p.widthCm) ||
        this.toNum(profile?.defaultWidthCm);
      const h =
        this.toNum(v?.heightCm) ||
        this.toNum(p.heightCm) ||
        this.toNum(profile?.defaultHeightCm);
      const divisor = profile?.dimensionalDivisor || 5000;

      const unitVolWeight = l > 0 && w > 0 && h > 0 ? (l * w * h) / divisor : 0;

      actualWeightKg += unitWeight * qty;
      volumetricWeightKg += unitVolWeight * qty;

      if (profile?.handlingFee) {
        handlingFeeDecimal = handlingFeeDecimal.plus(
          this.toDec(profile.handlingFee).mul(qty),
        );
      }
    }

    const billableWeightKg = Number(
      Math.max(actualWeightKg, volumetricWeightKg).toFixed(3),
    );
    const targetCurrency = this.normUpper(input.items[0]?.currency || "USD");

    const warehouse = input.warehouseId
      ? await this.prisma.vendorWarehouse.findUnique({
          where: { id: input.warehouseId },
        })
      : await this.prisma.vendorWarehouse.findFirst({
          where: { vendorId: input.vendorId, isActive: true },
          orderBy: [{ isDefault: "desc" }, { id: "asc" }],
        });

    const isInternational = Boolean(
      warehouse?.countryCode &&
        this.normUpper(warehouse.countryCode) !== destCountry,
    );

    let distanceKm: number | null = null;
    if (warehouse?.latitude != null && warehouse?.longitude != null) {
      distanceKm = await this.resolveDistanceKm(
        warehouse.latitude,
        warehouse.longitude,
        destCountry,
        destCity,
        destPostal,
      );
    }

    const methods = await this.prisma.shippingMethod.findMany({
      where: {
        vendorId: input.vendorId,
        isActive: true,
        ...(warehouse && {
          OR: [{ warehouseId: null }, { warehouseId: warehouse.id }],
        }),
      },
      include: {
        rateRules: {
          where: { isActive: true },
          orderBy: [{ priority: "desc" }, { id: "asc" }],
        },
      },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    });

    const quotes: ShippingOptionQuote[] = [];

    for (const method of methods) {
      if (
        method.shippingProfileId !== null &&
        method.shippingProfileId !== undefined &&
        !profileIds.has(method.shippingProfileId)
      ) {
        continue;
      }
      if (
        method.destinationCountryCode &&
        this.normUpper(method.destinationCountryCode) !== destCountry
      ) {
        continue;
      }
      if (
        method.originCountryCode &&
        warehouse?.countryCode &&
        this.normUpper(method.originCountryCode) !==
          this.normUpper(warehouse.countryCode)
      ) {
        continue;
      }

      const matchedRule = this.pickBestRule(
        method.rateRules,
        destCountry,
        destRegion,
        subtotalDecimal,
        billableWeightKg,
        targetCurrency,
      );

      if (!matchedRule) continue;

      let baseShippingDecimal = new Prisma.Decimal(0);
      let estMinDays = method.estimatedMinDays;
      let estMaxDays = method.estimatedMaxDays;

      switch (method.rateType) {
        case ShippingRateType.FLAT:
          baseShippingDecimal = this.toDec(matchedRule.baseRate);
          break;

        case ShippingRateType.WEIGHT_BASED:
          baseShippingDecimal = this.toDec(matchedRule.baseRate).plus(
            this.toDec(matchedRule.perKgRate).mul(billableWeightKg),
          );
          break;

        case ShippingRateType.ORDER_VALUE_BASED:
          baseShippingDecimal = this.toDec(matchedRule.baseRate);
          break;

        case ShippingRateType.QUANTITY_BASED:
          baseShippingDecimal = this.toDec(matchedRule.baseRate).plus(
            this.toDec(matchedRule.perItemRate).mul(totalQuantity),
          );
          break;

        case ShippingRateType.DISTANCE_BASED:
          baseShippingDecimal = this.toDec(matchedRule.baseRate).plus(
            this.toDec(matchedRule.perKmRate).mul(distanceKm ?? 0),
          );
          break;

        case ShippingRateType.CARRIER_CALCULATED: {
          const adapter = this.carrierRegistry.getAdapter(method.carrierCode);
          const carrierQuote = await adapter.calculateRate({
            carrierCode: method.carrierCode || "MANUAL",
            originCountryCode: warehouse?.countryCode ?? method.originCountryCode,
            originPostalCode: warehouse?.postalCode,
            destinationCountryCode: destCountry,
            destinationRegionCode: destRegion || null,
            destinationPostalCode: destPostal || null,
            actualWeightKg,
            billableWeightKg,
            itemCount: totalQuantity,
            orderSubtotal: subtotalDecimal,
            currency: matchedRule.currency || targetCurrency,
          });
          baseShippingDecimal = carrierQuote.rateDecimal.plus(
            this.toDec(matchedRule.baseRate),
          );
          estMinDays = carrierQuote.estimatedMinDays;
          estMaxDays = carrierQuote.estimatedMaxDays;
          break;
        }
      }

      let freeShippingApplied = false;
      if (
        matchedRule.freeShippingThreshold !== null &&
        matchedRule.freeShippingThreshold !== undefined &&
        subtotalDecimal.gte(this.toDec(matchedRule.freeShippingThreshold))
      ) {
        baseShippingDecimal = new Prisma.Decimal(0);
        freeShippingApplied = true;
      }

      const remoteSurchargeDecimal = input.isRemoteArea
        ? this.toDec(matchedRule.remoteAreaSurcharge)
        : new Prisma.Decimal(0);

      const baseRounded = baseShippingDecimal.toDecimalPlaces(2);
      const handlingRounded = handlingFeeDecimal.toDecimalPlaces(2);
      const remoteRounded = remoteSurchargeDecimal.toDecimalPlaces(2);
      const shippingTotalDecimal = baseRounded
        .plus(handlingRounded)
        .plus(remoteRounded)
        .toDecimalPlaces(2);

      let customsDutyDecimal = new Prisma.Decimal(0);
      if (
        isInternational ||
        this.toDec(matchedRule.customsDutyPercent).gt(0) ||
        this.toDec(matchedRule.customsFlatFee).gt(0)
      ) {
        if (isInternational) {
          customsDutyDecimal = subtotalDecimal
            .mul(this.toDec(matchedRule.customsDutyPercent))
            .div(100)
            .plus(this.toDec(matchedRule.customsFlatFee))
            .toDecimalPlaces(2);
        }
      }

      const totalChargeDecimal = shippingTotalDecimal
        .plus(customsDutyDecimal)
        .toDecimalPlaces(2);

      quotes.push({
        shippingMethodId: method.id,
        code: method.code,
        name: method.name,
        carrierCode: method.carrierCode || "MANUAL",
        rateType: method.rateType,
        currency: matchedRule.currency || targetCurrency,
        baseShippingAmount: baseRounded.toFixed(2),
        handlingFeeAmount: handlingRounded.toFixed(2),
        remoteAreaSurchargeAmount: remoteRounded.toFixed(2),
        shippingAmount: shippingTotalDecimal.toFixed(2),
        customsDutyAmount: customsDutyDecimal.toFixed(2),
        totalChargeAmount: totalChargeDecimal.toFixed(2),
        shippingAmountNumber: Number(shippingTotalDecimal.toFixed(2)),
        customsDutyAmountNumber: Number(customsDutyDecimal.toFixed(2)),
        totalChargeNumber: Number(totalChargeDecimal.toFixed(2)),
        freeShippingApplied,
        isInternational,
        isRemoteArea: Boolean(input.isRemoteArea),
        actualWeightKg: Number(actualWeightKg.toFixed(3)),
        volumetricWeightKg: Number(volumetricWeightKg.toFixed(3)),
        billableWeightKg,
        distanceKm,
        estimatedMinDays: estMinDays,
        estimatedMaxDays: estMaxDays,
      });
    }

    return quotes.sort((a, b) => a.totalChargeNumber - b.totalChargeNumber);
  }

  private pickBestRule(
    rules: any[],
    destCountry: string,
    destRegion: string,
    subtotal: Prisma.Decimal,
    billableWeightKg: number,
    targetCurrency: string,
  ) {
    const eligible = rules.filter((rule) => {
      if (!rule.isActive) return false;
      if (rule.countryCode && this.normUpper(rule.countryCode) !== destCountry) {
        return false;
      }
      if (
        rule.regionCode &&
        (!destRegion || this.normUpper(rule.regionCode) !== destRegion)
      ) {
        return false;
      }
      if (
        rule.minOrderValue !== null &&
        rule.minOrderValue !== undefined &&
        subtotal.lt(this.toDec(rule.minOrderValue))
      ) {
        return false;
      }
      if (
        rule.maxOrderValue !== null &&
        rule.maxOrderValue !== undefined &&
        subtotal.gt(this.toDec(rule.maxOrderValue))
      ) {
        return false;
      }
      if (
        rule.minWeightKg !== null &&
        rule.minWeightKg !== undefined &&
        billableWeightKg < this.toNum(rule.minWeightKg)
      ) {
        return false;
      }
      if (
        rule.maxWeightKg !== null &&
        rule.maxWeightKg !== undefined &&
        billableWeightKg > this.toNum(rule.maxWeightKg)
      ) {
        return false;
      }
      return true;
    });

    if (eligible.length === 0) return null;

    return eligible.sort((a, b) => {
      const aSpec =
        (a.regionCode ? 4 : 0) +
        (a.countryCode ? 2 : 0) +
        (this.normUpper(a.currency) === targetCurrency ? 1 : 0);
      const bSpec =
        (b.regionCode ? 4 : 0) +
        (b.countryCode ? 2 : 0) +
        (this.normUpper(b.currency) === targetCurrency ? 1 : 0);
      if (bSpec !== aSpec) return bSpec - aSpec;
      return (b.priority ?? 0) - (a.priority ?? 0);
    })[0];
  }

  private async resolveDistanceKm(
    originLat: number,
    originLon: number,
    destCountry: string,
    destCity: string,
    destPostal: string,
  ): Promise<number | null> {
    if (!this.geoService) return null;

    let destLat: number | null = null;
    let destLon: number | null = null;

    if (destPostal) {
      const zip = await this.prisma.zipCode.findFirst({
        where: {
          OR: [
            { countryCode: destCountry, zipcode: destPostal },
            { country: destCountry, zipcode: destPostal },
          ],
        },
        select: { latitude: true, longitude: true },
      });
      if (zip) {
        destLat = zip.latitude;
        destLon = zip.longitude;
      }
    }

    if ((destLat === null || destLon === null) && destCity) {
      const city = await this.prisma.city.findFirst({
        where: { countryCode: destCountry, name: destCity },
        select: { latitude: true, longitude: true },
      });
      if (city?.latitude != null && city?.longitude != null) {
        destLat = city.latitude;
        destLon = city.longitude;
      }
    }

    if (destLat === null || destLon === null) return null;

    return Math.round(
      this.geoService.calculateDistance(originLat, originLon, destLat, destLon),
    );
  }
}
