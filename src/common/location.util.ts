export interface CurrencyDescriptor {
  symbol: string;
  code: string;
}

export interface SupportedCurrencyEntry {
  countryCode: string;
  currencyCode: string;
  symbol: string;
  decimals: number;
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
  IE: "IE",
  IRL: "IE",
  IRELAND: "IE",
  PT: "PT",
  PRT: "PT",
  PORTUGAL: "PT",
  AT: "AT",
  AUT: "AT",
  AUSTRIA: "AT",
  FI: "FI",
  FIN: "FI",
  FINLAND: "FI",
  GR: "GR",
  GRC: "GR",
  GREECE: "GR",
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
  KW: "KW",
  KWT: "KW",
  KUWAIT: "KW",
  BH: "BH",
  BHR: "BH",
  BAHRAIN: "BH",
  OM: "OM",
  OMN: "OM",
  OMAN: "OM",
  JP: "JP",
  JPN: "JP",
  JAPAN: "JP",
  CN: "CN",
  CHN: "CN",
  CHINA: "CN",
  KR: "KR",
  KOR: "KR",
  "SOUTH KOREA": "KR",
  HK: "HK",
  HKG: "HK",
  "HONG KONG": "HK",
  TW: "TW",
  TWN: "TW",
  TAIWAN: "TW",
  PK: "PK",
  PAK: "PK",
  PAKISTAN: "PK",
  BD: "BD",
  BGD: "BD",
  BANGLADESH: "BD",
  LK: "LK",
  LKA: "LK",
  "SRI LANKA": "LK",
  NP: "NP",
  NPL: "NP",
  NEPAL: "NP",
  PH: "PH",
  PHL: "PH",
  PHILIPPINES: "PH",
  ID: "ID",
  IDN: "ID",
  INDONESIA: "ID",
  TH: "TH",
  THA: "TH",
  THAILAND: "TH",
  VN: "VN",
  VNM: "VN",
  VIETNAM: "VN",
  MX: "MX",
  MEX: "MX",
  MEXICO: "MX",
  BR: "BR",
  BRA: "BR",
  BRAZIL: "BR",
  ZA: "ZA",
  ZAF: "ZA",
  "SOUTH AFRICA": "ZA",
  NG: "NG",
  NGA: "NG",
  NIGERIA: "NG",
  KE: "KE",
  KEN: "KE",
  KENYA: "KE",
  EG: "EG",
  EGY: "EG",
  EGYPT: "EG",
  CH: "CH",
  CHE: "CH",
  SWITZERLAND: "CH",
  SE: "SE",
  SWE: "SE",
  SWEDEN: "SE",
  NO: "NO",
  NOR: "NO",
  NORWAY: "NO",
  DK: "DK",
  DNK: "DK",
  DENMARK: "DK",
  PL: "PL",
  POL: "PL",
  POLAND: "PL",
  TR: "TR",
  TUR: "TR",
  TURKEY: "TR",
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
  IE: { symbol: "€", code: "EUR" },
  PT: { symbol: "€", code: "EUR" },
  AT: { symbol: "€", code: "EUR" },
  FI: { symbol: "€", code: "EUR" },
  GR: { symbol: "€", code: "EUR" },
  NZ: { symbol: "NZ$", code: "NZD" },
  MY: { symbol: "RM", code: "MYR" },
  SA: { symbol: "SAR", code: "SAR" },
  QA: { symbol: "QAR", code: "QAR" },
  KW: { symbol: "KD", code: "KWD" },
  BH: { symbol: "BD", code: "BHD" },
  OM: { symbol: "OMR", code: "OMR" },
  JP: { symbol: "¥", code: "JPY" },
  CN: { symbol: "¥", code: "CNY" },
  KR: { symbol: "₩", code: "KRW" },
  HK: { symbol: "HK$", code: "HKD" },
  TW: { symbol: "NT$", code: "TWD" },
  PK: { symbol: "₨", code: "PKR" },
  BD: { symbol: "৳", code: "BDT" },
  LK: { symbol: "Rs", code: "LKR" },
  NP: { symbol: "Rs", code: "NPR" },
  PH: { symbol: "₱", code: "PHP" },
  ID: { symbol: "Rp", code: "IDR" },
  TH: { symbol: "฿", code: "THB" },
  VN: { symbol: "₫", code: "VND" },
  MX: { symbol: "MX$", code: "MXN" },
  BR: { symbol: "R$", code: "BRL" },
  ZA: { symbol: "R", code: "ZAR" },
  NG: { symbol: "₦", code: "NGN" },
  KE: { symbol: "KSh", code: "KES" },
  EG: { symbol: "E£", code: "EGP" },
  CH: { symbol: "CHF", code: "CHF" },
  SE: { symbol: "kr", code: "SEK" },
  NO: { symbol: "kr", code: "NOK" },
  DK: { symbol: "kr", code: "DKK" },
  PL: { symbol: "zł", code: "PLN" },
  TR: { symbol: "₺", code: "TRY" },
};

const CURRENCY_DECIMALS: Record<string, number> = {
  JPY: 0,
  KRW: 0,
  VND: 0,
  KWD: 3,
  BHD: 3,
  OMR: 3,
};

const CURRENCY_BY_CODE: Record<string, CurrencyDescriptor> = Object.values(
  CURRENCY_BY_COUNTRY_CODE,
).reduce(
  (acc, curr) => {
    if (!acc[curr.code]) {
      acc[curr.code] = curr;
    }
    return acc;
  },
  {} as Record<string, CurrencyDescriptor>,
);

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

/** Resolve currency descriptor from an ISO 4217 currency code (e.g. "INR", "USD"). */
export function resolveCurrencyByCode(
  currencyCode: string | null | undefined,
): CurrencyDescriptor | null {
  if (!currencyCode) return null;
  const normalized = currencyCode.trim().toUpperCase();
  if (!normalized) return null;
  return CURRENCY_BY_CODE[normalized] ?? null;
}

/** Return standard decimal precision supported for an ISO 4217 currency code. */
export function getCurrencyDecimals(
  currencyCode: string | null | undefined,
): number {
  if (!currencyCode) return 2;
  const normalized = currencyCode.trim().toUpperCase();
  return CURRENCY_DECIMALS[normalized] ?? 2;
}

/** Return all supported country-to-currency mappings with decimal precision metadata. */
export function listSupportedCurrencies(): SupportedCurrencyEntry[] {
  return Object.entries(CURRENCY_BY_COUNTRY_CODE)
    .map(([countryCode, currency]) => ({
      countryCode,
      currencyCode: currency.code,
      symbol: currency.symbol,
      decimals: getCurrencyDecimals(currency.code),
    }))
    .sort((a, b) => a.countryCode.localeCompare(b.countryCode));
}

/** Count decimal digits in a finite JS number (handles scientific notation safely). */
export function countDecimalPlaces(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const str = value.toString();
  if (str.includes("e-")) {
    const [base, expStr] = str.split("e-");
    const baseDecimals = (base.split(".")[1] ?? "").length;
    return baseDecimals + Number(expStr);
  }
  const parts = str.split(".");
  return parts[1] ? parts[1].length : 0;
}

/** Safely convert a Prisma Decimal, numeric string, or JS number to a finite number. */
export function toDecimalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "object" && value !== null && "toNumber" in value) {
    const toNumber = (value as { toNumber?: () => number }).toNumber;
    if (typeof toNumber === "function") {
      const n = toNumber.call(value);
      return Number.isFinite(n) ? n : null;
    }
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Public location summary returned alongside browse results. */
export function toPublicBrowseLocation(
  location: {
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
  } | null,
) {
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
