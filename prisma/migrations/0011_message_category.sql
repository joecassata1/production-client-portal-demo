-- Fixed message category enum ("GENERAL" | "MUSIC" | "TIMELINE" | "BILLING" | "LOGISTICS").
ALTER TABLE "Message" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'GENERAL';
CREATE INDEX IF NOT EXISTS "Message_projectId_category_idx" ON "Message"("projectId", "category");
