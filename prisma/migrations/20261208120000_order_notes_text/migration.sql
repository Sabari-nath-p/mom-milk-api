-- AlterTable: notes holds a JSON blob (customer notes + tracking history),
-- which does not fit in the default VARCHAR(191).
ALTER TABLE `ecom_orders` MODIFY `notes` TEXT NULL;
