-- Which company a penawaran goes out under (set at its first ACC, then
-- fixed); MBPs saved as a draft (no number yet, not in Penawaran); and the
-- request each MBP item came from, so a draft can be continued.
ALTER TABLE "Mbp" ADD COLUMN "companyKey" TEXT;
ALTER TABLE "Mbp" ADD COLUMN "isDraft" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MbpItem" ADD COLUMN "sourceRequestId" TEXT;
