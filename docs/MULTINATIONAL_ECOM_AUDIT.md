# Multinational Multi-Vendor E-Commerce Audit & Architecture

## 1. Existing Implementation Summary

- **Prisma Schema (`prisma/schema.prisma`)**:
  - `Vendor` (`vendors`): 1-to-1 with `User`. Stores `storeName`, `description`, `logoUrl`, `zipcode` (single string), `address`, `isVerified`, `isActive`. No operating markets, no warehouses, no delivery zones/exclusions, no `approvalStatus`.
  - `ZipCode` (`zip_codes`): Stores `country` (free-text), `zipcode @unique`, `placeName`, `latitude`, `longitude`. Global uniqueness on `zipcode` prevents multiple countries from using the same postal code string and cannot represent countries without postal codes.
  - `EcomProduct` (`ecom_products`): Stores `vendorId`, `categoryId`, `name`, `description`, `basePrice` (`Float`), `stock` (`Int`), `hasVariants`, `isActive`, `zipcode` (copied from `vendor.zipcode`), `tags`, ratings, and traffic counters. Single price, single stock integer, no dimensions/weight, no market-specific pricing/availability, no shipping profile.
  - `EcomProductVariant` & `EcomProductImage`: Variant price overrides `basePrice` (`Float`), variant stock overrides `product.stock`, and images support optional `variantId`.
  - `EcomCart` / `EcomCartItem`: Single-currency cart per `User` using `Float` prices with simple stock checks (`addItem`) and no delivery location, eligibility check, or shipping calculation.
  - `EcomOrder` / `EcomOrderItem`: Single parent order (`totalAmount Float`) storing shipping snapshot (`shippingName`, `shippingPhone`, `shippingAddress`, `shippingZipcode`) and tracking JSON serialized in `notes`. Stock decrement in `placeOrder` uses `decrement` after an earlier read rather than atomic conditional `UPDATE ... WHERE stock >= qty`. Multi-vendor orders exist at item level, but share a single status/tracking blob on `EcomOrder`.
- **Geolocation (`src/requests/services/geolocation.service.ts`)**:
  - Resolves coordinates from `zip_codes` or Google Geocoding API and performs Haversine radius filtering (`findNearbyZipCodes`) by loading `zip_codes` in memory.
- **Vendor Registration & Profile (`src/ecom/services/vendor.service.ts`, `src/auth/auth.service.ts`)**:
  - Public registration (`POST /ecom/vendor/register`), authenticated upgrade (`POST /ecom/vendor/register-profile`), OTP/password login, profile management (`GET/PATCH /ecom/vendor/me`), and vendor notifications (`GET /ecom/vendor/notifications`).
- **Product Listing & Filtering (`src/ecom/services/ecom-products.service.ts`)**:
  - `GET /ecom/products` filters only by `search`, `categoryId`, `vendorId`, `minPrice`/`maxPrice`, and Haversine radius around `zipcode` (`50 km` default).

---

## 2. Missing Functionality

1. ISO 3166-1 alpha-2 country master data, administrative divisions (states/provinces/emirates), cities/localities, postal-less country support, and country-specific postal/address validation rules.
2. Country-scoped postal code uniqueness (`[country, zipcode]` / `[countryCode, zipcode]`).
3. Vendor multi-country operating markets, multiple warehouses, multi-level delivery zones (country, region, city, postal code, postal range), and explicit exclusions with precedence rules.
4. Master-product + country-market pricing (`Decimal`, ISO 4217 currency), market approval status, shipping profiles (weight, dimensions, fragile/oversized/restricted flags), per-warehouse inventory with atomic reservation, and product destination restrictions.
5. Central `DeliveryEligibilityService` returning standardized reasons and reusable across product listing, product details, cart validation, and checkout.
6. Destination-aware `GET /ecom/products` filtering and market-resolved pricing/currency.
7. `ShippingCalculationService` supporting flat, weight/volumetric, order-value, quantity, distance, and carrier-calculated shipping, remote-area surcharges, currency-specific rates, and separated international customs/duties.
8. Vendor sub-orders (`VendorOrder`), multi-shipment support (`Shipment`, `ShipmentTrackingEvent`), pluggable carrier adapters, and parent order status aggregation.

---

## 3. Schema Classification

- **Models Reused As-Is**: `User`, `EcomCategory`, `EcomProductImage`, `EcomReview`, `EcomReviewReply`, `EcomProductDailyStat`, `RequestNotification`.
- **Models Requiring Non-Destructive Modification**:
  - `ZipCode`: drop global `zipcode @unique`, add `countryCode`, `adminDivisionId`, `cityId`, `regionCode`, `isRemoteArea`, and add `@@unique([country, zipcode])` + country/region indexes.
  - `Vendor`: add `primaryCountryCode`, `regionCode`, `cityName`, `addressLine2`, `approvalStatus` (default `APPROVED` for backward compatibility).
  - `EcomProduct`: add `brand`, `sku`, `weightKg`, `lengthCm`, `widthCm`, `heightCm`, `isFragile`, `isOversized`, `isRestricted`, `originCountryCode`, `shippingProfileId`, `approvalStatus`.
  - `EcomProductVariant`: add optional dimension/weight overrides (`weightKg`, `lengthCm`, `widthCm`, `heightCm`).
  - `EcomCart`: add optional selected destination (`countryCode`, `regionCode`, `cityName`, `postalCode`).
  - `EcomOrder`: add `currency`, `Decimal` totals (`subtotalDecimal`, `shippingTotalDecimal`, `customsDutyTotalDecimal`, `grandTotalDecimal`), country/region/city destination snapshot, `deliveryEligibilitySnapshot`.
  - `EcomOrderItem`: add `vendorOrderId`, `vendorId`, `warehouseId`, `currency`, `unitPriceDecimal`, `lineTotalDecimal`.
- **New Models**:
  - Geography: `Country`, `AdminDivision`, `City`.
  - Vendor coverage: `VendorMarket`, `VendorWarehouse`, `VendorDeliveryZone`, `VendorDeliveryExclusion`.
  - Product markets & inventory: `ProductMarket`, `ProductInventory`, `ShippingProfile`, `ProductRestriction`.
  - Shipping rates: `ShippingMethod`, `ShippingRateRule`.
  - Multi-vendor fulfilment & tracking: `VendorOrder`, `Shipment`, `ShipmentItem`, `ShipmentTrackingEvent`.

---

## 4. Backward Compatibility Risks & Mitigations

1. **`ZipCode.zipcode` uniqueness removal**: Existing `prisma.zipCode.findUnique({ where: { zipcode } })` calls in `GeolocationService`, `AuthService`, `NotificationsService`, `VendorAnalyticsService`, and `import-zipcodes.ts` will be refactored to country-aware queries with fallback single-zipcode lookup.
2. **Legacy vendors with `isVerified = false`**: Existing direct vendor registration creates vendors with `isVerified = false`. Adding `approvalStatus` with default `APPROVED` (and backfilling existing rows to `APPROVED`) ensures existing active vendors remain deliverable unless explicitly suspended/rejected.
3. **Existing products without `ProductMarket` or `ProductInventory` rows**: When `country` is omitted, legacy `GET /ecom/products` continues returning active products using `basePrice`/`stock`. When a destination is supplied, products/variants fall back cleanly only when explicitly configured (or via safe migration/backfill of primary market + default warehouse from vendor location so existing data keeps working).
4. **Monetary types**: Keep legacy `Float` columns (`basePrice`, `price`, `totalAmount`, `unitPrice`) intact alongside new `Decimal` (`@db.Decimal(12, 2)`) columns and `Prisma.Decimal` internal math so existing API payloads do not break while ensuring exact financial calculations.
5. **Parent `EcomOrder` tracking**: Preserve `EcomOrder.notes` tracking JSON and existing `getVendorOrders` / `getVendorOrderDetail` / `updateOrderTracking` endpoints while keeping `VendorOrder` and `Shipment` synchronized.
