import {
  Injectable,
  NotFoundException,
  BadRequestException,
  UnauthorizedException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { CreateZipCodeDto, UpdateZipCodeDto } from "../dto/request.dto";
import * as fs from "fs";
import * as path from "path";
import csv = require("csv-parser");
import * as XLSX from "xlsx";
import { Client, AddressType } from "@googlemaps/google-maps-services-js";
import { ConfigService } from "@nestjs/config";
import {
  CurrencyDescriptor,
  currencyFromCountry,
  getCurrencyDecimals,
  normalizeCountryCode,
} from "../../common/location.util";

export interface ZipCodeData {
  country: string;
  zipcode: string;
  placeName: string;
  latitude: number;
  longitude: number;
}

export interface ResolvedZipLocation {
  zipcode: string;
  country: string | null;
  countryCode: string | null;
  placeName: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface OsmReverseGeocodeResult {
  country: string | null;
  countryCode: string | null;
  state: string | null;
  postcode: string | null;
  displayName: string | null;
  latitude: number;
  longitude: number;
}

export interface ResolvedBrowseLocation {
  source:
    | "coordinates"
    | "addressId"
    | "query"
    | "selectedAddress"
    | "userProfile"
    | "none";
  addressId: number | null;
  zipcode: string | null;
  postalCode?: string | null;
  country: string | null;
  countryCode: string | null;
  state: string | null;
  latitude: number | null;
  longitude: number | null;
  placeName: string | null;
  currency: CurrencyDescriptor;
}

@Injectable()
export class GeolocationService {
  private googleMapsClient: Client;
  private osmReverseCache = new Map<
    string,
    { value: OsmReverseGeocodeResult | null; expiresAt: number }
  >();
  private readonly OSM_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  private readonly OSM_CACHE_MAX_ENTRIES = 500;

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
  ) {
    this.googleMapsClient = new Client({});
  }

  /**
   * Calculate distance between two coordinates using Haversine formula
   * @param lat1 Latitude of first point
   * @param lon1 Longitude of first point
   * @param lat2 Latitude of second point
   * @param lon2 Longitude of second point
   * @returns Distance in kilometers
   */
  calculateDistance(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371; // Earth's radius in kilometers
    const dLat = this.toRadians(lat2 - lat1);
    const dLon = this.toRadians(lon2 - lon1);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRadians(lat1)) *
        Math.cos(this.toRadians(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const distance = R * c;

    return Math.round(distance * 100) / 100; // Round to 2 decimal places
  }

  private toRadians(degrees: number): number {
    return degrees * (Math.PI / 180);
  }

  /**
   * Get coordinates for a zipcode
   * Fallback to Google Geocoding API if not found in DB
   */
  async getZipCodeCoordinates(
    zipcode: string,
    options?: {
      allowExternalLookup?: boolean;
    },
  ): Promise<{
    latitude: number;
    longitude: number;
    placeName: string;
    country: string;
  } | null> {
    const allowExternalLookup = options?.allowExternalLookup ?? true;

    // 1. Try to find in database
    const zipCodeData = await this.prisma.zipCode.findUnique({
      where: { zipcode },
      select: {
        latitude: true,
        longitude: true,
        placeName: true,
        country: true,
      },
    });

    if (zipCodeData) {
      return zipCodeData;
    }

    if (!allowExternalLookup) {
      return null;
    }

    // 2. If not found, try Google Geocoding API
    console.log(
      `Zipcode ${zipcode} not found in DB, trying Google Geocoding API...`,
    );
    return this.fetchFromGoogleGeocoding(zipcode);
  }

  /**
   * Fetch zipcode details from Google Geocoding API and save to database
   */
  private async fetchFromGoogleGeocoding(zipcode: string): Promise<{
    latitude: number;
    longitude: number;
    placeName: string;
    country: string;
  } | null> {
    const apiKey = this.configService.get<string>("GOOGLE_GEOCODING_API_KEY");

    if (
      !apiKey ||
      apiKey === "your-google-api-key-here" ||
      apiKey === "YOUR_API_KEY_HERE"
    ) {
      console.warn("Google Geocoding API key is missing or not configured");
      return null;
    }

    try {
      const response = await this.googleMapsClient.geocode({
        params: {
          address: zipcode,
          key: apiKey,
        },
      });

      if (response.data.results.length > 0) {
        const result = response.data.results[0];
        const location = result.geometry.location;

        // Extract country and place name
        let country = "Unknown";
        let placeName = formattedAddressToPlaceName(result.formatted_address);

        for (const component of result.address_components) {
          if (component.types.includes(AddressType.country)) {
            country = component.long_name;
          }
        }

        const zipCodeData = {
          zipcode: zipcode,
          latitude: location.lat,
          longitude: location.lng,
          country: country,
          placeName: placeName,
        };

        // Save to database for future use
        try {
          await this.createZipCode(zipCodeData);
          console.log(
            `Successfully fetched and saved zipcode ${zipcode} from Google API`,
          );
        } catch (dbError) {
          const dbMessage =
            dbError instanceof Error ? dbError.message : String(dbError);
          console.warn(
            `Failed to save fetched zipcode ${zipcode} to DB:`,
            dbMessage,
          );
          // Continue even if save fails, return the data
        }

        return {
          latitude: zipCodeData.latitude,
          longitude: zipCodeData.longitude,
          placeName: zipCodeData.placeName,
          country: zipCodeData.country,
        };
      }

      console.warn(`No results found for zipcode ${zipcode} from Google API`);
      return null;
    } catch (error) {
      const errMessage = error instanceof Error ? error.message : String(error);
      console.error("Error fetching from Google Geocoding API:", errMessage);
      return null;
    }
  }

  /**
   * Reverse geocode latitude & longitude using OpenStreetMap Nominatim API
   * to obtain country, countryCode, state, and postcode.
   */
  async reverseGeocodeCoordinates(
    latitude: number,
    longitude: number,
  ): Promise<OsmReverseGeocodeResult | null> {
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      throw new BadRequestException(
        "latitude must be between -90 and 90 and longitude between -180 and 180",
      );
    }

    const cacheKey = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
    const now = Date.now();
    const cached = this.osmReverseCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const baseUrl =
      this.configService?.get<string>("OSM_NOMINATIM_REVERSE_URL") ||
      "https://nominatim.openstreetmap.org/reverse";
    const userAgent =
      this.configService?.get<string>("OSM_USER_AGENT") ||
      "MomsMilkAPI/1.0 (contact@momsmilk.app)";
    const url = `${baseUrl}?format=jsonv2&lat=${encodeURIComponent(
      String(latitude),
    )}&lon=${encodeURIComponent(String(longitude))}&addressdetails=1`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "User-Agent": userAgent,
          Accept: "application/json",
          "Accept-Language": "en",
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        console.warn(
          `OpenStreetMap Nominatim returned HTTP ${response.status} for (${latitude}, ${longitude})`,
        );
        return null;
      }

      const data: any = await response.json();
      if (!data || data.error || !data.address) {
        this.setOsmCache(cacheKey, null, now);
        return null;
      }

      const addr = data.address;
      const rawCountry =
        typeof addr.country === "string" ? addr.country.trim() || null : null;
      const rawCountryCode =
        typeof addr.country_code === "string"
          ? addr.country_code.trim().toUpperCase() || null
          : null;
      const countryCode =
        normalizeCountryCode(rawCountry) ??
        normalizeCountryCode(rawCountryCode);

      const rawState =
        addr.state ??
        addr.province ??
        addr.region ??
        addr.state_district ??
        addr.county ??
        addr.city ??
        null;
      const state =
        typeof rawState === "string" ? rawState.trim() || null : null;
      const postcode =
        typeof addr.postcode === "string" ? addr.postcode.trim() || null : null;
      const displayName =
        typeof data.display_name === "string"
          ? data.display_name.trim() || null
          : null;

      const result: OsmReverseGeocodeResult = {
        country: rawCountry ?? rawCountryCode,
        countryCode,
        state,
        postcode,
        displayName,
        latitude,
        longitude,
      };
      this.setOsmCache(cacheKey, result, now);
      return result;
    } catch (error) {
      const errMessage = error instanceof Error ? error.message : String(error);
      console.warn(
        `OpenStreetMap reverse geocoding failed for (${latitude}, ${longitude}):`,
        errMessage,
      );
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  private setOsmCache(
    key: string,
    value: OsmReverseGeocodeResult | null,
    now: number,
  ) {
    if (this.osmReverseCache.size >= this.OSM_CACHE_MAX_ENTRIES) {
      const oldestKey = this.osmReverseCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.osmReverseCache.delete(oldestKey);
      }
    }
    this.osmReverseCache.set(key, {
      value,
      expiresAt: now + this.OSM_CACHE_TTL_MS,
    });
  }

  /**
   * Resolve normalized country, coordinates, and place name from a postal/zipcode.
   */
  async resolveZipLocation(
    zipcode: string,
    options?: {
      allowExternalLookup?: boolean;
      fallbackCountry?: string | null;
    },
  ): Promise<ResolvedZipLocation> {
    const trimmed = zipcode.trim();
    const coords = trimmed
      ? await this.getZipCodeCoordinates(trimmed, {
          allowExternalLookup: options?.allowExternalLookup ?? true,
        })
      : null;

    const rawCountry = coords?.country ?? options?.fallbackCountry?.trim() ?? null;
    const countryCode = normalizeCountryCode(rawCountry);

    return {
      zipcode: trimmed,
      country: rawCountry,
      countryCode,
      placeName: coords?.placeName ?? null,
      latitude: coords?.latitude ?? null,
      longitude: coords?.longitude ?? null,
    };
  }

  /**
   * Resolve active browse location from explicit latitude/longitude (OSM Nominatim),
   * addressId/zipcode/pincode, or the authenticated user's selected UserAddress (fallback: User.zipcode).
   */
  async resolveBrowseLocation(params: {
    userId?: number | null;
    addressId?: number;
    zipcode?: string;
    pincode?: string;
    country?: string;
    latitude?: number;
    longitude?: number;
  }): Promise<ResolvedBrowseLocation> {
    const hasLat = params.latitude !== undefined && params.latitude !== null;
    const hasLon = params.longitude !== undefined && params.longitude !== null;
    if (hasLat !== hasLon) {
      throw new BadRequestException(
        "Both latitude and longitude are required when filtering by coordinates",
      );
    }

    const explicitZipcode =
      params.zipcode?.trim() || params.pincode?.trim() || undefined;
    const explicitCountry = params.country?.trim() || undefined;

    if (hasLat && hasLon) {
      const lat = params.latitude!;
      const lon = params.longitude!;
      const osm = await this.reverseGeocodeCoordinates(lat, lon);
      const resolvedCountry = explicitCountry ?? osm?.country ?? null;
      const resolvedCountryCode =
        normalizeCountryCode(explicitCountry) ?? osm?.countryCode ?? null;
      const resolvedState = osm?.state ?? null;
      const placeName =
        resolvedState && resolvedCountry
          ? `${resolvedState}, ${resolvedCountry}`
          : (osm?.displayName ?? resolvedCountry);

      return {
        source: "coordinates",
        addressId: null,
        zipcode: explicitZipcode ?? null,
        postalCode: osm?.postcode ?? explicitZipcode ?? null,
        country: resolvedCountry,
        countryCode: resolvedCountryCode,
        state: resolvedState,
        latitude: lat,
        longitude: lon,
        placeName,
        currency: currencyFromCountry(resolvedCountryCode ?? resolvedCountry),
      };
    }

    let selectedAddress: {
      id: number;
      zipcode: string;
      country: string | null;
      state: string | null;
    } | null = null;
    let effectiveZipcode: string | undefined = explicitZipcode;
    let source: ResolvedBrowseLocation["source"] = explicitZipcode
      ? "query"
      : "none";

    if (params.addressId !== undefined) {
      if (!params.userId) {
        throw new UnauthorizedException(
          "Authentication is required when specifying addressId",
        );
      }
      const address = this.prisma.userAddress?.findFirst
        ? await this.prisma.userAddress.findFirst({
            where: { id: params.addressId, userId: params.userId },
            select: { id: true, zipcode: true, country: true, state: true },
          })
        : null;
      if (!address) {
        throw new NotFoundException("Selected address not found");
      }
      selectedAddress = address;
      effectiveZipcode = explicitZipcode ?? address.zipcode;
      source = "addressId";
    } else if (!explicitZipcode && params.userId) {
      const address = this.prisma.userAddress?.findFirst
        ? await this.prisma.userAddress.findFirst({
            where: { userId: params.userId },
            orderBy: [
              { isDefault: "desc" },
              { updatedAt: "desc" },
              { createdAt: "desc" },
            ],
            select: { id: true, zipcode: true, country: true, state: true },
          })
        : null;
      if (address) {
        selectedAddress = address;
        effectiveZipcode = address.zipcode;
        source = "selectedAddress";
      } else {
        const user = this.prisma.user?.findUnique
          ? await this.prisma.user.findUnique({
              where: { id: params.userId },
              select: { zipcode: true },
            })
          : null;
        if (user?.zipcode?.trim()) {
          effectiveZipcode = user.zipcode.trim();
          source = "userProfile";
        }
      }
    }

    if (!effectiveZipcode && !explicitCountry) {
      return {
        source: "none",
        addressId: null,
        zipcode: null,
        postalCode: null,
        country: null,
        countryCode: null,
        state: null,
        latitude: null,
        longitude: null,
        placeName: null,
        currency: currencyFromCountry(null),
      };
    }

    if (effectiveZipcode) {
      const zipInfo = await this.resolveZipLocation(effectiveZipcode, {
        fallbackCountry: selectedAddress?.country,
      });
      const resolvedCountry = explicitCountry ?? zipInfo.country;
      const resolvedCountryCode =
        normalizeCountryCode(explicitCountry) ?? zipInfo.countryCode;

      return {
        source,
        addressId: selectedAddress?.id ?? null,
        zipcode: zipInfo.zipcode,
        postalCode: zipInfo.zipcode,
        country: resolvedCountry,
        countryCode: resolvedCountryCode,
        state: selectedAddress?.state ?? null,
        latitude: zipInfo.latitude,
        longitude: zipInfo.longitude,
        placeName: zipInfo.placeName,
        currency: currencyFromCountry(resolvedCountryCode ?? resolvedCountry),
      };
    }

    const countryCode = normalizeCountryCode(explicitCountry);
    return {
      source: "query",
      addressId: null,
      zipcode: null,
      postalCode: null,
      country: explicitCountry ?? null,
      countryCode,
      state: null,
      latitude: null,
      longitude: null,
      placeName: null,
      currency: currencyFromCountry(countryCode ?? explicitCountry),
    };
  }

  /**
   * Resolve currency symbol, code, and decimal precision matching the user's country
   * (via explicit country, zipcode/pincode, OSM lat/lon, addressId, or selected user address).
   */
  async resolveCurrencyDetails(params: {
    userId?: number | null;
    addressId?: number;
    zipcode?: string;
    pincode?: string;
    country?: string;
    latitude?: number;
    longitude?: number;
  }): Promise<{
    found: boolean;
    source: ResolvedBrowseLocation["source"];
    addressId: number | null;
    zipcode: string | null;
    country: string | null;
    countryCode: string | null;
    state: string | null;
    currency: CurrencyDescriptor;
    currencyCode: string;
    currencySymbol: string;
    decimals: number;
  }> {
    const location = await this.resolveBrowseLocation(params);
    const currency = currencyFromCountry(
      location.countryCode ?? location.country,
    );
    const found = Boolean(location.countryCode || location.country);

    return {
      found,
      source: location.source,
      addressId: location.addressId,
      zipcode: location.zipcode,
      country: location.country,
      countryCode: location.countryCode,
      state: location.state,
      currency,
      currencyCode: currency.code,
      currencySymbol: currency.symbol,
      decimals: getCurrencyDecimals(currency.code),
    };
  }

  /**
   * Given a distinct list of active listing/product zipcodes, return those matching targetCountryCode
   * using an indexed IN lookup rather than scanning the entire zip_codes table.
   */
  async filterZipcodesByCountry(
    candidateZipcodes: string[],
    targetCountryCode: string,
    exactZipcode?: string | null,
  ): Promise<string[]> {
    const normalizedTarget = normalizeCountryCode(targetCountryCode);
    const uniqueCandidates = Array.from(
      new Set(
        candidateZipcodes.map((z) => z?.trim()).filter(Boolean) as string[],
      ),
    );
    if (!normalizedTarget || uniqueCandidates.length === 0) {
      return [];
    }

    const zipRows = this.prisma.zipCode?.findMany
      ? await this.prisma.zipCode.findMany({
          where: { zipcode: { in: uniqueCandidates } },
          select: { zipcode: true, country: true },
        })
      : [];

    const countryByZip = new Map<string, string | null>();
    for (const row of zipRows) {
      countryByZip.set(row.zipcode, normalizeCountryCode(row.country));
    }

    const trimmedExact = exactZipcode?.trim() || null;
    return uniqueCandidates.filter((zip) => {
      if (trimmedExact && zip === trimmedExact) return true;
      return countryByZip.get(zip) === normalizedTarget;
    });
  }

  /**
   * Find nearby zipcodes within a certain radius
   */
  async findNearbyZipCodes(
    centerZipcode: string,
    radiusKm: number,
  ): Promise<ZipCodeData[]> {
    const centerCoords = await this.getZipCodeCoordinates(centerZipcode);
    if (!centerCoords) {
      return [];
    }

    // Get all zipcodes (in production, you might want to add bounds to limit the query)
    const allZipCodes = await this.prisma.zipCode.findMany();

    const nearbyZipCodes: ZipCodeData[] = [];

    for (const zipCode of allZipCodes) {
      const distance = this.calculateDistance(
        centerCoords.latitude,
        centerCoords.longitude,
        zipCode.latitude,
        zipCode.longitude,
      );

      if (distance <= radiusKm) {
        nearbyZipCodes.push({
          country: zipCode.country,
          zipcode: zipCode.zipcode,
          placeName: zipCode.placeName,
          latitude: zipCode.latitude,
          longitude: zipCode.longitude,
        });
      }
    }

    // Sort by distance
    nearbyZipCodes.sort((a, b) => {
      const distanceA = this.calculateDistance(
        centerCoords.latitude,
        centerCoords.longitude,
        a.latitude,
        a.longitude,
      );
      const distanceB = this.calculateDistance(
        centerCoords.latitude,
        centerCoords.longitude,
        b.latitude,
        b.longitude,
      );
      return distanceA - distanceB;
    });

    return nearbyZipCodes;
  }

  /**
   * Import zipcode data from Excel (.xlsx) or CSV file
   * Clears existing data before importing new data
   */
  async importZipCodesFromFile(
    filePath: string,
    clearExisting: boolean = true,
  ): Promise<{
    imported: number;
    skipped: number;
    errors: number;
    deleted?: number;
  }> {
    console.log("👉 importZipCodesFromFile called with:", filePath);
    console.log(
      "👉 File extension detected:",
      path.extname(filePath).toLowerCase(),
    );

    let imported = 0;
    let skipped = 0;
    let errors = 0;
    let deleted = 0;

    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    // Clear existing data if requested
    if (clearExisting) {
      const clearResult = await this.clearAllZipCodes();
      deleted = clearResult.deleted;
      console.log(`Cleared ${deleted} existing zipcode records`);
    }

    const fileExtension = path.extname(filePath).toLowerCase();
    const zipCodes: CreateZipCodeDto[] = [];

    if (fileExtension === ".xlsx" || fileExtension === ".xls") {
      console.log("Processing Excel file:", filePath);

      try {
        const workbook = XLSX.readFile(filePath);
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];

        // Try BOTH parsing methods to see which works
        console.log("=== TRYING DIFFERENT PARSING METHODS ===");

        // Method 1: Array format (your current approach)
        const dataArray = XLSX.utils.sheet_to_json(worksheet, {
          header: 1,
        }) as any[][];
        console.log("Array format - rows:", dataArray.length);
        if (dataArray.length > 0) {
          console.log("First row (array):", dataArray[0]);
        }

        // Method 2: Object format with headers (likely what works)
        const dataObjects = XLSX.utils.sheet_to_json(worksheet);
        console.log("Object format - rows:", dataObjects.length);
        if (dataObjects.length > 0) {
          console.log("First row (object):", dataObjects[0]);
        }

        console.log("=== END PARSING METHODS ===");

        let imported = 0;
        let skipped = 0;
        let errors = 0;

        // Use object format since you have proper headers
        if (dataObjects.length > 0) {
          console.log("Using OBJECT format with headers");

          for (let i = 0; i < dataObjects.length; i++) {
            const row = dataObjects[i];

            try {
              // Use the actual header names from your file
              const country = row["country"]?.toString().trim();
              const zipcode = row["zipcode"]?.toString().trim();
              const placeName = row["placeName"]?.toString().trim();
              const latitude = parseFloat(row["latitude"]);
              const longitude = parseFloat(row["longitude"]);

              console.log(`Processing row ${i + 1}:`, {
                country,
                zipcode,
                placeName,
                latitude,
                longitude,
              });

              if (
                country &&
                zipcode &&
                placeName &&
                !isNaN(latitude) &&
                !isNaN(longitude)
              ) {
                try {
                  await this.createZipCode({
                    country,
                    zipcode,
                    placeName,
                    latitude,
                    longitude,
                  });
                  imported++;
                  console.log(`✅ Imported: ${zipcode} - ${placeName}`);
                } catch (error) {
                  skipped++;
                  console.log(`⚠️ Skipped duplicate: ${zipcode}`);
                }
              } else {
                errors++;
                console.warn(`❌ Invalid row ${i + 1}:`, {
                  country,
                  zipcode,
                  placeName,
                  latitude,
                  longitude,
                });
              }
            } catch (error) {
              errors++;
              console.error(`❌ Error processing row ${i + 1}:`, error);
            }
          }
        }
        // Fallback to array format if object format didn't work
        else if (dataArray.length > 1) {
          console.log("Using ARRAY format (fallback)");

          // Skip header row (index 0)
          for (let i = 1; i < dataArray.length; i++) {
            const row = dataArray[i];

            try {
              if (!row || row.length < 11) {
                errors++;
                continue;
              }

              // Your original array positions
              const country = row[0]?.toString().trim();
              const zipcode = row[1]?.toString().trim();
              const placeName = row[2]?.toString().trim();
              const latitude = parseFloat(row[9]); // Column J
              const longitude = parseFloat(row[10]); // Column K

              console.log(`Processing row ${i + 1}:`, {
                country,
                zipcode,
                placeName,
                latitude,
                longitude,
              });

              if (
                country &&
                zipcode &&
                placeName &&
                !isNaN(latitude) &&
                !isNaN(longitude)
              ) {
                try {
                  await this.createZipCode({
                    country,
                    zipcode,
                    placeName,
                    latitude,
                    longitude,
                  });
                  imported++;
                  console.log(`✅ Imported: ${zipcode} - ${placeName}`);
                } catch (error) {
                  skipped++;
                  console.log(`⚠️ Skipped duplicate: ${zipcode}`);
                }
              } else {
                errors++;
                console.warn(`❌ Invalid row ${i + 1}`);
              }
            } catch (error) {
              errors++;
              console.error(`❌ Error processing row ${i + 1}:`, error);
            }
          }
        } else {
          throw new Error("No data found in Excel file");
        }

        console.log(
          `🎉 Import completed: ${imported} imported, ${skipped} skipped, ${errors} errors`,
        );
        return { imported, skipped, errors, deleted };
      } catch (error) {
        const errMessage = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to process Excel file: ${errMessage}`);
      }
    } else if (fileExtension === ".csv") {
      // Handle CSV files (existing logic)
      return this.importZipCodesFromCSV(
        filePath,
        clearExisting ? deleted : undefined,
      );
    } else {
      throw new Error(
        `Unsupported file format: ${fileExtension}. Please use .xlsx or .csv files.`,
      );
    }
  }

  /**
   * Import zipcode data from CSV file (legacy method)
   */
  private async importZipCodesFromCSV(
    filePath: string,
    deletedCount?: number,
  ): Promise<{
    imported: number;
    skipped: number;
    errors: number;
    deleted?: number;
  }> {
    let imported = 0;
    let skipped = 0;
    let errors = 0;

    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    return new Promise((resolve, reject) => {
      const zipCodes: CreateZipCodeDto[] = [];
      let isFirstRow = true;

      fs.createReadStream(filePath)
        .pipe(csv({ headers: false }))
        .on("data", (row) => {
          try {
            // Skip header row
            if (isFirstRow) {
              isFirstRow = false;
              return;
            }

            // Detect format based on row length and content
            let country, zipcode, placeName, latitude, longitude;

            if (row.length >= 10) {
              // Excel format: A=country(0), B=zipcode(1), C=placename(2), J=latitude(9), K=longitude(10)
              country = row[0]?.trim();
              zipcode = row[1]?.trim();
              placeName = row[2]?.trim();
              latitude = parseFloat(row[9]); // Column J (0-indexed = 9)
              longitude = parseFloat(row[10]); // Column K (0-indexed = 10)
            } else if (row.length === 5) {
              // Simple CSV format: country,zipcode,placename,latitude,longitude
              country = row[0]?.trim();
              zipcode = row[1]?.trim();
              placeName = row[2]?.trim();
              latitude = parseFloat(row[3]);
              longitude = parseFloat(row[4]);
            } else {
              // Try to detect format by checking for numeric values in different positions
              country = row[0]?.trim();
              zipcode = row[1]?.trim();
              placeName = row[2]?.trim();

              // Look for latitude/longitude in common positions
              if (!isNaN(parseFloat(row[9])) && !isNaN(parseFloat(row[10]))) {
                // Excel format
                latitude = parseFloat(row[9]);
                longitude = parseFloat(row[10]);
              } else if (
                !isNaN(parseFloat(row[3])) &&
                !isNaN(parseFloat(row[4]))
              ) {
                // CSV format
                latitude = parseFloat(row[3]);
                longitude = parseFloat(row[4]);
              } else {
                errors++;
                console.warn(
                  `Could not detect format for row: ${JSON.stringify(row.slice(0, 5))}...`,
                );
                return;
              }
            }

            if (
              country &&
              zipcode &&
              placeName &&
              !isNaN(latitude) &&
              !isNaN(longitude)
            ) {
              zipCodes.push({
                country,
                zipcode,
                placeName,
                latitude,
                longitude,
              });
            } else {
              errors++;
              console.warn(
                `Invalid row data: Country="${country}", Zipcode="${zipcode}", Place="${placeName}", Lat=${latitude}, Lng=${longitude}`,
              );
            }
          } catch (error) {
            errors++;
            console.error("Error parsing row:", error);
          }
        })
        .on("end", async () => {
          try {
            // Batch insert zipcodes
            for (const zipCodeData of zipCodes) {
              try {
                await this.createZipCode(zipCodeData);
                imported++;
              } catch (error) {
                // Likely duplicate zipcode
                skipped++;
              }
            }

            resolve({ imported, skipped, errors, deleted: deletedCount });
          } catch (error) {
            reject(error);
          }
        })
        .on("error", (error) => {
          reject(error);
        });
    });
  }

  /**
   * Auto-import zipcode data on server start
   */
  async autoImportZipCodes(): Promise<void> {
    try {
      // Look for Excel file first, then CSV
      const excelFilePath = path.join(
        process.cwd(),
        "src",
        "data",
        "zipcodes.xlsx",
      );
      const csvFilePath = path.join(
        process.cwd(),
        "src",
        "data",
        "zipcodes.csv",
      );

      let filePath = "";
      if (fs.existsSync(excelFilePath)) {
        filePath = excelFilePath;
        console.log("Found Excel zipcode file:", filePath);
      } else if (fs.existsSync(csvFilePath)) {
        filePath = csvFilePath;
        console.log("Found CSV zipcode file:", filePath);
      } else {
        console.log(
          "No zipcode file found (looking for zipcodes.xlsx or zipcodes.csv)",
        );
        return;
      }

      // Check if we already have zipcode data
      const existingCount = await this.prisma.zipCode.count();
      if (existingCount > 0) {
        console.log(
          `Zipcode data already exists (${existingCount} records). Skipping auto-import.`,
        );
        return;
      }

      console.log("Starting auto-import of zipcode data...");
      const result = await this.importZipCodesFromFile(filePath);
      console.log(
        `Auto-import completed: ${result.imported} imported, ${result.skipped} skipped, ${result.errors} errors`,
      );
    } catch (error) {
      console.error("Auto-import zipcode data failed:", error);
    }
  }

  // CRUD operations for zipcode management
  async createZipCode(createZipCodeDto: CreateZipCodeDto) {
    // Use upsert to handle duplicate zipcode entries
    return this.prisma.zipCode.upsert({
      where: { zipcode: createZipCodeDto.zipcode },
      update: {
        placeName: createZipCodeDto.placeName,
        latitude: createZipCodeDto.latitude,
        longitude: createZipCodeDto.longitude,
        country: createZipCodeDto.country,
      },
      create: createZipCodeDto,
    });
  }

  async findAllZipCodes(page: number = 1, limit: number = 50) {
    const skip = (page - 1) * limit;

    const [zipCodes, total] = await Promise.all([
      this.prisma.zipCode.findMany({
        skip,
        take: limit,
        orderBy: [{ country: "asc" }, { zipcode: "asc" }],
      }),
      this.prisma.zipCode.count(),
    ]);

    return {
      data: zipCodes,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
        hasNextPage: page < Math.ceil(total / limit),
        hasPreviousPage: page > 1,
      },
    };
  }

  async findZipCodeByCode(zipcode: string) {
    return this.prisma.zipCode.findUnique({
      where: { zipcode },
    });
  }

  async updateZipCode(zipcode: string, updateZipCodeDto: UpdateZipCodeDto) {
    return this.prisma.zipCode.update({
      where: { zipcode },
      data: updateZipCodeDto,
    });
  }

  async deleteZipCode(zipcode: string) {
    return this.prisma.zipCode.delete({
      where: { zipcode },
    });
  }

  async searchZipCodes(query: string, page: number = 1, limit: number = 20) {
    const skip = (page - 1) * limit;

    const [zipCodes, total] = await Promise.all([
      this.prisma.zipCode.findMany({
        where: {
          OR: [
            { zipcode: { contains: query } },
            { placeName: { contains: query } },
            { country: { contains: query } },
          ],
        },
        skip,
        take: limit,
        orderBy: [{ country: "asc" }, { placeName: "asc" }],
      }),
      this.prisma.zipCode.count({
        where: {
          OR: [
            { zipcode: { contains: query } },
            { placeName: { contains: query } },
            { country: { contains: query } },
          ],
        },
      }),
    ]);

    return {
      data: zipCodes,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
        hasNextPage: page < Math.ceil(total / limit),
        hasPreviousPage: page > 1,
      },
    };
  }

  async clearAllZipCodes(): Promise<{ deleted: number }> {
    const result = await this.prisma.zipCode.deleteMany({});
    return { deleted: result.count };
  }

  async getZipCodeStats(): Promise<{
    total: number;
    countries: number;
    lastImported?: Date;
  }> {
    const [total, countries, lastRecord] = await Promise.all([
      this.prisma.zipCode.count(),
      this.prisma.zipCode
        .groupBy({
          by: ["country"],
        })
        .then((groups) => groups.length),
      this.prisma.zipCode.findFirst({
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }),
    ]);

    return {
      total,
      countries,
      lastImported: lastRecord?.createdAt,
    };
  }

  /**
   * Sync zipcodes from User table to ZipCode table
   * Scanning all users and ensuring their zipcodes exist in the DB
   */
  async syncUserZipCodes(): Promise<{
    totalUsersChecked: number;
    uniqueUserZipcodes: number;
    missingInDb: number;
    successfullySynced: number;
    failedToSync: number;
    failedZipcodes: string[];
  }> {
    // 1. Get all distinct zipcodes from users
    const users = await this.prisma.user.findMany({
      select: { zipcode: true },
      // Zipcode is required in schema, so no need to check for null, JS filter below handles empty strings
    });

    // Filter valid-looking zipcodes (at least 3 chars)
    const userZipcodes = [
      ...new Set(users.map((u) => u.zipcode).filter((z) => z && z.length > 3)),
    ];

    console.log(
      `Found ${userZipcodes.length} distinct zipcodes from ${users.length} users`,
    );

    const stats = {
      totalUsersChecked: users.length,
      uniqueUserZipcodes: userZipcodes.length,
      missingInDb: 0,
      successfullySynced: 0,
      failedToSync: 0,
      failedZipcodes: [],
    };

    // 2. Check which ones are missing in ZipCode table
    for (const zipcode of userZipcodes) {
      const exists = await this.prisma.zipCode.findUnique({
        where: { zipcode },
      });

      if (!exists) {
        stats.missingInDb++;

        // 3. Try to fetch from Google
        try {
          const result = await this.fetchFromGoogleGeocoding(zipcode);
          if (result) {
            stats.successfullySynced++;
          } else {
            stats.failedToSync++;
            stats.failedZipcodes.push(zipcode);
          }
        } catch (error) {
          console.error(`Error syncing zipcode ${zipcode}:`, error);
          stats.failedToSync++;
          stats.failedZipcodes.push(zipcode);
        }
      }
    }

    return stats;
  }
}

function formattedAddressToPlaceName(formattedAddress: string): string {
  // Simple helper to shorten the formatted address if needed
  // Google returns "City, State Zip, Country" usually
  // We might want just "City, State"
  const parts = formattedAddress.split(",");
  if (parts.length > 1) {
    // Return first two parts (usually City, State/Province)
    return parts.slice(0, 2).join(",").trim();
  }
  return formattedAddress;
}
