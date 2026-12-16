-- Indexes on every projectId foreign key and ProjectMember(userId) for fast
-- tab and pane loads, plus unique invoice numbers.
CREATE INDEX IF NOT EXISTS "WeddingPartyMember_projectId_sortOrder_idx" ON "WeddingPartyMember"("projectId", "sortOrder");
CREATE INDEX IF NOT EXISTS "EventAnnouncement_projectId_sortOrder_idx" ON "EventAnnouncement"("projectId", "sortOrder");
CREATE INDEX IF NOT EXISTS "PlaylistSong_projectId_listType_sortOrder_idx" ON "PlaylistSong"("projectId", "listType", "sortOrder");
CREATE INDEX IF NOT EXISTS "CeremonyMusicEntry_projectId_sortOrder_idx" ON "CeremonyMusicEntry"("projectId", "sortOrder");
CREATE INDEX IF NOT EXISTS "LineDance_projectId_sortOrder_idx" ON "LineDance"("projectId", "sortOrder");
CREATE INDEX IF NOT EXISTS "ItineraryItem_projectId_sortOrder_idx" ON "ItineraryItem"("projectId", "sortOrder");
CREATE INDEX IF NOT EXISTS "ProjectFile_projectId_createdAt_idx" ON "ProjectFile"("projectId", "createdAt");
CREATE INDEX IF NOT EXISTS "Invoice_projectId_number_idx" ON "Invoice"("projectId", "number");
CREATE INDEX IF NOT EXISTS "InvoiceLineItem_invoiceId_sortOrder_idx" ON "InvoiceLineItem"("invoiceId", "sortOrder");
CREATE INDEX IF NOT EXISTS "Milestone_projectId_dueAt_sortOrder_idx" ON "Milestone"("projectId", "dueAt", "sortOrder");
CREATE INDEX IF NOT EXISTS "Message_projectId_createdAt_idx" ON "Message"("projectId", "createdAt");
CREATE INDEX IF NOT EXISTS "ProjectMember_userId_idx" ON "ProjectMember"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_number_key" ON "Invoice"("number");
