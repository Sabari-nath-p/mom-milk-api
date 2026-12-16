-- Non-destructive migration for Multinational Multi-Vendor E-Commerce
-- Preserves all existing columns and records while adding international geography,
-- vendor markets/warehouses/coverage, product markets/inventory/shipping profiles,
-- shipping methods/rate rules, vendor sub-orders, and shipments.

-- 1. Geography master tables
CREATE TABLE `countries` (
    `code` CHAR(2) NOT NULL,
    `iso3` CHAR(3) NULL,
    `name` VARCHAR(191) NOT NULL,
    `currencyCode` CHAR(3) NOT NULL,
    `currencySymbol` VARCHAR(191) NOT NULL DEFAULT '$',
    `phoneCode` VARCHAR(191) NULL,
    `requiresPostalCode` BOOLEAN NOT NULL DEFAULT true,
    `postalCodeRegex` VARCHAR(191) NULL,
    `postalCodeExample` VARCHAR(191) NULL,
    `adminDivisionLabel` VARCHAR(191) NOT NULL DEFAULT 'State / Region',
    `addressFormatJson` TEXT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `countries_name_idx`(`name`),
    INDEX `countries_isActive_idx`(`isActive`),
    PRIMARY KEY (`code`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `admin_divisions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `countryCode` CHAR(2) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `divisionType` VARCHAR(191) NOT NULL DEFAULT 'STATE',
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `admin_divisions_countryCode_name_idx`(`countryCode`, `name`),
    UNIQUE INDEX `admin_divisions_countryCode_code_key`(`countryCode`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `cities` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `countryCode` CHAR(2) NOT NULL,
    `adminDivisionId` INTEGER NULL,
    `name` VARCHAR(191) NOT NULL,
    `locality` VARCHAR(191) NULL,
    `latitude` DOUBLE NULL,
    `longitude` DOUBLE NULL,
    `isRemoteArea` BOOLEAN NOT NULL DEFAULT false,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `cities_countryCode_name_idx`(`countryCode`, `name`),
    INDEX `cities_adminDivisionId_idx`(`adminDivisionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Seed core ISO country metadata safely
INSERT IGNORE INTO `countries` (`code`, `iso3`, `name`, `currencyCode`, `currencySymbol`, `phoneCode`, `requiresPostalCode`, `postalCodeRegex`, `postalCodeExample`, `adminDivisionLabel`, `addressFormatJson`, `isActive`, `createdAt`, `updatedAt`)
VALUES
  ('US', 'USA', 'United States', 'USD', '$', '+1', true, '^\\d{5}(-\\d{4})?$', '10001', 'State', '{"requiredFields":["addressLine1","city","regionCode","postalCode"],"postalCodeRequired":true}', true, NOW(3), NOW(3)),
  ('IN', 'IND', 'India', 'INR', '₹', '+91', true, '^\\d{6}$', '600001', 'State', '{"requiredFields":["addressLine1","city","regionCode","postalCode"],"postalCodeRequired":true}', true, NOW(3), NOW(3)),
  ('AE', 'ARE', 'United Arab Emirates', 'AED', 'AED', '+971', false, NULL, NULL, 'Emirate', '{"requiredFields":["addressLine1","city","regionCode"],"postalCodeRequired":false}', true, NOW(3), NOW(3)),
  ('GB', 'GBR', 'United Kingdom', 'GBP', '£', '+44', true, '^[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}$', 'SW1A 1AA', 'County', '{"requiredFields":["addressLine1","city","postalCode"],"postalCodeRequired":true}', true, NOW(3), NOW(3)),
  ('CA', 'CAN', 'Canada', 'CAD', 'CA$', '+1', true, '^[A-Za-z]\\d[A-Za-z][ -]?\\d[A-Za-z]\\d$', 'M5V 2T6', 'Province', '{"requiredFields":["addressLine1","city","regionCode","postalCode"],"postalCodeRequired":true}', true, NOW(3), NOW(3)),
  ('AU', 'AUS', 'Australia', 'AUD', 'A$', '+61', true, '^\\d{4}$', '2000', 'State / Territory', '{"requiredFields":["addressLine1","city","regionCode","postalCode"],"postalCodeRequired":true}', true, NOW(3), NOW(3));

-- 2. Upgrade zip_codes to country-scoped uniqueness
DROP INDEX `zip_codes_zipcode_key` ON `zip_codes`;

ALTER TABLE `zip_codes`
    ADD COLUMN `countryCode` CHAR(2) NULL,
    ADD COLUMN `adminDivisionId` INTEGER NULL,
    ADD COLUMN `cityId` INTEGER NULL,
    ADD COLUMN `regionCode` VARCHAR(191) NULL,
    ADD COLUMN `isRemoteArea` BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX `zip_codes_country_zipcode_key` ON `zip_codes`(`country`, `zipcode`);
CREATE INDEX `zip_codes_zipcode_idx` ON `zip_codes`(`zipcode`);
CREATE INDEX `zip_codes_countryCode_zipcode_idx` ON `zip_codes`(`countryCode`, `zipcode`);

-- Backfill countryCode for existing zip_codes rows
UPDATE `zip_codes` SET `countryCode` = 'IN' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('india', 'in', 'ind');
UPDATE `zip_codes` SET `countryCode` = 'US' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('united states', 'united states of america', 'us', 'usa');
UPDATE `zip_codes` SET `countryCode` = 'AE' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('united arab emirates', 'uae', 'ae');
UPDATE `zip_codes` SET `countryCode` = 'GB' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('united kingdom', 'uk', 'gb', 'great britain');
UPDATE `zip_codes` SET `countryCode` = 'CA' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('canada', 'ca');
UPDATE `zip_codes` SET `countryCode` = 'AU' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('australia', 'au');

-- 3. Vendor enhancements + vendor markets, warehouses, coverage zones & exclusions
ALTER TABLE `vendors`
    ADD COLUMN `addressLine2` VARCHAR(191) NULL,
    ADD COLUMN `cityName` VARCHAR(191) NULL,
    ADD COLUMN `regionCode` VARCHAR(191) NULL,
    ADD COLUMN `primaryCountryCode` CHAR(2) NULL,
    ADD COLUMN `approvalStatus` ENUM('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED') NOT NULL DEFAULT 'APPROVED';

CREATE INDEX `vendors_primaryCountryCode_idx` ON `vendors`(`primaryCountryCode`);
CREATE INDEX `vendors_isActive_approvalStatus_idx` ON `vendors`(`isActive`, `approvalStatus`);

CREATE TABLE `vendor_markets` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vendorId` INTEGER NOT NULL,
    `countryCode` CHAR(2) NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `isPrimary` BOOLEAN NOT NULL DEFAULT false,
    `defaultCurrency` CHAR(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `vendor_markets_countryCode_isActive_idx`(`countryCode`, `isActive`),
    UNIQUE INDEX `vendor_markets_vendorId_countryCode_key`(`vendorId`, `countryCode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `vendor_warehouses` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vendorId` INTEGER NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `countryCode` CHAR(2) NOT NULL,
    `regionCode` VARCHAR(191) NULL,
    `cityName` VARCHAR(191) NULL,
    `postalCode` VARCHAR(191) NULL,
    `addressLine1` VARCHAR(191) NOT NULL,
    `addressLine2` VARCHAR(191) NULL,
    `latitude` DOUBLE NULL,
    `longitude` DOUBLE NULL,
    `isDefault` BOOLEAN NOT NULL DEFAULT false,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `vendor_warehouses_vendorId_isActive_idx`(`vendorId`, `isActive`),
    INDEX `vendor_warehouses_countryCode_idx`(`countryCode`),
    UNIQUE INDEX `vendor_warehouses_vendorId_code_key`(`vendorId`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `vendor_delivery_zones` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vendorId` INTEGER NOT NULL,
    `countryCode` CHAR(2) NOT NULL,
    `coverageLevel` ENUM('COUNTRY', 'REGION', 'CITY', 'POSTAL_CODE', 'POSTAL_RANGE') NOT NULL,
    `adminDivisionId` INTEGER NULL,
    `regionCode` VARCHAR(191) NULL,
    `cityId` INTEGER NULL,
    `cityName` VARCHAR(191) NULL,
    `postalCode` VARCHAR(191) NULL,
    `postalCodeStart` VARCHAR(191) NULL,
    `postalCodeEnd` VARCHAR(191) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `priority` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `vendor_delivery_zones_vendorId_countryCode_isActive_idx`(`vendorId`, `countryCode`, `isActive`),
    INDEX `vendor_delivery_zones_coverageLevel_idx`(`coverageLevel`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `vendor_delivery_exclusions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vendorId` INTEGER NOT NULL,
    `countryCode` CHAR(2) NOT NULL,
    `coverageLevel` ENUM('COUNTRY', 'REGION', 'CITY', 'POSTAL_CODE', 'POSTAL_RANGE') NOT NULL,
    `adminDivisionId` INTEGER NULL,
    `regionCode` VARCHAR(191) NULL,
    `cityId` INTEGER NULL,
    `cityName` VARCHAR(191) NULL,
    `postalCode` VARCHAR(191) NULL,
    `postalCodeStart` VARCHAR(191) NULL,
    `postalCodeEnd` VARCHAR(191) NULL,
    `reason` VARCHAR(191) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `vendor_delivery_exclusions_vendorId_countryCode_isActive_idx`(`vendorId`, `countryCode`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 4. Product shipping profiles, markets, inventories, restrictions
CREATE TABLE `ecom_shipping_profiles` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vendorId` INTEGER NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `description` VARCHAR(191) NULL,
    `defaultWeightKg` DECIMAL(10, 3) NULL,
    `defaultLengthCm` DECIMAL(10, 2) NULL,
    `defaultWidthCm` DECIMAL(10, 2) NULL,
    `defaultHeightCm` DECIMAL(10, 2) NULL,
    `dimensionalDivisor` INTEGER NOT NULL DEFAULT 5000,
    `isFragile` BOOLEAN NOT NULL DEFAULT false,
    `isOversized` BOOLEAN NOT NULL DEFAULT false,
    `requiresColdChain` BOOLEAN NOT NULL DEFAULT false,
    `hazmatClass` VARCHAR(191) NULL,
    `handlingFee` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    `isDefault` BOOLEAN NOT NULL DEFAULT false,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ecom_shipping_profiles_vendorId_isActive_idx`(`vendorId`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `ecom_products`
    ADD COLUMN `shippingProfileId` INTEGER NULL,
    ADD COLUMN `originCountryCode` CHAR(2) NULL,
    ADD COLUMN `brand` VARCHAR(191) NULL,
    ADD COLUMN `sku` VARCHAR(191) NULL,
    ADD COLUMN `approvalStatus` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'APPROVED',
    ADD COLUMN `weightKg` DECIMAL(10, 3) NULL,
    ADD COLUMN `lengthCm` DECIMAL(10, 2) NULL,
    ADD COLUMN `widthCm` DECIMAL(10, 2) NULL,
    ADD COLUMN `heightCm` DECIMAL(10, 2) NULL,
    ADD COLUMN `isFragile` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `isOversized` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `isRestricted` BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX `ecom_products_isActive_approvalStatus_idx` ON `ecom_products`(`isActive`, `approvalStatus`);
CREATE INDEX `ecom_products_shippingProfileId_idx` ON `ecom_products`(`shippingProfileId`);

ALTER TABLE `ecom_product_variants`
    ADD COLUMN `weightKg` DECIMAL(10, 3) NULL,
    ADD COLUMN `lengthCm` DECIMAL(10, 2) NULL,
    ADD COLUMN `widthCm` DECIMAL(10, 2) NULL,
    ADD COLUMN `heightCm` DECIMAL(10, 2) NULL;

CREATE TABLE `ecom_product_markets` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `productId` INTEGER NOT NULL,
    `countryCode` CHAR(2) NOT NULL,
    `price` DECIMAL(12, 2) NOT NULL,
    `compareAtPrice` DECIMAL(12, 2) NULL,
    `currency` CHAR(3) NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `isAvailable` BOOLEAN NOT NULL DEFAULT true,
    `approvalStatus` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'APPROVED',
    `minOrderQty` INTEGER NOT NULL DEFAULT 1,
    `maxOrderQty` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ecom_product_markets_countryCode_isActive_isAvailable_approv_idx`(`countryCode`, `isActive`, `isAvailable`, `approvalStatus`),
    UNIQUE INDEX `ecom_product_markets_productId_countryCode_key`(`productId`, `countryCode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ecom_product_inventories` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `warehouseId` INTEGER NOT NULL,
    `productId` INTEGER NOT NULL,
    `variantId` INTEGER NULL,
    `variantKey` INTEGER NOT NULL DEFAULT 0,
    `sku` VARCHAR(191) NULL,
    `quantity` INTEGER NOT NULL DEFAULT 0,
    `reservedQuantity` INTEGER NOT NULL DEFAULT 0,
    `lowStockThreshold` INTEGER NOT NULL DEFAULT 5,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ecom_product_inventories_productId_variantId_idx`(`productId`, `variantId`),
    INDEX `ecom_product_inventories_warehouseId_idx`(`warehouseId`),
    UNIQUE INDEX `ecom_product_inventories_warehouseId_productId_variantKey_key`(`warehouseId`, `productId`, `variantKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ecom_product_restrictions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `productId` INTEGER NOT NULL,
    `countryCode` CHAR(2) NOT NULL,
    `regionCode` VARCHAR(191) NULL,
    `cityName` VARCHAR(191) NULL,
    `postalCode` VARCHAR(191) NULL,
    `restrictionType` VARCHAR(191) NOT NULL DEFAULT 'RESTRICTED',
    `reason` VARCHAR(191) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ecom_product_restrictions_productId_countryCode_isActive_idx`(`productId`, `countryCode`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 5. Cart, Shipping Methods/Rates, Orders, Vendor Orders & Shipments
ALTER TABLE `ecom_carts`
    ADD COLUMN `countryCode` CHAR(2) NULL,
    ADD COLUMN `regionCode` VARCHAR(191) NULL,
    ADD COLUMN `cityName` VARCHAR(191) NULL,
    ADD COLUMN `postalCode` VARCHAR(191) NULL;

ALTER TABLE `ecom_orders`
    ADD COLUMN `currency` CHAR(3) NOT NULL DEFAULT 'USD',
    ADD COLUMN `subtotalDecimal` DECIMAL(12, 2) NULL,
    ADD COLUMN `shippingTotalDecimal` DECIMAL(12, 2) NULL,
    ADD COLUMN `customsDutyTotalDecimal` DECIMAL(12, 2) NULL,
    ADD COLUMN `grandTotalDecimal` DECIMAL(12, 2) NULL,
    ADD COLUMN `deliveryEligibilitySnapshot` TEXT NULL,
    ADD COLUMN `shippingAddressLine2` VARCHAR(191) NULL,
    ADD COLUMN `shippingCity` VARCHAR(191) NULL,
    ADD COLUMN `shippingRegionCode` VARCHAR(191) NULL,
    ADD COLUMN `shippingCountryCode` CHAR(2) NULL;

CREATE INDEX `ecom_orders_shippingCountryCode_idx` ON `ecom_orders`(`shippingCountryCode`);

ALTER TABLE `ecom_order_items`
    ADD COLUMN `vendorOrderId` INTEGER NULL,
    ADD COLUMN `vendorId` INTEGER NULL,
    ADD COLUMN `warehouseId` INTEGER NULL,
    ADD COLUMN `currency` CHAR(3) NULL,
    ADD COLUMN `unitPriceDecimal` DECIMAL(12, 2) NULL,
    ADD COLUMN `lineTotalDecimal` DECIMAL(12, 2) NULL;

CREATE INDEX `ecom_order_items_vendorOrderId_idx` ON `ecom_order_items`(`vendorOrderId`);

CREATE TABLE `ecom_shipping_methods` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vendorId` INTEGER NOT NULL,
    `warehouseId` INTEGER NULL,
    `shippingProfileId` INTEGER NULL,
    `name` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `carrierCode` VARCHAR(191) NULL DEFAULT 'MANUAL',
    `rateType` ENUM('FLAT', 'WEIGHT_BASED', 'ORDER_VALUE_BASED', 'QUANTITY_BASED', 'DISTANCE_BASED', 'CARRIER_CALCULATED') NOT NULL DEFAULT 'FLAT',
    `originCountryCode` CHAR(2) NULL,
    `destinationCountryCode` CHAR(2) NULL,
    `estimatedMinDays` INTEGER NOT NULL DEFAULT 2,
    `estimatedMaxDays` INTEGER NOT NULL DEFAULT 7,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ecom_shipping_methods_vendorId_isActive_idx`(`vendorId`, `isActive`),
    UNIQUE INDEX `ecom_shipping_methods_vendorId_code_key`(`vendorId`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ecom_shipping_rate_rules` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shippingMethodId` INTEGER NOT NULL,
    `countryCode` CHAR(2) NULL,
    `regionCode` VARCHAR(191) NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'USD',
    `baseRate` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    `perKgRate` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    `perItemRate` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    `perKmRate` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    `minOrderValue` DECIMAL(12, 2) NULL,
    `maxOrderValue` DECIMAL(12, 2) NULL,
    `freeShippingThreshold` DECIMAL(12, 2) NULL,
    `minWeightKg` DECIMAL(10, 3) NULL,
    `maxWeightKg` DECIMAL(10, 3) NULL,
    `remoteAreaSurcharge` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    `customsDutyPercent` DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    `customsFlatFee` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    `priority` INTEGER NOT NULL DEFAULT 0,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ecom_shipping_rate_rules_method_country_active_idx`(`shippingMethodId`, `countryCode`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ecom_vendor_orders` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `orderReference` VARCHAR(191) NOT NULL,
    `parentOrderId` INTEGER NOT NULL,
    `vendorId` INTEGER NOT NULL,
    `warehouseId` INTEGER NULL,
    `shippingMethodId` INTEGER NULL,
    `status` ENUM('PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED') NOT NULL DEFAULT 'PENDING',
    `currency` CHAR(3) NOT NULL DEFAULT 'USD',
    `itemsSubtotal` DECIMAL(12, 2) NOT NULL,
    `shippingAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    `customsDutyAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    `totalAmount` DECIMAL(12, 2) NOT NULL,
    `shippingMethodName` VARCHAR(191) NULL,
    `estimatedDelivery` DATETIME(3) NULL,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ecom_vendor_orders_orderReference_key`(`orderReference`),
    INDEX `ecom_vendor_orders_parentOrderId_idx`(`parentOrderId`),
    INDEX `ecom_vendor_orders_vendorId_status_idx`(`vendorId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ecom_shipments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shipmentRef` VARCHAR(191) NOT NULL,
    `vendorOrderId` INTEGER NOT NULL,
    `vendorId` INTEGER NOT NULL,
    `warehouseId` INTEGER NULL,
    `shippingMethodId` INTEGER NULL,
    `carrierCode` VARCHAR(191) NULL DEFAULT 'MANUAL',
    `carrierName` VARCHAR(191) NULL,
    `trackingNumber` VARCHAR(191) NULL,
    `trackingUrl` TEXT NULL,
    `status` ENUM('PENDING', 'LABEL_CREATED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_DELIVERY', 'CANCELLED', 'RETURN_REQUESTED', 'RETURNED') NOT NULL DEFAULT 'PENDING',
    `estimatedDelivery` DATETIME(3) NULL,
    `shippedAt` DATETIME(3) NULL,
    `deliveredAt` DATETIME(3) NULL,
    `failureReason` VARCHAR(191) NULL,
    `returnReason` VARCHAR(191) NULL,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ecom_shipments_shipmentRef_key`(`shipmentRef`),
    INDEX `ecom_shipments_vendorOrderId_idx`(`vendorOrderId`),
    INDEX `ecom_shipments_vendorId_status_idx`(`vendorId`, `status`),
    INDEX `ecom_shipments_trackingNumber_idx`(`trackingNumber`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ecom_shipment_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shipmentId` INTEGER NOT NULL,
    `orderItemId` INTEGER NOT NULL,
    `quantity` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ecom_shipment_items_orderItemId_idx`(`orderItemId`),
    UNIQUE INDEX `ecom_shipment_items_shipmentId_orderItemId_key`(`shipmentId`, `orderItemId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ecom_shipment_tracking_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shipmentId` INTEGER NOT NULL,
    `status` ENUM('PENDING', 'LABEL_CREATED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_DELIVERY', 'CANCELLED', 'RETURN_REQUESTED', 'RETURNED') NOT NULL,
    `location` VARCHAR(191) NULL,
    `description` VARCHAR(191) NULL,
    `updatedBy` VARCHAR(191) NULL,
    `occurredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ecom_shipment_tracking_events_shipmentId_occurredAt_idx`(`shipmentId`, `occurredAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 6. Foreign keys
ALTER TABLE `admin_divisions` ADD CONSTRAINT `admin_divisions_countryCode_fkey` FOREIGN KEY (`countryCode`) REFERENCES `countries`(`code`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `cities` ADD CONSTRAINT `cities_countryCode_fkey` FOREIGN KEY (`countryCode`) REFERENCES `countries`(`code`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `cities` ADD CONSTRAINT `cities_adminDivisionId_fkey` FOREIGN KEY (`adminDivisionId`) REFERENCES `admin_divisions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `zip_codes` ADD CONSTRAINT `zip_codes_countryCode_fkey` FOREIGN KEY (`countryCode`) REFERENCES `countries`(`code`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `zip_codes` ADD CONSTRAINT `zip_codes_adminDivisionId_fkey` FOREIGN KEY (`adminDivisionId`) REFERENCES `admin_divisions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `zip_codes` ADD CONSTRAINT `zip_codes_cityId_fkey` FOREIGN KEY (`cityId`) REFERENCES `cities`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `vendors` ADD CONSTRAINT `vendors_primaryCountryCode_fkey` FOREIGN KEY (`primaryCountryCode`) REFERENCES `countries`(`code`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `vendor_markets` ADD CONSTRAINT `vendor_markets_vendorId_fkey` FOREIGN KEY (`vendorId`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `vendor_markets` ADD CONSTRAINT `vendor_markets_countryCode_fkey` FOREIGN KEY (`countryCode`) REFERENCES `countries`(`code`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `vendor_warehouses` ADD CONSTRAINT `vendor_warehouses_vendorId_fkey` FOREIGN KEY (`vendorId`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `vendor_warehouses` ADD CONSTRAINT `vendor_warehouses_countryCode_fkey` FOREIGN KEY (`countryCode`) REFERENCES `countries`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `vendor_delivery_zones` ADD CONSTRAINT `vendor_delivery_zones_vendorId_fkey` FOREIGN KEY (`vendorId`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `vendor_delivery_zones` ADD CONSTRAINT `vendor_delivery_zones_countryCode_fkey` FOREIGN KEY (`countryCode`) REFERENCES `countries`(`code`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `vendor_delivery_zones` ADD CONSTRAINT `vendor_delivery_zones_adminDivisionId_fkey` FOREIGN KEY (`adminDivisionId`) REFERENCES `admin_divisions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `vendor_delivery_zones` ADD CONSTRAINT `vendor_delivery_zones_cityId_fkey` FOREIGN KEY (`cityId`) REFERENCES `cities`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `vendor_delivery_exclusions` ADD CONSTRAINT `vendor_delivery_exclusions_vendorId_fkey` FOREIGN KEY (`vendorId`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `vendor_delivery_exclusions` ADD CONSTRAINT `vendor_delivery_exclusions_countryCode_fkey` FOREIGN KEY (`countryCode`) REFERENCES `countries`(`code`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `vendor_delivery_exclusions` ADD CONSTRAINT `vendor_delivery_exclusions_adminDivisionId_fkey` FOREIGN KEY (`adminDivisionId`) REFERENCES `admin_divisions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `vendor_delivery_exclusions` ADD CONSTRAINT `vendor_delivery_exclusions_cityId_fkey` FOREIGN KEY (`cityId`) REFERENCES `cities`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `ecom_shipping_profiles` ADD CONSTRAINT `ecom_shipping_profiles_vendorId_fkey` FOREIGN KEY (`vendorId`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_products` ADD CONSTRAINT `ecom_products_shippingProfileId_fkey` FOREIGN KEY (`shippingProfileId`) REFERENCES `ecom_shipping_profiles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `ecom_products` ADD CONSTRAINT `ecom_products_originCountryCode_fkey` FOREIGN KEY (`originCountryCode`) REFERENCES `countries`(`code`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `ecom_product_markets` ADD CONSTRAINT `ecom_product_markets_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `ecom_products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_product_markets` ADD CONSTRAINT `ecom_product_markets_countryCode_fkey` FOREIGN KEY (`countryCode`) REFERENCES `countries`(`code`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_product_inventories` ADD CONSTRAINT `ecom_product_inventories_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `vendor_warehouses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_product_inventories` ADD CONSTRAINT `ecom_product_inventories_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `ecom_products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_product_inventories` ADD CONSTRAINT `ecom_product_inventories_variantId_fkey` FOREIGN KEY (`variantId`) REFERENCES `ecom_product_variants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_product_restrictions` ADD CONSTRAINT `ecom_product_restrictions_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `ecom_products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_product_restrictions` ADD CONSTRAINT `ecom_product_restrictions_countryCode_fkey` FOREIGN KEY (`countryCode`) REFERENCES `countries`(`code`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `ecom_order_items` ADD CONSTRAINT `ecom_order_items_vendorOrderId_fkey` FOREIGN KEY (`vendorOrderId`) REFERENCES `ecom_vendor_orders`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `ecom_shipping_methods` ADD CONSTRAINT `ecom_shipping_methods_vendorId_fkey` FOREIGN KEY (`vendorId`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_shipping_methods` ADD CONSTRAINT `ecom_shipping_methods_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `vendor_warehouses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `ecom_shipping_methods` ADD CONSTRAINT `ecom_shipping_methods_shippingProfileId_fkey` FOREIGN KEY (`shippingProfileId`) REFERENCES `ecom_shipping_profiles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `ecom_shipping_rate_rules` ADD CONSTRAINT `ecom_shipping_rate_rules_shippingMethodId_fkey` FOREIGN KEY (`shippingMethodId`) REFERENCES `ecom_shipping_methods`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_shipping_rate_rules` ADD CONSTRAINT `ecom_shipping_rate_rules_countryCode_fkey` FOREIGN KEY (`countryCode`) REFERENCES `countries`(`code`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `ecom_vendor_orders` ADD CONSTRAINT `ecom_vendor_orders_parentOrderId_fkey` FOREIGN KEY (`parentOrderId`) REFERENCES `ecom_orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_vendor_orders` ADD CONSTRAINT `ecom_vendor_orders_vendorId_fkey` FOREIGN KEY (`vendorId`) REFERENCES `vendors`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `ecom_vendor_orders` ADD CONSTRAINT `ecom_vendor_orders_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `vendor_warehouses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `ecom_vendor_orders` ADD CONSTRAINT `ecom_vendor_orders_shippingMethodId_fkey` FOREIGN KEY (`shippingMethodId`) REFERENCES `ecom_shipping_methods`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `ecom_shipments` ADD CONSTRAINT `ecom_shipments_vendorOrderId_fkey` FOREIGN KEY (`vendorOrderId`) REFERENCES `ecom_vendor_orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_shipments` ADD CONSTRAINT `ecom_shipments_vendorId_fkey` FOREIGN KEY (`vendorId`) REFERENCES `vendors`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `ecom_shipments` ADD CONSTRAINT `ecom_shipments_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `vendor_warehouses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `ecom_shipments` ADD CONSTRAINT `ecom_shipments_shippingMethodId_fkey` FOREIGN KEY (`shippingMethodId`) REFERENCES `ecom_shipping_methods`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `ecom_shipment_items` ADD CONSTRAINT `ecom_shipment_items_shipmentId_fkey` FOREIGN KEY (`shipmentId`) REFERENCES `ecom_shipments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_shipment_items` ADD CONSTRAINT `ecom_shipment_items_orderItemId_fkey` FOREIGN KEY (`orderItemId`) REFERENCES `ecom_order_items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ecom_shipment_tracking_events` ADD CONSTRAINT `ecom_shipment_tracking_events_shipmentId_fkey` FOREIGN KEY (`shipmentId`) REFERENCES `ecom_shipments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- 7. Safe data backfill for existing records (preserving backwards compatibility)
-- Backfill vendor primaryCountryCode from matching zip_codes row
UPDATE `vendors` v
LEFT JOIN `zip_codes` z ON z.`zipcode` = v.`zipcode`
SET v.`primaryCountryCode` = COALESCE(z.`countryCode`, 'US')
WHERE v.`primaryCountryCode` IS NULL AND z.`countryCode` IS NOT NULL;

-- Backfill vendor_markets for existing vendors that have primaryCountryCode resolved
INSERT IGNORE INTO `vendor_markets` (`vendorId`, `countryCode`, `isActive`, `isPrimary`, `defaultCurrency`, `createdAt`, `updatedAt`)
SELECT v.`id`, v.`primaryCountryCode`, true, true, c.`currencyCode`, NOW(3), NOW(3)
FROM `vendors` v
JOIN `countries` c ON c.`code` = v.`primaryCountryCode`
WHERE v.`primaryCountryCode` IS NOT NULL;

-- Backfill default warehouse for existing vendors that have primaryCountryCode resolved
INSERT IGNORE INTO `vendor_warehouses` (`vendorId`, `name`, `code`, `countryCode`, `postalCode`, `addressLine1`, `isDefault`, `isActive`, `createdAt`, `updatedAt`)
SELECT v.`id`, LEFT(CONCAT(v.`storeName`, ' Default Warehouse'), 191), 'DEFAULT', v.`primaryCountryCode`, v.`zipcode`, LEFT(COALESCE(v.`address`, v.`zipcode`), 191), true, true, NOW(3), NOW(3)
FROM `vendors` v
WHERE v.`primaryCountryCode` IS NOT NULL;

-- Backfill country-wide delivery zone for existing vendors in their primary country
INSERT INTO `vendor_delivery_zones` (`vendorId`, `countryCode`, `coverageLevel`, `isActive`, `priority`, `createdAt`, `updatedAt`)
SELECT v.`id`, v.`primaryCountryCode`, 'COUNTRY', true, 0, NOW(3), NOW(3)
FROM `vendors` v
WHERE v.`primaryCountryCode` IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM `vendor_delivery_zones` dz WHERE dz.`vendorId` = v.`id`
  );

-- Backfill default FLAT standard shipping method & zero-base fallback rate rule for existing vendors
INSERT IGNORE INTO `ecom_shipping_methods` (`vendorId`, `name`, `code`, `carrierCode`, `rateType`, `originCountryCode`, `estimatedMinDays`, `estimatedMaxDays`, `isActive`, `sortOrder`, `createdAt`, `updatedAt`)
SELECT v.`id`, 'Standard Shipping', 'STANDARD', 'MANUAL', 'FLAT', v.`primaryCountryCode`, 2, 7, true, 0, NOW(3), NOW(3)
FROM `vendors` v;

INSERT INTO `ecom_shipping_rate_rules` (`shippingMethodId`, `countryCode`, `currency`, `baseRate`, `perKgRate`, `perItemRate`, `perKmRate`, `remoteAreaSurcharge`, `customsDutyPercent`, `customsFlatFee`, `priority`, `isActive`, `createdAt`, `updatedAt`)
SELECT sm.`id`, NULL, COALESCE(c.`currencyCode`, 'USD'), 0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0, true, NOW(3), NOW(3)
FROM `ecom_shipping_methods` sm
JOIN `vendors` v ON v.`id` = sm.`vendorId`
LEFT JOIN `countries` c ON c.`code` = v.`primaryCountryCode`
WHERE sm.`code` = 'STANDARD'
  AND NOT EXISTS (
    SELECT 1 FROM `ecom_shipping_rate_rules` rr WHERE rr.`shippingMethodId` = sm.`id`
  );

-- Backfill originCountryCode and ProductMarket for existing products
UPDATE `ecom_products` p
JOIN `vendors` v ON v.`id` = p.`vendorId`
SET p.`originCountryCode` = v.`primaryCountryCode`
WHERE p.`originCountryCode` IS NULL AND v.`primaryCountryCode` IS NOT NULL;

INSERT IGNORE INTO `ecom_product_markets` (`productId`, `countryCode`, `price`, `currency`, `isActive`, `isAvailable`, `approvalStatus`, `minOrderQty`, `createdAt`, `updatedAt`)
SELECT p.`id`, v.`primaryCountryCode`, CAST(p.`basePrice` AS DECIMAL(12, 2)), c.`currencyCode`, p.`isActive`, true, 'APPROVED', 1, NOW(3), NOW(3)
FROM `ecom_products` p
JOIN `vendors` v ON v.`id` = p.`vendorId`
JOIN `countries` c ON c.`code` = v.`primaryCountryCode`
WHERE v.`primaryCountryCode` IS NOT NULL;

-- Backfill decimal snapshots on existing orders and order items
UPDATE `ecom_orders`
SET `subtotalDecimal` = CAST(`totalAmount` AS DECIMAL(12, 2)),
    `grandTotalDecimal` = CAST(`totalAmount` AS DECIMAL(12, 2)),
    `shippingTotalDecimal` = 0.00,
    `customsDutyTotalDecimal` = 0.00
WHERE `grandTotalDecimal` IS NULL;

UPDATE `ecom_order_items` oi
JOIN `ecom_products` p ON p.`id` = oi.`productId`
SET oi.`vendorId` = p.`vendorId`,
    oi.`unitPriceDecimal` = CAST(oi.`unitPrice` AS DECIMAL(12, 2)),
    oi.`lineTotalDecimal` = CAST((oi.`unitPrice` * oi.`quantity`) AS DECIMAL(12, 2))
WHERE oi.`unitPriceDecimal` IS NULL;
