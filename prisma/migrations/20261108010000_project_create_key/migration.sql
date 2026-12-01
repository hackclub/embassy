-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "createKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Project_userId_createKey_key" ON "Project"("userId", "createKey");
