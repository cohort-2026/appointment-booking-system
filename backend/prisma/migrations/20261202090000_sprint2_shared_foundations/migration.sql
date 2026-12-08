BEGIN;
-- CreateEnum
CREATE TYPE "UpgradeRequestStatus" AS ENUM ('OPEN', 'APPROVED', 'DECLINED');

-- AlterEnum
ALTER TYPE "OutboxMessageKind" ADD VALUE 'REVIEW_REQUEST';

-- DropIndex
DROP INDEX "BusinessAvailability_businessId_dayOfWeek_key";

-- AlterTable
ALTER TABLE "SoleProvider" ADD COLUMN     "onboardingCompletedAt" TIMESTAMP(3),
ADD COLUMN     "slug" TEXT,
ADD COLUMN     "slugChangedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Business" ADD COLUMN     "onboardingCompletedAt" TIMESTAMP(3),
ADD COLUMN     "slug" TEXT,
ADD COLUMN     "slugChangedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "BusinessStaff" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "inheritsBusinessHours" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "reviewRequestDueAt" TIMESTAMP(3),
ADD COLUMN     "reviewRequestSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AppointmentEvent" ADD COLUMN     "newStaffId" TEXT,
ADD COLUMN     "oldStaffId" TEXT;

-- CreateTable
CREATE TABLE "TimeOff" (
    "id" TEXT NOT NULL,
    "businessId" TEXT,
    "staffId" TEXT,
    "soleProviderId" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "reason" VARCHAR(500),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimeOff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UpgradeRequest" (
    "id" TEXT NOT NULL,
    "businessId" TEXT,
    "soleProviderId" TEXT,
    "fromPackageId" TEXT NOT NULL,
    "toPackageId" TEXT NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "reviewedByUserId" TEXT,
    "status" "UpgradeRequestStatus" NOT NULL DEFAULT 'OPEN',
    "reason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "UpgradeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientNote" (
    "id" TEXT NOT NULL,
    "businessId" TEXT,
    "soleProviderId" TEXT,
    "customerId" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Review" (
    "id" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" VARCHAR(500),
    "ownerReply" VARCHAR(500),
    "repliedAt" TIMESTAMP(3),
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "hiddenReason" VARCHAR(500),
    "hiddenByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TimeOff_businessId_startsAt_idx" ON "TimeOff"("businessId", "startsAt");

-- CreateIndex
CREATE INDEX "TimeOff_staffId_startsAt_idx" ON "TimeOff"("staffId", "startsAt");

-- CreateIndex
CREATE INDEX "TimeOff_soleProviderId_startsAt_idx" ON "TimeOff"("soleProviderId", "startsAt");

-- CreateIndex
CREATE INDEX "UpgradeRequest_businessId_status_idx" ON "UpgradeRequest"("businessId", "status");

-- CreateIndex
CREATE INDEX "UpgradeRequest_soleProviderId_status_idx" ON "UpgradeRequest"("soleProviderId", "status");

-- CreateIndex
CREATE INDEX "ClientNote_businessId_customerId_createdAt_idx" ON "ClientNote"("businessId", "customerId", "createdAt");

-- CreateIndex
CREATE INDEX "ClientNote_soleProviderId_customerId_createdAt_idx" ON "ClientNote"("soleProviderId", "customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Review_appointmentId_key" ON "Review"("appointmentId");

-- CreateIndex
CREATE INDEX "Review_hidden_createdAt_idx" ON "Review"("hidden", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SoleProvider_slug_key" ON "SoleProvider"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Business_slug_key" ON "Business"("slug");

-- CreateIndex
CREATE INDEX "BusinessAvailability_businessId_dayOfWeek_idx" ON "BusinessAvailability"("businessId", "dayOfWeek");

-- CreateIndex
CREATE INDEX "Appointment_businessId_scheduledStart_idx" ON "Appointment"("businessId", "scheduledStart");

-- CreateIndex
CREATE INDEX "Appointment_businessId_customerId_idx" ON "Appointment"("businessId", "customerId");

-- CreateIndex
CREATE INDEX "Appointment_soleProviderId_customerId_idx" ON "Appointment"("soleProviderId", "customerId");

-- AddForeignKey
ALTER TABLE "TimeOff" ADD CONSTRAINT "TimeOff_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeOff" ADD CONSTRAINT "TimeOff_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "BusinessStaff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeOff" ADD CONSTRAINT "TimeOff_soleProviderId_fkey" FOREIGN KEY ("soleProviderId") REFERENCES "SoleProvider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeOff" ADD CONSTRAINT "TimeOff_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UpgradeRequest" ADD CONSTRAINT "UpgradeRequest_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UpgradeRequest" ADD CONSTRAINT "UpgradeRequest_soleProviderId_fkey" FOREIGN KEY ("soleProviderId") REFERENCES "SoleProvider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UpgradeRequest" ADD CONSTRAINT "UpgradeRequest_fromPackageId_fkey" FOREIGN KEY ("fromPackageId") REFERENCES "Package"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UpgradeRequest" ADD CONSTRAINT "UpgradeRequest_toPackageId_fkey" FOREIGN KEY ("toPackageId") REFERENCES "Package"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UpgradeRequest" ADD CONSTRAINT "UpgradeRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UpgradeRequest" ADD CONSTRAINT "UpgradeRequest_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientNote" ADD CONSTRAINT "ClientNote_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientNote" ADD CONSTRAINT "ClientNote_soleProviderId_fkey" FOREIGN KEY ("soleProviderId") REFERENCES "SoleProvider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientNote" ADD CONSTRAINT "ClientNote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientNote" ADD CONSTRAINT "ClientNote_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_hiddenByUserId_fkey" FOREIGN KEY ("hiddenByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve the previous rule: any explicitly saved staff rows disable inheritance.
UPDATE "BusinessStaff" s SET "inheritsBusinessHours" = false
WHERE EXISTS (SELECT 1 FROM "Availability" a WHERE a."staffId" = s."id");

-- Stable, collision-resistant initial links; generating a link does not consume its one edit.
UPDATE "Business" SET "slug" = COALESCE(NULLIF(trim(both '-' from left(lower(regexp_replace("name", '[^a-zA-Z0-9]+', '-', 'g')), 40)), ''), 'business') || '-' || md5("id") WHERE "slug" IS NULL;
UPDATE "SoleProvider" SET "slug" = COALESCE(NULLIF(trim(both '-' from left(lower(regexp_replace("displayName", '[^a-zA-Z0-9]+', '-', 'g')), 40)), ''), 'provider') || '-' || md5("id") WHERE "slug" IS NULL;

ALTER TABLE "TimeOff" ADD CONSTRAINT "TimeOff_exactly_one_scope" CHECK (num_nonnulls("businessId", "staffId", "soleProviderId") = 1);
ALTER TABLE "TimeOff" ADD CONSTRAINT "TimeOff_valid_interval" CHECK ("endsAt" > "startsAt");
ALTER TABLE "ClientNote" ADD CONSTRAINT "ClientNote_exactly_one_scope" CHECK (num_nonnulls("businessId", "soleProviderId") = 1);
ALTER TABLE "ClientNote" ADD CONSTRAINT "ClientNote_nonempty_body" CHECK (length(trim("body")) > 0);
ALTER TABLE "UpgradeRequest" ADD CONSTRAINT "UpgradeRequest_exactly_one_scope" CHECK (num_nonnulls("businessId", "soleProviderId") = 1);
ALTER TABLE "UpgradeRequest" ADD CONSTRAINT "UpgradeRequest_distinct_packages" CHECK ("fromPackageId" <> "toPackageId");
CREATE UNIQUE INDEX "UpgradeRequest_one_open_business" ON "UpgradeRequest" ("businessId") WHERE "status" = 'OPEN' AND "businessId" IS NOT NULL;
CREATE UNIQUE INDEX "UpgradeRequest_one_open_sole" ON "UpgradeRequest" ("soleProviderId") WHERE "status" = 'OPEN' AND "soleProviderId" IS NOT NULL;
ALTER TABLE "Review" ADD CONSTRAINT "Review_valid_rating" CHECK ("rating" BETWEEN 1 AND 5);

COMMIT;
