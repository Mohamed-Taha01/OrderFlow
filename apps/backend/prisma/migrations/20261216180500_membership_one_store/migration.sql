-- Week 2, research.md R5: one store per account in the pilot (FR-012, FR-018).
-- Written from `prisma migrate diff`; `migrate dev` asks an interactive question for a new unique index.
-- CreateIndex
CREATE UNIQUE INDEX "store_memberships_user_id_key" ON "store_memberships"("user_id");

