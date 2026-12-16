-- Recovery script for databases where migration 20261216000000_multinational_ecommerce
-- stopped at Query 37 (ecom_shipping_rate_rules identifier > 64 chars).
-- Queries 1-36 already succeeded on the database; run this script to complete Queries 37+,
-- then run: npx prisma migrate resolve --applied 20261216000000_multinational_ecommerce

CREATE TABLE IF NOT EXISTS `ecom_shipping_rate_rules` (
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

CREATE TABLE IF NOT EXISTS `ecom_vendor_orders` (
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

CREATE TABLE IF NOT EXISTS `ecom_shipments` (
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

CREATE TABLE IF NOT EXISTS `ecom_shipment_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shipmentId` INTEGER NOT NULL,
    `orderItemId` INTEGER NOT NULL,
    `quantity` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ecom_shipment_items_orderItemId_idx`(`orderItemId`),
    UNIQUE INDEX `ecom_shipment_items_shipmentId_orderItemId_key`(`shipmentId`, `orderItemId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ecom_shipment_tracking_events` (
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

-- 7. Safe data backfill for existing records
UPDATE `vendors` v
LEFT JOIN `zip_codes` z ON z.`zipcode` = v.`zipcode`
SET v.`primaryCountryCode` = COALESCE(z.`countryCode`, 'US')
WHERE v.`primaryCountryCode` IS NULL AND z.`countryCode` IS NOT NULL;

INSERT IGNORE INTO `vendor_markets` (`vendorId`, `countryCode`, `isActive`, `isPrimary`, `defaultCurrency`, `createdAt`, `updatedAt`)
SELECT v.`id`, v.`primaryCountryCode`, true, true, c.`currencyCode`, NOW(3), NOW(3)
FROM `vendors` v
JOIN `countries` c ON c.`code` = v.`primaryCountryCode`
WHERE v.`primaryCountryCode` IS NOT NULL;

INSERT IGNORE INTO `vendor_warehouses` (`vendorId`, `name`, `code`, `countryCode`, `postalCode`, `addressLine1`, `isDefault`, `isActive`, `createdAt`, `updatedAt`)
SELECT v.`id`, LEFT(CONCAT(v.`storeName`, ' Default Warehouse'), 191), 'DEFAULT', v.`primaryCountryCode`, v.`zipcode`, LEFT(COALESCE(v.`address`, v.`zipcode`), 191), true, true, NOW(3), NOW(3)
FROM `vendors` v
WHERE v.`primaryCountryCode` IS NOT NULL;

INSERT INTO `vendor_delivery_zones` (`vendorId`, `countryCode`, `coverageLevel`, `isActive`, `priority`, `createdAt`, `updatedAt`)
SELECT v.`id`, v.`primaryCountryCode`, 'COUNTRY', true, 0, NOW(3), NOW(3)
FROM `vendors` v
WHERE v.`primaryCountryCode` IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM `vendor_delivery_zones` dz WHERE dz.`vendorId` = v.`id`
  );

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
