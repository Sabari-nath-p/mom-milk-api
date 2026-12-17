-- Remove unused ecom_categories table now that ecom_products.category stores category strings directly.
DROP TABLE IF EXISTS `ecom_categories`;
