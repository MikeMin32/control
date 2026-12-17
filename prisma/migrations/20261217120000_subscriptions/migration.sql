ALTER TABLE "User" ADD COLUMN "privacyMode" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "SubscriptionCategory" AS ENUM ('SERVER', 'DOLPHIN', 'DEVICE', 'DOMAIN', 'GENERIC', 'OTHER', 'PROXY_RECORD');
CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ARCHIVED', 'CANCELLED');

CREATE TABLE "Subscription" (
    "id" UUID NOT NULL,
    "displayName" TEXT NOT NULL,
    "category" "SubscriptionCategory" NOT NULL,
    "provider" TEXT,
    "planName" TEXT,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "expirationDate" DATE,
    "billingCycle" TEXT,
    "price" DECIMAL(10,2),
    "currency" TEXT,
    "notes" TEXT,
    "startsOn" DATE,
    "autoRenew" BOOLEAN,
    "reminderMode" TEXT NOT NULL DEFAULT 'global',
    "archivedAt" TIMESTAMP(3),
    "externalSource" TEXT,
    "hermesItemId" INTEGER,
    "serverId" UUID,
    "dolphinAccountId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Subscription_externalSource_hermesItemId_key" ON "Subscription"("externalSource", "hermesItemId");
CREATE UNIQUE INDEX "Subscription_serverId_key" ON "Subscription"("serverId");
CREATE UNIQUE INDEX "Subscription_dolphinAccountId_key" ON "Subscription"("dolphinAccountId");
CREATE INDEX "Subscription_status_expirationDate_idx" ON "Subscription"("status", "expirationDate");
CREATE INDEX "Subscription_category_idx" ON "Subscription"("category");

ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_dolphinAccountId_fkey" FOREIGN KEY ("dolphinAccountId") REFERENCES "DolphinAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
