# Simplified Multinational E-Commerce Audit & Architecture

## 1. Existing Architecture Reused
- **Geography (`Country`, `AdminDivision`, `City`, `ZipCode`)**:
  - `Country` stores ISO 3166-1 alpha-2 codes (`US`, `IN`, `AE`, `GB`, `CA`, `AU`), ISO 4217 currencies, currency symbols, `requiresPostalCode` flags, `postalCodeRegex`, `postalCodeExample`, and `addressFormatJson`.
  - `ZipCode` uses country-scoped composite uniqueness (`@@unique([country, zipcode])`) so multiple countries never collide on postal strings, while `requiresPostalCode = false` supports postal-less countries (such as `AE`).
- **Vendor Operating Markets (`VendorMarket`, `Vendor`)**:
  - `Vendor.primaryCountryCode` records the vendor's registered business country independently of where the vendor sells.
  - `VendorMarket` stores operating country codes (`countryCode`, `isActive`, `isPrimary`, `defaultCurrency`).
- **Master Products & Country Pricing (`EcomProduct`, `EcomProductVariant`, `ProductMarket`)**:
  - `EcomProduct` remains a single master product (`brand`, `sku`, `originCountryCode`, `basePrice`, `stock`, `hasVariants`, `variants`, `images`).
  - `ProductMarket` stores country-specific `price` (`Decimal(12,2)`), `compareAtPrice`, `currency`, `isActive`, `isAvailable`, `approvalStatus`, `minOrderQty`, `maxOrderQty`.
- **Inventory (`EcomProduct.stock`, `EcomProductVariant.stock`)**:
  - Uses the existing product and variant stock model with cumulative stock checks on cart `addItem`/`updateItem` and atomic compare-and-decrement updates (`updateMany` with `stock >= quantity`) inside `placeOrder`.
- **Order & Checkout (`EcomCart`, `EcomCartItem`, `EcomOrder`, `EcomOrderItem`)**:
  - Keeps single parent `EcomOrder` and `EcomOrderItem` tables, extended non-destructively with `currency`, `Decimal` totals/snapshots, and customer delivery country/address columns (`shippingCountryCode`, `shippingRegionCode`, `shippingCity`, `shippingAddressLine2`).

---

## 2. Simplification Scope (Excluded Components Removed)
Removed the heavy fulfilment and shipping subsystems that are out of scope:
- Shipping methods, rate rules, and carrier integrations (`carriers/`, `ShippingCalculationService`, `ShippingMethod`, `ShippingRateRule`, `ShippingProfile`).
- Delivery coverage zones and exclusion rule engines (`VendorDeliveryZone`, `VendorDeliveryExclusion`, `DeliveryEligibilityService`).
- Multi-warehouse management and separate warehouse inventories (`VendorWarehouse`, `ProductInventory`).
- Product restriction rules (`ProductRestriction`).
- Vendor sub-orders, customs/duties calculation, and separate shipment tables (`VendorOrder`, `Shipment`, `ShipmentItem`, `ShipmentTrackingEvent`, `ShipmentsService`).

---

## 3. Non-Destructive Migration Strategy
- Existing data, columns, and historical orders are preserved without destructive `DROP TABLE` or `DROP COLUMN` statements.
- Fresh setups can apply `prisma/migrations/20261216000000_multinational_ecommerce/migration.sql`.
- Databases that paused before completion or want core multinational setup only can run the idempotent core script [complete_multinational_core.sql](../scripts/sql/complete_multinational_core.sql) and mark the migration applied cleanly via `prisma migrate resolve`.
