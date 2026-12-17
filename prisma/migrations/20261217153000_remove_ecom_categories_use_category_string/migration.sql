-- Replace EcomCategory foreign key on EcomProduct with a plain category string column

-- 1. Add nullable category string column
ALTER TABLE `ecom_products` ADD COLUMN `category` VARCHAR(191) NULL;

-- 2. Backfill existing category names before dropping the relation
UPDATE `ecom_products` p
INNER JOIN `ecom_categories` c ON p.`categoryId` = c.`id`
SET p.`category` = c.`name`
WHERE p.`category` IS NULL;

-- 3. Drop foreign key constraint, old index, and categoryId column
ALTER TABLE `ecom_products` DROP FOREIGN KEY `ecom_products_categoryId_fkey`;
DROP INDEX `ecom_products_categoryId_idx` ON `ecom_products`;
ALTER TABLE `ecom_products` DROP COLUMN `categoryId`;

-- 4. Index the new category column for filtering
CREATE INDEX `ecom_products_category_idx` ON `ecom_products`(`category`);

-- 5. Remove the ecom_categories table
DROP TABLE `ecom_categories`;
