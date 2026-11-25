ALTER TABLE "chunks" DROP CONSTRAINT "chunks_language_ck";--> statement-breakpoint
ALTER TABLE "chunks" DROP CONSTRAINT "chunks_ts_config_ck";--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_language_ck" CHECK ("chunks"."language" IN ('fi', 'en', 'sv', 'other'));--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_ts_config_ck" CHECK ("chunks"."ts_config" IN ('finnish'::regconfig, 'english'::regconfig, 'swedish'::regconfig, 'simple'::regconfig));