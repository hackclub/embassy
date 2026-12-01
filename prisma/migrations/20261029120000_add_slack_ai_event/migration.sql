CREATE TABLE "SlackAiEvent" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SlackAiEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SlackAiEvent_createdAt_idx" ON "SlackAiEvent"("createdAt");
