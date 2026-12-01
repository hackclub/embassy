-- AlterTable
ALTER TABLE "SlackChannelPost" ADD COLUMN     "blocks" JSONB;

-- AlterTable
ALTER TABLE "SlackDirectDm" ADD COLUMN     "blocks" JSONB;
