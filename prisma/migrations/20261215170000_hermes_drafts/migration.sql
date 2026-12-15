ALTER TABLE "Proxy" ADD COLUMN "reminderName" TEXT;
CREATE TABLE "HermesProxyDraft" (
  "id" UUID NOT NULL PRIMARY KEY,
  "reminderName" TEXT NOT NULL,
  "renewalDate" DATE,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
