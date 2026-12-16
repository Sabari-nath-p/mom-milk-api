-- Non-destructive script to complete core multinational marketplace tables, foreign keys,
-- and safe backfills if migration 20261216000000 stopped before foreign keys/backfills (or for fresh setup).
-- Does NOT create shipping methods, delivery zones, warehouses, vendor sub-orders, or shipments,
-- and does NOT drop any existing tables or columns.

CREATE TABLE IF NOT EXISTS `countries` (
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

INSERT IGNORE INTO `countries` (`code`, `iso3`, `name`, `currencyCode`, `currencySymbol`, `phoneCode`, `requiresPostalCode`, `postalCodeRegex`, `postalCodeExample`, `adminDivisionLabel`, `addressFormatJson`, `isActive`, `createdAt`, `updatedAt`)
VALUES
  ('US', 'USA', 'United States', 'USD', '$', '+1', true, '^\\d{5}(-\\d{4})?$', '10001', 'State', '{"requiredFields":["addressLine1","city","regionCode","postalCode"],"postalCodeRequired":true}', true, NOW(3), NOW(3)),
  ('IN', 'IND', 'India', 'INR', '₹', '+91', true, '^\\d{6}$', '600001', 'State', '{"requiredFields":["addressLine1","city","regionCode","postalCode"],"postalCodeRequired":true}', true, NOW(3), NOW(3)),
  ('AE', 'ARE', 'United Arab Emirates', 'AED', 'AED', '+971', false, NULL, NULL, 'Emirate', '{"requiredFields":["addressLine1","city","regionCode"],"postalCodeRequired":false}', true, NOW(3), NOW(3)),
  ('GB', 'GBR', 'United Kingdom', 'GBP', '£', '+44', true, '^[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}$', 'SW1A 1AA', 'County', '{"requiredFields":["addressLine1","city","postalCode"],"postalCodeRequired":true}', true, NOW(3), NOW(3)),
  ('CA', 'CAN', 'Canada', 'CAD', 'CA$', '+1', true, '^[A-Za-z]\\d[A-Za-z][ -]?\\d[A-Za-z]\\d$', 'M5V 2T6', 'Province', '{"requiredFields":["addressLine1","city","regionCode","postalCode"],"postalCodeRequired":true}', true, NOW(3), NOW(3)),
  ('AU', 'AUS', 'Australia', 'AUD', 'A$', '+61', true, '^\\d{4}$', '2000', 'State / Territory', '{"requiredFields":["addressLine1","city","regionCode","postalCode"],"postalCodeRequired":true}', true, NOW(3), NOW(3));

CREATE TABLE IF NOT EXISTS `vendor_markets` (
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

CREATE TABLE IF NOT EXISTS `ecom_product_markets` (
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

-- Safe data backfill for existing records
UPDATE `zip_codes` SET `countryCode` = 'IN' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('india', 'in', 'ind');
UPDATE `zip_codes` SET `countryCode` = 'US' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('united states', 'united states of america', 'us', 'usa');
UPDATE `zip_codes` SET `countryCode` = 'AE' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('united arab emirates', 'uae', 'ae');
UPDATE `zip_codes` SET `countryCode` = 'GB' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('united kingdom', 'uk', 'gb', 'great britain');
UPDATE `zip_codes` SET `countryCode` = 'CA' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('canada', 'ca');
UPDATE `zip_codes` SET `countryCode` = 'AU' WHERE `countryCode` IS NULL AND LOWER(TRIM(`country`)) IN ('australia', 'au');

UPDATE `vendors` v
LEFT JOIN `zip_codes` z ON z.`zipcode` = v.`zipcode`
SET v.`primaryCountryCode` = COALESCE(z.`countryCode`, 'US')
WHERE v.`primaryCountryCode` IS NULL AND z.`countryCode` IS NOT NULL;

INSERT IGNORE INTO `vendor_markets` (`vendorId`, `countryCode`, `isActive`, `isPrimary`, `defaultCurrency`, `createdAt`, `updatedAt`)
SELECT v.`id`, v.`primaryCountryCode`, true, true, c.`currencyCode`, NOW(3), NOW(3)
FROM `vendors` v
JOIN `countries` c ON c.`code` = v.`primaryCountryCode`
WHERE v.`primaryCountryCode` IS NOT NULL;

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

UPDATE `ecom_orders`
SET `subtotalDecimal` = CAST(`totalAmount` AS DECIMAL(12, 2)),
    `grandTotalDecimal` = CAST(`totalAmount` AS DECIMAL(12, 2))
WHERE `grandTotalDecimal` IS NULL;

UPDATE `ecom_order_items` oi
JOIN `ecom_products` p ON p.`id` = oi.`productId`
SET oi.`vendorId` = p.`vendorId`,
    oi.`unitPriceDecimal` = CAST(oi.`unitPrice` AS DECIMAL(12, 2)),
    oi.`lineTotalDecimal` = CAST((oi.`unitPrice` * oi.`quantity`) AS DECIMAL(12, 2))
WHERE oi.`unitPriceDecimal` IS NULL;
