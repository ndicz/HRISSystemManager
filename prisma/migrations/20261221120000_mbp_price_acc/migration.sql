-- When Marketing ACC'd the harga penawaran. A penawaran can't be printed
-- (or marked berhasil) before that. Existing documents that already went
-- past draft, or already carry a price, count as ACC'd.
ALTER TABLE "Mbp" ADD COLUMN "priceAccAt" TIMESTAMP(3);
UPDATE "Mbp" SET "priceAccAt" = "createdAt"
WHERE "status" <> 'draft'
   OR EXISTS (SELECT 1 FROM "MbpItem" i WHERE i."mbpId" = "Mbp"."id" AND i."price" > 0);
