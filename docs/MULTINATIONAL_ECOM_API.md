# Simplified Multinational E-Commerce API & Migration Guide

## 1. Overview
This module adds clean multinational marketplace support on top of the existing `mom-milk-api` NestJS + Prisma + MySQL stack while keeping single-country APIs backward compatible:

1. **Country Management (`/geolocation`)**: ISO 3166-1 alpha-2 countries, ISO 4217 currencies, postal-code rules, and postal-less country support (`AE`).
2. **Vendor Markets (`/ecom/vendor/markets`)**: Multi-country operating markets independent from vendor registered business country.
3. **Product Markets (`/ecom/products/:id/markets`)**: One master product per SKU/item with country-specific pricing (`Decimal`), currencies, and independent enable/disable switches.
4. **Customer Product Listing (`/ecom/products`)**: Country-filtered browsing with market-specific pricing and an explicit country-selection prompt when no country is chosen.
5. **Inventory & Checkout (`/ecom/cart`, `/ecom/orders`)**: Existing `EcomProduct.stock` and `EcomProductVariant.stock` validation before cart addition/update, server-side country/price/stock revalidation at checkout, atomic stock decrement preventing overselling, and saved customer country/address on `EcomOrder`.

Shipping rate engines, carrier integrations, delivery zones, warehouses, customs duties, product restrictions, vendor sub-orders, and separate shipment tables are intentionally omitted to keep the module simple and extensible.

---

## 2. Database Migration & Recovery

### Fresh Setup
```bash
npx prisma migrate deploy
npx prisma generate
```

### Non-Destructive Core Setup / Recovery From P3018
If an earlier migration stopped at query 37 (`ecom_shipping_rate_rules`), complete the core multinational tables (`countries`, `vendor_markets`, `ecom_product_markets`) and safe backfills idempotently with zero destructive changes:

```bash
npx prisma db execute --file scripts/sql/complete_multinational_core.sql --schema prisma/schema.prisma
npx prisma migrate resolve --applied 20261216000000_multinational_ecommerce
npx prisma generate
```

*(Migration SQL: [complete_multinational_core.sql](../scripts/sql/complete_multinational_core.sql) and [migration.sql](../prisma/migrations/20261216000000_multinational_ecommerce/migration.sql))*

---

## 3. API Endpoints

### A. Country & Address Validation (`/geolocation`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/geolocation/countries` | Public | List active supported countries and currencies |
| `GET` | `/geolocation/countries/:code` | Public | Get country metadata (`requiresPostalCode`, `postalCodeRegex`, `currencyCode`) |
| `POST` | `/geolocation/countries` | Admin | Create or update a country master record |
| `GET` | `/geolocation/countries/:code/divisions` | Public | List administrative divisions for a country |
| `POST` | `/geolocation/divisions` | Admin | Create or update an administrative division |
| `GET` | `/geolocation/cities` | Public | Search cities/localities |
| `POST` | `/geolocation/cities` | Admin | Create a city/locality |
| `GET` | `/geolocation/postal-codes` | Public | Search country-scoped postal codes |
| `POST` | `/geolocation/address/validate` | Public | Validate address format & postal requirements for a country |

### B. Vendor Operating Markets (`/ecom/vendor`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/ecom/vendor/register` | Public | Direct vendor registration with optional `primaryCountryCode` and separate `operatingCountries` |
| `GET` | `/ecom/vendor/markets` | Vendor | List vendor operating country markets |
| `PUT` | `/ecom/vendor/markets` | Vendor | Configure operating country markets & optional business country |
| `POST` | `/ecom/vendor/markets` | Vendor | Add or upsert a single operating country market |
| `PATCH` | `/ecom/vendor/markets/:countryCode` | Vendor | Enable/disable a country market or update default currency |
| `DELETE` | `/ecom/vendor/markets/:countryCode` | Vendor | Remove an operating country market |
| `PATCH` | `/ecom/vendor/:vendorId/approval` | Admin | Approve, reject, or suspend a vendor |

### C. Master Products & Country Pricing (`/ecom`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/ecom/products` | Vendor | Create master product with optional `markets` country pricing entries |
| `PATCH` | `/ecom/products/:id` | Vendor | Update master product details and/or market entries |
| `GET` | `/ecom/products/:id/markets` | Public | List configured country prices and availability for a product |
| `PUT` | `/ecom/products/:id/markets` | Vendor | Configure/upsert multiple country prices for one product |
| `PATCH` | `/ecom/products/:id/markets/:countryCode` | Vendor | Enable/disable or reprice product in a specific country |
| `DELETE` | `/ecom/products/:id/markets/:countryCode` | Vendor | Remove country market from product |
| `PATCH` | `/ecom/admin/products/:id/approval` | Admin | Approve/reject master product |
| `PATCH` | `/ecom/admin/products/:id/markets/:countryCode/approval` | Admin | Approve/reject a product's country market listing |

### D. Customer Product Browsing & Availability (`/ecom`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/ecom/products?country=US` | Public | Filter available products for `country`, returning market `displayPrice` and `currency`. Optional `&includeUnavailable=true`. Returns `countrySelected: false, selectCountryPrompt: true` when no country/zipcode is provided. |
| `GET` | `/ecom/products/:id?country=US` | Public | Get product details with country-specific price, currency, and availability metadata |
| `GET` | `/ecom/products/:id/availability?country=US` | Public | Check product/variant availability, stock, and price in selected country |
| `POST` | `/ecom/availability/check` | Public | Check availability for a batch of items against a country |

### E. Cart & Checkout (`/ecom/cart`, `/ecom/orders`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/ecom/cart` | Buyer | Retrieve cart using resolved country market prices when a country is selected |
| `PATCH` | `/ecom/cart/country` (alias `PATCH /ecom/cart/destination`) | Buyer | Save selected country/address on cart & validate items |
| `POST` | `/ecom/cart/validate` | Buyer | Validate cart items against country availability, pricing, and stock |
| `POST` | `/ecom/cart/items` | Buyer | Add item to cart with cumulative stock & country availability checks |
| `PATCH` | `/ecom/cart/items/:itemId` | Buyer | Update quantity with stock & country availability validation |
| `POST` | `/ecom/orders` | Buyer | Server-side revalidation of country, postal rules (if applicable), market price, and inventory; atomic stock decrement (`stock >= qty`) and order creation on existing `EcomOrder` |
