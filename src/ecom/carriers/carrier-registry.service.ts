import { Injectable } from "@nestjs/common";
import { CarrierAdapter } from "./carrier-adapter.interface";
import {
  DhlCarrierAdapter,
  FedexCarrierAdapter,
  ManualCarrierAdapter,
  UpsCarrierAdapter,
  UspsCarrierAdapter,
} from "./default-carrier-adapters";

@Injectable()
export class CarrierRegistryService {
  private readonly adapters = new Map<string, CarrierAdapter>();

  constructor() {
    this.registerAdapter(new ManualCarrierAdapter());
    this.registerAdapter(new DhlCarrierAdapter());
    this.registerAdapter(new FedexCarrierAdapter());
    this.registerAdapter(new UpsCarrierAdapter());
    this.registerAdapter(new UspsCarrierAdapter());
  }

  registerAdapter(adapter: CarrierAdapter) {
    this.adapters.set(adapter.carrierCode.toUpperCase(), adapter);
  }

  getAdapter(carrierCode?: string | null): CarrierAdapter {
    const code = (carrierCode || "MANUAL").trim().toUpperCase();
    return this.adapters.get(code) ?? this.adapters.get("MANUAL")!;
  }

  listSupportedCarriers() {
    return Array.from(this.adapters.values()).map((a) => ({
      carrierCode: a.carrierCode,
      displayName: a.displayName,
    }));
  }
}
