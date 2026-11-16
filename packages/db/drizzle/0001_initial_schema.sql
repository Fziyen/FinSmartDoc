CREATE TYPE "public"."document_status" AS ENUM('queued', 'processing', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."ingestion_run_status" AS ENUM('running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."unit_kind" AS ENUM('page', 'section');--> statement-breakpoint
CREATE TABLE "chunk_embeddings" (
	"chunk_id" uuid NOT NULL,
	"model" text NOT NULL,
	"embedding" vector(1024) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chunk_embeddings_chunk_id_model_pk" PRIMARY KEY("chunk_id","model")
);
--> statement-breakpoint
CREATE TABLE "chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"chunk_index" integer NOT NULL,
	"page_number" integer,
	"section_heading" text,
	"paragraph_start" integer,
	"paragraph_end" integer,
	"char_start" integer NOT NULL,
	"char_end" integer NOT NULL,
	"language" text NOT NULL,
	"ts_config" "regconfig" NOT NULL,
	"content" text NOT NULL,
	"token_estimate" integer NOT NULL,
	"content_tsv" "tsvector" GENERATED ALWAYS AS (to_tsvector(ts_config, content)) STORED NOT NULL,
	CONSTRAINT "chunks_offsets_ck" CHECK ("chunks"."char_start" >= 0 AND "chunks"."char_end" > "chunks"."char_start"),
	CONSTRAINT "chunks_language_ck" CHECK ("chunks"."language" IN ('fi', 'en', 'other')),
	CONSTRAINT "chunks_ts_config_ck" CHECK ("chunks"."ts_config" IN ('finnish'::regconfig, 'english'::regconfig, 'simple'::regconfig))
);
--> statement-breakpoint
CREATE TABLE "document_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"kind" "unit_kind" NOT NULL,
	"ordinal" integer NOT NULL,
	"page_number" integer,
	"heading_path" text[],
	"text" text NOT NULL,
	"paragraph_offsets" integer[],
	CONSTRAINT "document_units_kind_location_ck" CHECK (("document_units"."kind" = 'page' AND "document_units"."page_number" IS NOT NULL) OR ("document_units"."kind" = 'section' AND "document_units"."page_number" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"acl_principals" text[] DEFAULT '{}'::text[] NOT NULL,
	"title" text NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"status" "document_status" DEFAULT 'queued' NOT NULL,
	"error" text,
	"language" text,
	"page_count" integer,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ingestion_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"status" "ingestion_run_status" DEFAULT 'running' NOT NULL,
	"parse_ms" integer,
	"chunk_ms" integer,
	"embed_ms" integer,
	"total_ms" integer,
	"unit_count" integer,
	"chunk_count" integer,
	"embedding_model" text,
	"embedding_tokens" integer,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "query_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"question" text NOT NULL,
	"query_language" text,
	"top_k" integer NOT NULL,
	"embedding_model" text NOT NULL,
	"llm_model" text,
	"embed_ms" integer,
	"retrieve_ms" integer,
	"generate_ms" integer,
	"total_ms" integer,
	"embedding_tokens" integer,
	"input_tokens" integer,
	"output_tokens" integer,
	"cache_read_tokens" integer,
	"retrieved" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"answer" text,
	"citations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"abstained" boolean DEFAULT false NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chunk_embeddings" ADD CONSTRAINT "chunk_embeddings_chunk_id_chunks_id_fk" FOREIGN KEY ("chunk_id") REFERENCES "public"."chunks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_unit_id_document_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."document_units"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_units" ADD CONSTRAINT "document_units_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingestion_runs" ADD CONSTRAINT "ingestion_runs_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chunk_embeddings_embedding_hnsw_idx" ON "chunk_embeddings" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "chunks_document_id_idx" ON "chunks" USING btree ("document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chunks_document_chunk_index_uq" ON "chunks" USING btree ("document_id","chunk_index");--> statement-breakpoint
CREATE INDEX "chunks_content_tsv_idx" ON "chunks" USING gin ("content_tsv");--> statement-breakpoint
CREATE INDEX "chunks_ts_config_idx" ON "chunks" USING btree ("ts_config");--> statement-breakpoint
CREATE UNIQUE INDEX "document_units_document_ordinal_uq" ON "document_units" USING btree ("document_id","ordinal");--> statement-breakpoint
CREATE INDEX "documents_owner_id_idx" ON "documents" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "documents_acl_principals_idx" ON "documents" USING gin ("acl_principals");--> statement-breakpoint
CREATE UNIQUE INDEX "documents_owner_sha256_uq" ON "documents" USING btree ("owner_id","sha256");--> statement-breakpoint
CREATE INDEX "ingestion_runs_document_id_idx" ON "ingestion_runs" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "query_logs_created_at_idx" ON "query_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "query_logs_user_id_idx" ON "query_logs" USING btree ("user_id");