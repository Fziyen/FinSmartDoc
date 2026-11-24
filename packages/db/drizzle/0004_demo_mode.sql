CREATE TYPE "public"."usage_kind" AS ENUM('cloud_answer', 'upload');--> statement-breakpoint
CREATE TYPE "public"."usage_status" AS ENUM('reserved', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."user_kind" AS ENUM('member', 'guest');--> statement-breakpoint
ALTER TYPE "public"."auth_event_type" ADD VALUE 'guest_created';--> statement-breakpoint
CREATE TABLE "usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "usage_kind" NOT NULL,
	"status" "usage_status" DEFAULT 'reserved' NOT NULL,
	"user_id" uuid,
	"ip" text,
	"model" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "kind" "user_kind" DEFAULT 'member' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "usage_events" ADD CONSTRAINT "usage_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "usage_events_kind_created_at_idx" ON "usage_events" USING btree ("kind","created_at");--> statement-breakpoint
CREATE INDEX "usage_events_user_id_created_at_idx" ON "usage_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "usage_events_ip_created_at_idx" ON "usage_events" USING btree ("ip","created_at");--> statement-breakpoint
CREATE INDEX "users_expires_at_idx" ON "users" USING btree ("expires_at");