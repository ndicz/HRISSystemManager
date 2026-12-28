ALTER TABLE "MbpRequest" ADD COLUMN "clientId" TEXT;
ALTER TABLE "MbpRequest" ADD COLUMN "clientName" TEXT;

ALTER TABLE "MbpRequest" ADD CONSTRAINT "MbpRequest_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
