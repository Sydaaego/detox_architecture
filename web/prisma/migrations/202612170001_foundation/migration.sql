CREATE TABLE "Outbox" (
  "id" UUID PRIMARY KEY,
  "topic" VARCHAR(60) NOT NULL,
  "entityId" UUID NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dispatchedAt" TIMESTAMPTZ(3)
);
CREATE UNIQUE INDEX "Outbox_topic_entityId_revision_key" ON "Outbox"("topic","entityId","revision");
CREATE INDEX "Outbox_dispatchedAt_createdAt_idx" ON "Outbox"("dispatchedAt","createdAt");
