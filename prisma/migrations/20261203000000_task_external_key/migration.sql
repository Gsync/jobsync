-- Fork addition (Tasks API): a per-user external key so scripts can upsert tasks.
ALTER TABLE "Task" ADD COLUMN "externalKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Task_userId_externalKey_key" ON "Task"("userId", "externalKey");
