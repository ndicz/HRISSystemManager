ALTER TABLE "MbpRequest"
  ADD COLUMN "reqNo" TEXT,
  ADD COLUMN "projectTitle" TEXT,
  ADD COLUMN "toDept" TEXT,
  ADD COLUMN "division" TEXT,
  ADD COLUMN "buildingName" TEXT,
  ADD COLUMN "stockQty" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "MbpRequest_reqNo_idx" ON "MbpRequest"("reqNo");
