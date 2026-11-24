ALTER TABLE "query_logs" ADD COLUMN "llm_tier" text;--> statement-breakpoint
ALTER TABLE "query_logs" ADD COLUMN "llm_provider" text;--> statement-breakpoint
ALTER TABLE "query_logs" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
-- Backfill: every existing row was answered (or failed) synchronously.
UPDATE "query_logs" SET "completed_at" = "created_at" WHERE "completed_at" IS NULL;
