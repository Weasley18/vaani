CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TYPE "public"."provider_id" AS ENUM('sarvam', 'whisper');--> statement-breakpoint
CREATE TYPE "public"."revision_kind" AS ENUM('original', 'edit', 'restore');--> statement-breakpoint
CREATE TYPE "public"."segment_kind" AS ENUM('speech', 'gap');--> statement-breakpoint
CREATE TYPE "public"."session_status" AS ENUM('created', 'recording', 'completed', 'interrupted', 'failed');--> statement-breakpoint
CREATE TYPE "public"."transcription_mode" AS ENUM('codemix', 'transcribe', 'translit', 'translate', 'verbatim');--> statement-breakpoint
CREATE TABLE "transcript_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"kind" "revision_kind" NOT NULL,
	"content" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "revisions_session_version_key" UNIQUE("session_id","version")
);
--> statement-breakpoint
CREATE TABLE "transcript_segments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"kind" "segment_kind" DEFAULT 'speech' NOT NULL,
	"mode" "transcription_mode" NOT NULL,
	"original_text" text NOT NULL,
	"edited_text" text,
	"source_text" text,
	"start_ms" integer,
	"end_ms" integer,
	"language" text,
	"first_partial_ms" integer,
	"finalization_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "segments_session_seq_key" UNIQUE("session_id","seq"),
	CONSTRAINT "segments_time_check" CHECK ("transcript_segments"."end_ms" is null or "transcript_segments"."start_ms" is null or "transcript_segments"."end_ms" >= "transcript_segments"."start_ms")
);
--> statement-breakpoint
CREATE TABLE "session_audio" (
	"session_id" uuid NOT NULL,
	"block" integer NOT NULL,
	"pcm" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_audio_session_id_block_pk" PRIMARY KEY("session_id","block")
);
--> statement-breakpoint
CREATE TABLE "session_metrics" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"billed_audio_ms" integer DEFAULT 0 NOT NULL,
	"processing_ms" integer DEFAULT 0 NOT NULL,
	"lost_audio_ms" integer DEFAULT 0 NOT NULL,
	"max_queue_ms" integer DEFAULT 0 NOT NULL,
	"client_reconnects" integer DEFAULT 0 NOT NULL,
	"provider_reconnects" integer DEFAULT 0 NOT NULL,
	"error_count" integer DEFAULT 0 NOT NULL,
	"provider_request_ids" text[] DEFAULT '{}'::text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transcription_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"status" "session_status" DEFAULT 'created' NOT NULL,
	"provider" "provider_id" NOT NULL,
	"model" text NOT NULL,
	"mode" "transcription_mode" NOT NULL,
	"language" text NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"committed_ms" integer DEFAULT 0 NOT NULL,
	"keep_audio" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_positions_check" CHECK ("transcription_sessions"."duration_ms" >= 0 and "transcription_sessions"."committed_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "usage_ledger" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "usage_ledger_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" uuid,
	"provider" "provider_id" NOT NULL,
	"audio_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_audio_check" CHECK ("usage_ledger"."audio_ms" > 0)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"auth_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_auth_id_unique" UNIQUE("auth_id")
);
--> statement-breakpoint
ALTER TABLE "transcript_revisions" ADD CONSTRAINT "transcript_revisions_session_id_transcription_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."transcription_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcript_segments" ADD CONSTRAINT "transcript_segments_session_id_transcription_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."transcription_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_audio" ADD CONSTRAINT "session_audio_session_id_transcription_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."transcription_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_metrics" ADD CONSTRAINT "session_metrics_session_id_transcription_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."transcription_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcription_sessions" ADD CONSTRAINT "transcription_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_ledger" ADD CONSTRAINT "usage_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "segments_text_trgm_idx" ON "transcript_segments" USING gin ((coalesce("edited_text", "original_text")) gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "session_audio_created_idx" ON "session_audio" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "sessions_user_created_idx" ON "transcription_sessions" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sessions_title_trgm_idx" ON "transcription_sessions" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "usage_created_idx" ON "usage_ledger" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "usage_user_created_idx" ON "usage_ledger" USING btree ("user_id","created_at");
