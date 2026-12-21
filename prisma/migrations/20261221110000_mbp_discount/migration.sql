-- Diskon on the budgeting plan, under the tax: a percent or a fixed amount.
ALTER TABLE "Mbp" ADD COLUMN "discountKind" TEXT NOT NULL DEFAULT 'percent';
ALTER TABLE "Mbp" ADD COLUMN "discountValue" DOUBLE PRECISION NOT NULL DEFAULT 0;
