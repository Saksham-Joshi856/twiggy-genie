BEGIN;

CREATE TYPE "TokenKind" AS ENUM ('WEB', 'EVALUATION', 'PERSONAL');
ALTER TABLE "AccessToken" ADD COLUMN "kind" "TokenKind", ADD COLUMN "label" VARCHAR(40);

-- Before personal tokens, each account type issued exactly one kind of credential.
UPDATE "AccessToken" AS t
SET "kind" = CASE u."accountType"
    WHEN 'REGISTERED' THEN 'WEB'::"TokenKind"
    WHEN 'EVALUATION' THEN 'EVALUATION'::"TokenKind"
END
FROM "User" AS u
WHERE t."userId" = u."id";

ALTER TABLE "AccessToken" ALTER COLUMN "kind" SET NOT NULL;

COMMIT;
