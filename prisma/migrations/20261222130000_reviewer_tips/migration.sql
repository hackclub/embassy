-- CreateTable
CREATE TABLE "ReviewerTip" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "amount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewerTip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReviewerTip_userId_idx" ON "ReviewerTip"("userId");

-- CreateIndex
CREATE INDEX "ReviewerTip_createdAt_idx" ON "ReviewerTip"("createdAt");

-- AddForeignKey
ALTER TABLE "ReviewerTip" ADD CONSTRAINT "ReviewerTip_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ReviewerTip" ADD CONSTRAINT "ReviewerTip_amount_check" CHECK ("amount" > 0);
