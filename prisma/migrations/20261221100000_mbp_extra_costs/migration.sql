-- Biaya lain-lain as a list of named amounts on the MBP (instead of per
-- item), and DLL now defaults to 0%.
ALTER TABLE "Mbp" ADD COLUMN "extraCosts" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "Mbp" ALTER COLUMN "dllPercent" SET DEFAULT 0;
