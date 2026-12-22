BEGIN;

-- Preserve the signed-in search default. The evaluation contract has no ETA field.
ALTER TABLE "Profile"
    ADD COLUMN "maxDeliveryMinutes" INTEGER,
    ADD CONSTRAINT "Profile_delivery_limit" CHECK ("maxDeliveryMinutes" BETWEEN 1 AND 1440);

UPDATE "Profile" AS p
SET "maxDeliveryMinutes" = 60
FROM "User" AS u
WHERE p."userId" = u."id" AND u."accountType" = 'REGISTERED';

COMMIT;
