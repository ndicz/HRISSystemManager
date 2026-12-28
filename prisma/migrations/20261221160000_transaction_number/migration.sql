ALTER TABLE "MbpRequest" ADD COLUMN "trxNo" TEXT;
ALTER TABLE "Mbp" ADD COLUMN "trxNo" TEXT;
ALTER TABLE "InvoiceBj" ADD COLUMN "trxNo" TEXT;

CREATE INDEX "MbpRequest_trxNo_idx" ON "MbpRequest"("trxNo");
