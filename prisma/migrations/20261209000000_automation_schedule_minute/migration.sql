-- Fork addition: 20-minute run-time slots. Existing automations keep running on the hour.
ALTER TABLE "Automation" ADD COLUMN "scheduleMinute" INTEGER NOT NULL DEFAULT 0;
