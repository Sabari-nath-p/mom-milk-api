# Multinational Multi-Vendor E-Commerce Architecture & API Reference

## 1. Overview
This upgrade transforms the `mom-milk-api` e-commerce module into a multinational, multi-vendor marketplace while retaining backward compatibility with existing customers, vendors, products, carts, and historical orders.

Key capabilities added:
1. **International Geography Management** (`countries`, `admin_divisions`, `cities`, country-scoped `zip_codes`).
2. **Vendor International Markets, Warehouses, Delivery Coverage Zones & Exclusions**.
3. **Master Product Architecture** (`EcomProduct` single master product + `ProductMarket` per-country pricing & ISO 4217 currency + `ProductInventory` multi-warehouse stock + `ShippingProfile` + `ProductRestriction`).
4. **Central `DeliveryEligibilityService`** enforcing active/approved checks, legal restrictions, inventory allocation, coverage precedence (specific exclusions override broader coverage), and shipping method availability with standardized reason codes.
5. **Destination-Aware Product Listing & Cart Validation**.
6. **Reusable `ShippingCalculationService` & Carrier Adapters** (`FLAT`, `WEIGHT_BASED`, `ORDER_VALUE_BASED`, `QUANTITY_BASED`, `DISTANCE_BASED`, `CARRIER_CALCULATED`, dimensional weight, remote-area surcharges, and separate customs/duties via `Prisma.Decimal`).
7. **Multi-Vendor Sub-Orders (`VendorOrder`) & Independent Shipments (`Shipment`, `ShipmentItem`, `ShipmentTrackingEvent`)** with status aggregation back into parent `EcomOrder`.

---

## 2. Database Migration & Backfill

Migration file: [migration.sql](../prisma/migrations/20261216000000_multinational_ecommerce/migration.sql)

### Non-Destructive Strategy
- Existing columns (`vendors.zipcode`, `ecom_products.basePrice`, `ecom_products.stock`, `ecom_orders.totalAmount`, `ecom_order_items.unitPrice`) remain intact.
- `zip_codes` drops single-column uniqueness on `zipcode` and adopts `UNIQUE (country, zipcode)` while retaining non-unique indexes on `(zipcode)` and `(countryCode, zipcode)`.
- Core ISO country metadata is seeded idempotently via `INSERT IGNORE` for `US`, `IN`, `AE` (with `requiresPostalCode = false`), `GB`, `CA`, and `AU`.
- Safe SQL backfill populates:
  - `vendors.primaryCountryCode`, `vendor_markets`, default `vendor_warehouses`, and country-wide `vendor_delivery_zones` **for existing vendors only**.
  - `ecom_shipping_methods` (`STANDARD`) + fallback rate rules for existing vendors.
  - `ecom_product_markets` and `ecom_products.originCountryCode` from existing product prices.
  - `Decimal` snapshots (`subtotalDecimal`, `grandTotalDecimal`, `unitPriceDecimal`, `lineTotalDecimal`) on existing historical orders.

### Applying Migration (Staging / Backup First)
```powershell
# Always back up MySQL before deploying schema changes:
mysqldump -u root -p mom_milk > backup_pre_multinational.sql

# Inspect or apply migration against staging database
.\node_modules\.bin\prisma migrate deploy
.\node_modules\.bin\prisma generate
```

---

## 3. API Endpoints

### A. International Geography (`/geolocation`)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/geolocation/countries` | Public | List active ISO 3166-1 alpha-2 countries and currency metadata |
| `GET` | `/geolocation/countries/:code` | Public | Get country metadata, postal code regex, and address rules |
| `POST` | `/geolocation/countries` | Admin | Create or update country master metadata |
| `GET` | `/geolocation/countries/:code/divisions` | Public | List states, provinces, regions, or emirates |
| `POST` | `/geolocation/divisions` | Admin | Create or update an administrative division |
| `GET` | `/geolocation/cities` | Public | Search cities and localities |
| `POST` | `/geolocation/cities` | Admin | Create a city / locality |
| `GET` | `/geolocation/postal-codes` | Public | Search country-scoped postal codes |
| `POST` | `/geolocation/address/validate` | Public | Validate address fields & postal format against country rules |

### B. Vendor International Config (`/ecom/vendor`)
*Note: New vendors do NOT automatically receive delivery coverage for their registered country.*

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/ecom/vendor/markets` | Vendor | List vendor operating markets |
| `PUT` | `/ecom/vendor/markets` | Vendor | Configure multiple operating markets & `primaryCountryCode` |
| `POST` | `/ecom/vendor/markets` | Vendor | Upsert single operating market |
| `PATCH` | `/ecom/vendor/markets/:countryCode` | Vendor | Activate/deactivate or update currency of a market |
| `DELETE` | `/ecom/vendor/markets/:countryCode` | Vendor | Remove an operating market |
| `GET` | `/ecom/vendor/warehouses` | Vendor | List fulfillment warehouses |
| `POST` | `/ecom/vendor/warehouses` | Vendor | Create warehouse |
| `PATCH` | `/ecom/vendor/warehouses/:warehouseId` | Vendor | Update warehouse |
| `DELETE` | `/ecom/vendor/warehouses/:warehouseId` | Vendor | Delete warehouse |
| `GET` | `/ecom/vendor/delivery-zones` | Vendor | List delivery coverage zones (`COUNTRY`, `REGION`, `CITY`, `POSTAL_CODE`, `POSTAL_RANGE`) |
| `POST` | `/ecom/vendor/delivery-zones` | Vendor | Add delivery zone |
| `PATCH` | `/ecom/vendor/delivery-zones/:zoneId` | Vendor | Update delivery zone |
| `DELETE` | `/ecom/vendor/delivery-zones/:zoneId` | Vendor | Delete delivery zone |
| `GET` | `/ecom/vendor/delivery-exclusions` | Vendor | List explicit geographic exclusions |
| `POST` | `/ecom/vendor/delivery-exclusions` | Vendor | Add exclusion (overrides broader zones) |
| `PATCH` | `/ecom/vendor/delivery-exclusions/:exclusionId` | Vendor | Update exclusion |
| `DELETE` | `/ecom/vendor/delivery-exclusions/:exclusionId` | Vendor | Delete exclusion |
| `GET` | `/ecom/vendor/shipping-profiles` | Vendor | List reusable product shipping profiles |
| `POST` | `/ecom/vendor/shipping-profiles` | Vendor | Create shipping profile (weight/dimensions/fragile/hazmat/handling) |
| `PATCH` | `/ecom/vendor/shipping-profiles/:profileId` | Vendor | Update shipping profile |
| `DELETE` | `/ecom/vendor/shipping-profiles/:profileId` | Vendor | Delete shipping profile |
| `GET` | `/ecom/vendor/shipping-carriers` | Public | List supported carrier adapters (`MANUAL`, `DHL`, `FEDEX`, `UPS`, `USPS`) |
| `GET` | `/ecom/vendor/shipping-methods` | Vendor | List shipping methods & rate rules |
| `POST` | `/ecom/vendor/shipping-methods` | Vendor | Create shipping method + nested rate rules |
| `PATCH` | `/ecom/vendor/shipping-methods/:methodId` | Vendor | Update shipping method |
| `DELETE` | `/ecom/vendor/shipping-methods/:methodId` | Vendor | Delete shipping method |
| `POST` | `/ecom/vendor/shipping-methods/:methodId/rate-rules` | Vendor | Add country/region shipping & customs rate rule |
| `PATCH` | `/ecom/vendor/shipping-rate-rules/:ruleId` | Vendor | Update rate rule |
| `DELETE` | `/ecom/vendor/shipping-rate-rules/:ruleId` | Vendor | Delete rate rule |
| `PATCH` | `/ecom/vendor/:vendorId/approval` | Admin | Approve, reject, or suspend a vendor |

### C. Multinational Products & Customer Eligibility (`/ecom`)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/ecom/products` | Vendor | Create single master product with optional `markets`, `inventories`, `restrictions`, `shippingProfileId`, and `variants` |
| `GET` | `/ecom/products` | Public | Filter by `?country=US&region=CA&city=...&zipcode=90001&includeUndeliverable=false` or legacy `zipcode` |
| `GET` | `/ecom/products/:id` | Public | Product detail + market price/currency + destination eligibility when query destination given |
| `GET` | `/ecom/products/:id/eligibility` | Public | Standardized eligibility response (`deliverable`, `reason`, `warehouseId`, `marketPrice`, `currency`) |
| `POST` | `/ecom/eligibility/check` | Public | Batch eligibility evaluation for multiple items |
| `GET/PUT/PATCH/DELETE` | `/ecom/products/:id/markets*` | Vendor | Configure country-specific prices, currencies, min/max order quantities |
| `GET/PUT` | `/ecom/products/:id/inventory` | Vendor | Upsert warehouse stock (`warehouseId` + optional `variantId` / `variantSku`) |
| `GET/POST/DELETE` | `/ecom/products/:id/restrictions*` | Vendor | Manage product country/region/city/postal restrictions |
| `PATCH` | `/ecom/products/:id/shipping-profile` | Vendor | Assign or clear shipping profile |
| `PATCH` | `/ecom/admin/products/:id/approval` | Admin | Approve/reject master product |
| `PATCH` | `/ecom/admin/products/:id/markets/:countryCode/approval` | Admin | Approve/reject country market listing |

### D. Cart Validation, Shipping Calculation & Checkout (`/ecom/cart`, `/ecom/orders`)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `PATCH` | `/ecom/cart/destination` | Buyer | Save & validate international destination address on cart |
| `POST` | `/ecom/cart/validate` | Buyer | Check eligibility of every cart item via `DeliveryEligibilityService` |
| `POST` | `/ecom/cart/shipping-options` | Buyer | Group cart items by `(vendor, warehouse)` and calculate shipping + separate customs duties |
| `POST` | `/ecom/orders` | Buyer | Revalidate eligibility/prices/shipping server-side, atomically decrement warehouse inventory, create parent `EcomOrder` + child `VendorOrder` records |
| `GET` | `/ecom/orders/my/:orderId/shipments` | Buyer | View shipments across all vendors for an order |
| `GET` | `/ecom/orders/shipments/:shipmentId/tracking` | Buyer/Vendor | View shipment carrier tracking URL & timeline events |
| `POST` | `/ecom/orders/shipments/:shipmentId/return-request` | Buyer | Request return on delivered shipment |
| `GET` | `/ecom/orders/vendor/sub-orders` | Vendor | List vendor-specific `VendorOrder` fulfilment records |
| `GET` | `/ecom/orders/vendor/sub-orders/:vendorOrderId` | Vendor | Vendor sub-order detail |
| `PATCH` | `/ecom/orders/vendor/sub-orders/:vendorOrderId/status` | Vendor | Update vendor sub-order status (aggregates parent order status) |
| `POST` | `/ecom/orders/vendor/shipments` | Vendor | Create full or partial shipment for `VendorOrder` items |
| `PATCH` | `/ecom/orders/vendor/shipments/:shipmentId/status` | Vendor | Update shipment lifecycle (`LABEL_CREATED` -> `PICKED_UP` -> `IN_TRANSIT` -> `OUT_FOR_DELIVERY` -> `DELIVERED` / `FAILED_DELIVERY` / `RETURNED`) & aggregate parent statuses |

---

## 4. Standardized Delivery Eligibility Reason Codes
`DeliveryEligibilityService` returns `{ deliverable, reason, message, ... }`:
- `DELIVERABLE`
- `DESTINATION_NOT_SELECTED`
- `INVALID_DESTINATION`
- `PRODUCT_NOT_FOUND`
- `PRODUCT_INACTIVE`
- `PRODUCT_UNAPPROVED`
- `VENDOR_INACTIVE`
- `VENDOR_UNAPPROVED`
- `VENDOR_MARKET_INACTIVE`
- `MARKET_NOT_AVAILABLE`
- `MARKET_UNAPPROVED`
- `MIN_ORDER_QTY_NOT_MET`
- `MAX_ORDER_QTY_EXCEEDED`
- `PRODUCT_RESTRICTED`
- `OUT_OF_STOCK`
- `COUNTRY_NOT_COVERED`
- `REGION_NOT_COVERED`
- `CITY_NOT_COVERED`
- `POSTAL_CODE_REQUIRED`
- `POSTAL_CODE_NOT_SUPPORTED`
- `EXCLUDED_BY_RULE`
- `NO_SHIPPING_METHOD`
