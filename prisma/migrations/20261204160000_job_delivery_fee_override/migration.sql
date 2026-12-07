-- Per-order delivery fee override (CAD, per delivery drop). Null = shop flat fee.
ALTER TABLE "Job" ADD COLUMN IF NOT EXISTS "deliveryFeeOverride" DECIMAL(10,2);
