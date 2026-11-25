ALTER TYPE "public"."unit_kind" ADD VALUE 'sheet';--> statement-breakpoint
ALTER TABLE "document_units" DROP CONSTRAINT "document_units_kind_location_ck";--> statement-breakpoint
ALTER TABLE "chunks" ADD COLUMN "sheet_name" text;--> statement-breakpoint
ALTER TABLE "chunks" ADD COLUMN "row_start" integer;--> statement-breakpoint
ALTER TABLE "chunks" ADD COLUMN "row_end" integer;--> statement-breakpoint
ALTER TABLE "document_units" ADD COLUMN "sheet_name" text;--> statement-breakpoint
ALTER TABLE "document_units" ADD COLUMN "sheet_columns" text[];--> statement-breakpoint
ALTER TABLE "document_units" ADD COLUMN "row_numbers" integer[];--> statement-breakpoint
ALTER TABLE "document_units" ADD COLUMN "sheet_cells" jsonb;--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_rows_ck" CHECK ("chunks"."row_start" IS NULL OR "chunks"."row_end" >= "chunks"."row_start");--> statement-breakpoint
ALTER TABLE "document_units" ADD CONSTRAINT "document_units_kind_location_ck" CHECK (("document_units"."kind"::text = 'page' AND "document_units"."page_number" IS NOT NULL) OR ("document_units"."kind"::text = 'section' AND "document_units"."page_number" IS NULL) OR ("document_units"."kind"::text = 'sheet' AND "document_units"."page_number" IS NULL AND "document_units"."row_numbers" IS NOT NULL));