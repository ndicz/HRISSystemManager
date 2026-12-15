-- MBP as a budgeting plan sheet: ongkir, DLL %, source request number, and
-- per-item spesifikasi / satuan / biaya lain-lain.
ALTER TABLE "Mbp" ADD COLUMN "ongkir" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Mbp" ADD COLUMN "dllPercent" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "Mbp" ADD COLUMN "reqNo" TEXT;
ALTER TABLE "MbpItem" ADD COLUMN "spec" TEXT;
ALTER TABLE "MbpItem" ADD COLUMN "unit" TEXT;
ALTER TABLE "MbpItem" ADD COLUMN "otherCost" INTEGER NOT NULL DEFAULT 0;
