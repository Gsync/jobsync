-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isAdmin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "recoveryKeyCreatedAt" TIMESTAMP(3),
ADD COLUMN     "recoveryKeyHash" TEXT,
ADD COLUMN     "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "InstanceSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "registrationEnabled" BOOLEAN NOT NULL DEFAULT false,
    "setupCompletedAt" TIMESTAMP(3),
    "setupSecretHash" TEXT,
    "setupSecretExpiresAt" TIMESTAMP(3),

    CONSTRAINT "InstanceSettings_pkey" PRIMARY KEY ("id")
);

INSERT INTO "InstanceSettings" ("id", "registrationEnabled", "setupCompletedAt")
SELECT 1, false, CASE WHEN EXISTS (SELECT 1 FROM "User") THEN CURRENT_TIMESTAMP ELSE NULL END;
