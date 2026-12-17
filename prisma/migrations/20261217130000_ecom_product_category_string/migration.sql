-- Replace categoryId foreign key on ecom_products with a plain category string column,
-- preserving any existing category names from ecom_categories.

ALTER TABLE `ecom_products`
  ADD COLUMN `category` VARCHAR(191) NULL AFTER `vendorId`;

UPDATE `ecom_products` p
INNER JOIN `ecom_categories` c ON c.`id` = p.`categoryId`
SET p.`category` = c.`name`
WHERE p.`category` IS NULL AND p.`categoryId` IS NOT NULL;

ALTER TABLE `ecom_products`
  DROP FOREIGN KEY `ecom_products_categoryId_fkey`;

DROP INDEX `ecom_products_categoryId_idx` ON `ecom_products`;

ALTER TABLE `ecom_products`
  DROP COLUMN `categoryId`;

CREATE INDEX `ecom_products_category_idx` ON `ecom_products`(`category`);
