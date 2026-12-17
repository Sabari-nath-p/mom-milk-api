-- ============================================================================
-- Safe, idempotent MySQL rewind script to restore database schema & Prisma
-- migration state back to commit 088a9ace (20261214160000_add_banners_table).
--
-- Handles partial or full applications of:
--   - 20261216000000_multinational_ecommerce
--   - 20261217130000_ecom_product_category_string
--   - 20261217143000_drop_ecom_categories
--
-- Preserves existing users, vendors, products, variants, images, orders,
-- cart items, reviews, notifications, marketplace listings, and banners.
-- ============================================================================

SET @OLD_FOREIGN_KEY_CHECKS = @@FOREIGN_KEY_CHECKS;
SET FOREIGN_KEY_CHECKS = 0;

-- ── 1. Drop foreign keys on retained tables referencing newer tables ─────────

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_order_items' AND CONSTRAINT_NAME = 'ecom_order_items_vendorOrderId_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'ALTER TABLE `ecom_order_items` DROP FOREIGN KEY `ecom_order_items_vendorOrderId_fkey`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND CONSTRAINT_NAME = 'ecom_products_shippingProfileId_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'ALTER TABLE `ecom_products` DROP FOREIGN KEY `ecom_products_shippingProfileId_fkey`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND CONSTRAINT_NAME = 'ecom_products_originCountryCode_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'ALTER TABLE `ecom_products` DROP FOREIGN KEY `ecom_products_originCountryCode_fkey`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'vendors' AND CONSTRAINT_NAME = 'vendors_primaryCountryCode_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'ALTER TABLE `vendors` DROP FOREIGN KEY `vendors_primaryCountryCode_fkey`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND CONSTRAINT_NAME = 'zip_codes_countryCode_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'ALTER TABLE `zip_codes` DROP FOREIGN KEY `zip_codes_countryCode_fkey`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND CONSTRAINT_NAME = 'zip_codes_adminDivisionId_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'ALTER TABLE `zip_codes` DROP FOREIGN KEY `zip_codes_adminDivisionId_fkey`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND CONSTRAINT_NAME = 'zip_codes_cityId_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'ALTER TABLE `zip_codes` DROP FOREIGN KEY `zip_codes_cityId_fkey`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── 2. Drop newer multinational/shipping/fulfilment tables ───────────────────

DROP TABLE IF EXISTS `ecom_shipment_tracking_events`;
DROP TABLE IF EXISTS `ecom_shipment_items`;
DROP TABLE IF EXISTS `ecom_shipments`;
DROP TABLE IF EXISTS `ecom_vendor_orders`;
DROP TABLE IF EXISTS `ecom_shipping_rate_rules`;
DROP TABLE IF EXISTS `ecom_shipping_methods`;
DROP TABLE IF EXISTS `ecom_product_restrictions`;
DROP TABLE IF EXISTS `ecom_product_inventories`;
DROP TABLE IF EXISTS `ecom_product_markets`;
DROP TABLE IF EXISTS `ecom_shipping_profiles`;
DROP TABLE IF EXISTS `vendor_delivery_exclusions`;
DROP TABLE IF EXISTS `vendor_delivery_zones`;
DROP TABLE IF EXISTS `vendor_warehouses`;
DROP TABLE IF EXISTS `vendor_markets`;
DROP TABLE IF EXISTS `cities`;
DROP TABLE IF EXISTS `admin_divisions`;
DROP TABLE IF EXISTS `countries`;

-- ── 3. Restore ecom_categories and ecom_products.categoryId if changed ───────

CREATE TABLE IF NOT EXISTS `ecom_categories` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(191) NOT NULL,
    `description` VARCHAR(191) NULL,
    `imageUrl` VARCHAR(191) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ecom_categories_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

SET @sql = (SELECT IF(NOT EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'categoryId'), 'ALTER TABLE `ecom_products` ADD COLUMN `categoryId` INTEGER NULL AFTER `vendorId`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- If ecom_products.category string column exists, migrate values back into ecom_categories & categoryId
SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'category'), 'INSERT IGNORE INTO `ecom_categories` (`name`, `isActive`, `sortOrder`, `createdAt`, `updatedAt`) SELECT DISTINCT TRIM(`category`), true, 0, NOW(3), NOW(3) FROM `ecom_products` WHERE `category` IS NOT NULL AND CHAR_LENGTH(TRIM(`category`)) > 0', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'category'), 'UPDATE `ecom_products` p INNER JOIN `ecom_categories` c ON c.`name` = TRIM(p.`category`) SET p.`categoryId` = c.`id` WHERE p.`categoryId` IS NULL AND p.`category` IS NOT NULL AND CHAR_LENGTH(TRIM(p.`category`)) > 0', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND INDEX_NAME = 'ecom_products_category_idx'), 'DROP INDEX `ecom_products_category_idx` ON `ecom_products`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'category'), 'ALTER TABLE `ecom_products` DROP COLUMN `category`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(NOT EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND INDEX_NAME = 'ecom_products_categoryId_idx'), 'CREATE INDEX `ecom_products_categoryId_idx` ON `ecom_products`(`categoryId`)', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(NOT EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND CONSTRAINT_NAME = 'ecom_products_categoryId_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'ALTER TABLE `ecom_products` ADD CONSTRAINT `ecom_products_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `ecom_categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── 4. Revert ecom_products extra columns & indexes ──────────────────────────

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND INDEX_NAME = 'ecom_products_isActive_approvalStatus_idx'), 'DROP INDEX `ecom_products_isActive_approvalStatus_idx` ON `ecom_products`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND INDEX_NAME = 'ecom_products_shippingProfileId_idx'), 'DROP INDEX `ecom_products_shippingProfileId_idx` ON `ecom_products`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'shippingProfileId'), 'ALTER TABLE `ecom_products` DROP COLUMN `shippingProfileId`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'originCountryCode'), 'ALTER TABLE `ecom_products` DROP COLUMN `originCountryCode`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'brand'), 'ALTER TABLE `ecom_products` DROP COLUMN `brand`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'sku'), 'ALTER TABLE `ecom_products` DROP COLUMN `sku`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'approvalStatus'), 'ALTER TABLE `ecom_products` DROP COLUMN `approvalStatus`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'weightKg'), 'ALTER TABLE `ecom_products` DROP COLUMN `weightKg`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'lengthCm'), 'ALTER TABLE `ecom_products` DROP COLUMN `lengthCm`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'widthCm'), 'ALTER TABLE `ecom_products` DROP COLUMN `widthCm`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'heightCm'), 'ALTER TABLE `ecom_products` DROP COLUMN `heightCm`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'isFragile'), 'ALTER TABLE `ecom_products` DROP COLUMN `isFragile`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'isOversized'), 'ALTER TABLE `ecom_products` DROP COLUMN `isOversized`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND COLUMN_NAME = 'isRestricted'), 'ALTER TABLE `ecom_products` DROP COLUMN `isRestricted`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(NOT EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_products' AND INDEX_NAME = 'ecom_products_isActive_idx'), 'CREATE INDEX `ecom_products_isActive_idx` ON `ecom_products`(`isActive`)', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── 5. Revert ecom_product_variants, vendors, ecom_carts, ecom_orders, ecom_order_items ─

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_product_variants' AND COLUMN_NAME = 'weightKg'), 'ALTER TABLE `ecom_product_variants` DROP COLUMN `weightKg`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_product_variants' AND COLUMN_NAME = 'lengthCm'), 'ALTER TABLE `ecom_product_variants` DROP COLUMN `lengthCm`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_product_variants' AND COLUMN_NAME = 'widthCm'), 'ALTER TABLE `ecom_product_variants` DROP COLUMN `widthCm`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_product_variants' AND COLUMN_NAME = 'heightCm'), 'ALTER TABLE `ecom_product_variants` DROP COLUMN `heightCm`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vendors' AND INDEX_NAME = 'vendors_primaryCountryCode_idx'), 'DROP INDEX `vendors_primaryCountryCode_idx` ON `vendors`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vendors' AND INDEX_NAME = 'vendors_isActive_approvalStatus_idx'), 'DROP INDEX `vendors_isActive_approvalStatus_idx` ON `vendors`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vendors' AND COLUMN_NAME = 'addressLine2'), 'ALTER TABLE `vendors` DROP COLUMN `addressLine2`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vendors' AND COLUMN_NAME = 'cityName'), 'ALTER TABLE `vendors` DROP COLUMN `cityName`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vendors' AND COLUMN_NAME = 'regionCode'), 'ALTER TABLE `vendors` DROP COLUMN `regionCode`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vendors' AND COLUMN_NAME = 'primaryCountryCode'), 'ALTER TABLE `vendors` DROP COLUMN `primaryCountryCode`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vendors' AND COLUMN_NAME = 'approvalStatus'), 'ALTER TABLE `vendors` DROP COLUMN `approvalStatus`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_carts' AND COLUMN_NAME = 'countryCode'), 'ALTER TABLE `ecom_carts` DROP COLUMN `countryCode`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_carts' AND COLUMN_NAME = 'regionCode'), 'ALTER TABLE `ecom_carts` DROP COLUMN `regionCode`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_carts' AND COLUMN_NAME = 'cityName'), 'ALTER TABLE `ecom_carts` DROP COLUMN `cityName`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_carts' AND COLUMN_NAME = 'postalCode'), 'ALTER TABLE `ecom_carts` DROP COLUMN `postalCode`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_orders' AND INDEX_NAME = 'ecom_orders_shippingCountryCode_idx'), 'DROP INDEX `ecom_orders_shippingCountryCode_idx` ON `ecom_orders`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_orders' AND COLUMN_NAME = 'currency'), 'ALTER TABLE `ecom_orders` DROP COLUMN `currency`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_orders' AND COLUMN_NAME = 'subtotalDecimal'), 'ALTER TABLE `ecom_orders` DROP COLUMN `subtotalDecimal`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_orders' AND COLUMN_NAME = 'shippingTotalDecimal'), 'ALTER TABLE `ecom_orders` DROP COLUMN `shippingTotalDecimal`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_orders' AND COLUMN_NAME = 'customsDutyTotalDecimal'), 'ALTER TABLE `ecom_orders` DROP COLUMN `customsDutyTotalDecimal`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_orders' AND COLUMN_NAME = 'grandTotalDecimal'), 'ALTER TABLE `ecom_orders` DROP COLUMN `grandTotalDecimal`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_orders' AND COLUMN_NAME = 'deliveryEligibilitySnapshot'), 'ALTER TABLE `ecom_orders` DROP COLUMN `deliveryEligibilitySnapshot`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_orders' AND COLUMN_NAME = 'shippingAddressLine2'), 'ALTER TABLE `ecom_orders` DROP COLUMN `shippingAddressLine2`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_orders' AND COLUMN_NAME = 'shippingCity'), 'ALTER TABLE `ecom_orders` DROP COLUMN `shippingCity`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_orders' AND COLUMN_NAME = 'shippingRegionCode'), 'ALTER TABLE `ecom_orders` DROP COLUMN `shippingRegionCode`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_orders' AND COLUMN_NAME = 'shippingCountryCode'), 'ALTER TABLE `ecom_orders` DROP COLUMN `shippingCountryCode`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_order_items' AND INDEX_NAME = 'ecom_order_items_vendorOrderId_idx'), 'DROP INDEX `ecom_order_items_vendorOrderId_idx` ON `ecom_order_items`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_order_items' AND COLUMN_NAME = 'vendorOrderId'), 'ALTER TABLE `ecom_order_items` DROP COLUMN `vendorOrderId`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_order_items' AND COLUMN_NAME = 'vendorId'), 'ALTER TABLE `ecom_order_items` DROP COLUMN `vendorId`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_order_items' AND COLUMN_NAME = 'warehouseId'), 'ALTER TABLE `ecom_order_items` DROP COLUMN `warehouseId`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_order_items' AND COLUMN_NAME = 'currency'), 'ALTER TABLE `ecom_order_items` DROP COLUMN `currency`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_order_items' AND COLUMN_NAME = 'unitPriceDecimal'), 'ALTER TABLE `ecom_order_items` DROP COLUMN `unitPriceDecimal`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecom_order_items' AND COLUMN_NAME = 'lineTotalDecimal'), 'ALTER TABLE `ecom_order_items` DROP COLUMN `lineTotalDecimal`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── 6. Revert zip_codes to original single-unique-zipcode structure ──────────

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND INDEX_NAME = 'zip_codes_country_zipcode_key'), 'DROP INDEX `zip_codes_country_zipcode_key` ON `zip_codes`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND INDEX_NAME = 'zip_codes_zipcode_idx'), 'DROP INDEX `zip_codes_zipcode_idx` ON `zip_codes`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND INDEX_NAME = 'zip_codes_countryCode_zipcode_idx'), 'DROP INDEX `zip_codes_countryCode_zipcode_idx` ON `zip_codes`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND COLUMN_NAME = 'countryCode'), 'ALTER TABLE `zip_codes` DROP COLUMN `countryCode`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND COLUMN_NAME = 'adminDivisionId'), 'ALTER TABLE `zip_codes` DROP COLUMN `adminDivisionId`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND COLUMN_NAME = 'cityId'), 'ALTER TABLE `zip_codes` DROP COLUMN `cityId`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND COLUMN_NAME = 'regionCode'), 'ALTER TABLE `zip_codes` DROP COLUMN `regionCode`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND COLUMN_NAME = 'isRemoteArea'), 'ALTER TABLE `zip_codes` DROP COLUMN `isRemoteArea`', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

DELETE z1 FROM `zip_codes` z1
INNER JOIN `zip_codes` z2
  ON z1.`zipcode` = z2.`zipcode` AND z1.`id` > z2.`id`;

SET @sql = (SELECT IF(NOT EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zip_codes' AND INDEX_NAME = 'zip_codes_zipcode_key'), 'CREATE UNIQUE INDEX `zip_codes_zipcode_key` ON `zip_codes`(`zipcode`)', 'SELECT 1'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── 7. Remove post-20261214160000 rows from Prisma migrations history ─────────

DELETE FROM `_prisma_migrations`
WHERE `migration_name` > '20261214160000_add_banners_table';

SET FOREIGN_KEY_CHECKS = @OLD_FOREIGN_KEY_CHECKS;
