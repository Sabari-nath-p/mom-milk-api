export interface CurrencyDescriptor {
  symbol: string;
  code: string;
}

export const DEFAULT_CURRENCY: CurrencyDescriptor = {
  symbol: "$",
  code: "USD",
};

const COUNTRY_ALIASES: Record<string, string> = {
  IN: "IN",
  IND: "IN",
  INDIA: "IN",
  US: "US",
  USA: "US",
  "UNITED STATES": "US",
  "UNITED STATES OF AMERICA": "US",
  GB: "GB",
  GBR: "GB",
  UK: "GB",
  "GREAT BRITAIN": "GB",
  "UNITED KINGDOM": "GB",
  AE: "AE",
  ARE: "AE",
  UAE: "AE",
  "UNITED ARAB EMIRATES": "AE",
  CA: "CA",
  CAN: "CA",
  CANADA: "CA",
  AU: "AU",
  AUS: "AU",
  AUSTRALIA: "AU",
  SG: "SG",
  SGP: "SG",
  SINGAPORE: "SG",
  DE: "DE",
  DEU: "DE",
  GERMANY: "DE",
  FR: "FR",
  FRA: "FR",
  FRANCE: "FR",
  ES: "ES",
  ESP: "ES",
  SPAIN: "ES",
  IT: "IT",
  ITA: "IT",
  ITALY: "IT",
  NL: "NL",
  NLD: "NL",
  NETHERLANDS: "NL",
  BE: "BE",
  BEL: "BE",
  BELGIUM: "BE",
  NZ: "NZ",
  NZL: "NZ",
  "NEW ZEALAND": "NZ",
  MY: "MY",
  MYS: "MY",
  MALAYSIA: "MY",
  SA: "SA",
  SAU: "SA",
  "SAUDI ARABIA": "SA",
  QA: "QA",
  QAT: "QA",
  QATAR: "QA",
};

const CURRENCY_BY_COUNTRY_CODE: Record<string, CurrencyDescriptor> = {
  IN: { symbol: "₹", code: "INR" },
  US: { symbol: "$", code: "USD" },
  AE: { symbol: "AED", code: "AED" },
  GB: { symbol: "£", code: "GBP" },
  CA: { symbol: "CA$", code: "CAD" },
  AU: { symbol: "A$", code: "AUD" },
  SG: { symbol: "S$", code: "SGD" },
  DE: { symbol: "€", code: "EUR" },
  FR: { symbol: "€", code: "EUR" },
  ES: { symbol: "€", code: "EUR" },
  IT: { symbol: "€", code: "EUR" },
  NL: { symbol: "€", code: "EUR" },
  BE: { symbol: "€", code: "EUR" },
  NZ: { symbol: "NZ$", code: "NZD" },
  MY: { symbol: "RM", code: "MYR" },
  SA: { symbol: "SAR", code: "SAR" },
  QA: { symbol: "QAR", code: "QAR" },
};

/**
 * Normalize country names and abbreviations (e.g. "India", "IND", "IN")
 * to an uppercase ISO-like code so ZipCode entries and address records match consistently.
 */
export function normalizeCountryCode(
  country: string | null | undefined,
): string | null {
  if (!country) return null;
  const normalizedKey = country.trim().replace(/\s+/g, " ").toUpperCase();
  if (!normalizedKey || normalizedKey === "UNKNOWN") return null;
  return COUNTRY_ALIASES[normalizedKey] ?? normalizedKey;
}

/** Resolve display currency symbol and ISO 4217 code from a country string or code. */
export function currencyFromCountry(
  country: string | null | undefined,
): CurrencyDescriptor {
  const code = normalizeCountryCode(country);
  if (!code) return DEFAULT_CURRENCY;
  return CURRENCY_BY_COUNTRY_CODE[code] ?? DEFAULT_CURRENCY;
}

/** Public location summary returned alongside browse results. */
export function toPublicBrowseLocation(location: {
  source: string;
  addressId: number | null;
  zipcode: string | null;
  postalCode?: string | null;
  country: string | null;
  countryCode: string | null;
  state?: string | null;
  latitude: number | null;
  longitude: number | null;
  currency: CurrencyDescriptor;
} | null) {
  if (!location || location.source === "none") return null;
  return {
    source: location.source,
    addressId: location.addressId,
    zipcode: location.zipcode,
    postalCode: location.postalCode ?? location.zipcode ?? null,
    country: location.country,
    countryCode: location.countryCode,
    state: location.state ?? null,
    latitude: location.latitude,
    longitude: location.longitude,
    currency: location.currency,
  };
}
