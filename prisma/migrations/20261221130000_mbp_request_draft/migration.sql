-- A requisition can be saved as a draft first (status "draft", no reqNo
-- yet); its rows share a draftKey until it's submitted.
ALTER TABLE "MbpRequest" ADD COLUMN "draftKey" TEXT;
CREATE INDEX "MbpRequest_draftKey_idx" ON "MbpRequest"("draftKey");
