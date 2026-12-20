-- The operator can create an ordinary user while setup is still pending.
UPDATE "User"
SET "isAdmin" = TRUE
WHERE "isAdmin" = FALSE
  AND (SELECT COUNT(*) FROM "User") = 1
  AND EXISTS (
    SELECT 1 FROM "InstanceSettings"
    WHERE "id" = 1 AND "setupCompletedAt" IS NOT NULL
  );
