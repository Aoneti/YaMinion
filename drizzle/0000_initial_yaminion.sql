CREATE TABLE "yaminion_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "yaminion_article_feeds" (
	"article_id" uuid NOT NULL,
	"feed_id" uuid NOT NULL,
	"source_guid" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "yaminion_article_feeds_article_id_feed_id_pk" PRIMARY KEY("article_id","feed_id")
);
--> statement-breakpoint
CREATE TABLE "yaminion_article_summaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"article_id" uuid NOT NULL,
	"text_hash" text NOT NULL,
	"prompt_version" text NOT NULL,
	"style_version" text NOT NULL,
	"model" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "yaminion_articles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"canonical_url" text NOT NULL,
	"url" text NOT NULL,
	"guid" text,
	"content_hash" text NOT NULL,
	"title" text NOT NULL,
	"author" text,
	"excerpt" text DEFAULT '' NOT NULL,
	"content_html" text DEFAULT '' NOT NULL,
	"content_text" text DEFAULT '' NOT NULL,
	"image_url" text,
	"extraction_status" text DEFAULT 'excerpt' NOT NULL,
	"extraction_message" text,
	"published_at" timestamp with time zone,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	"saved_at" timestamp with time zone,
	"last_updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "yaminion_digests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_from" timestamp with time zone,
	"period_to" timestamp with time zone,
	"period_label" text DEFAULT '' NOT NULL,
	"article_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"original_text" text DEFAULT '' NOT NULL,
	"provider" text DEFAULT 'groq' NOT NULL,
	"model" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "yaminion_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"article_id" uuid,
	"article_title" text DEFAULT '' NOT NULL,
	"source_url" text DEFAULT '' NOT NULL,
	"period_label" text,
	"text" text DEFAULT '' NOT NULL,
	"original_text" text DEFAULT '' NOT NULL,
	"provider" text DEFAULT 'groq' NOT NULL,
	"model" text DEFAULT '' NOT NULL,
	"manually_edited" boolean DEFAULT false NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"article_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "yaminion_feeds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"site_url" text,
	"format" text DEFAULT 'RSS' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"etag" text,
	"last_modified" text,
	"next_older_page" text,
	"latest_published_at" timestamp with time zone,
	"oldest_published_at" timestamp with time zone,
	"last_attempt_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_error" text,
	"last_error_code" text,
	"article_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "yaminion_prompt_overrides" (
	"name" text PRIMARY KEY NOT NULL,
	"content" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "yaminion_article_feeds" ADD CONSTRAINT "yaminion_article_feeds_article_id_yaminion_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."yaminion_articles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "yaminion_article_feeds" ADD CONSTRAINT "yaminion_article_feeds_feed_id_yaminion_feeds_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."yaminion_feeds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "yaminion_article_summaries" ADD CONSTRAINT "yaminion_article_summaries_article_id_yaminion_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."yaminion_articles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "yaminion_drafts" ADD CONSTRAINT "yaminion_drafts_article_id_yaminion_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."yaminion_articles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "yaminion_article_feeds_feed_idx" ON "yaminion_article_feeds" USING btree ("feed_id");--> statement-breakpoint
CREATE UNIQUE INDEX "yaminion_summaries_cache_unique" ON "yaminion_article_summaries" USING btree ("article_id","text_hash","prompt_version","style_version","model");--> statement-breakpoint
CREATE INDEX "yaminion_summaries_article_idx" ON "yaminion_article_summaries" USING btree ("article_id");--> statement-breakpoint
CREATE UNIQUE INDEX "yaminion_articles_canonical_unique" ON "yaminion_articles" USING btree ("canonical_url");--> statement-breakpoint
CREATE INDEX "yaminion_articles_guid_idx" ON "yaminion_articles" USING btree ("guid");--> statement-breakpoint
CREATE INDEX "yaminion_articles_hash_idx" ON "yaminion_articles" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "yaminion_articles_published_idx" ON "yaminion_articles" USING btree ("published_at");--> statement-breakpoint
CREATE INDEX "yaminion_articles_read_date_idx" ON "yaminion_articles" USING btree ("read_at","published_at");--> statement-breakpoint
CREATE INDEX "yaminion_articles_title_idx" ON "yaminion_articles" USING btree ("title");--> statement-breakpoint
CREATE INDEX "yaminion_digests_period_idx" ON "yaminion_digests" USING btree ("period_from","period_to");--> statement-breakpoint
CREATE INDEX "yaminion_drafts_type_date_idx" ON "yaminion_drafts" USING btree ("type","created_at");--> statement-breakpoint
CREATE INDEX "yaminion_drafts_article_idx" ON "yaminion_drafts" USING btree ("article_id");--> statement-breakpoint
CREATE UNIQUE INDEX "yaminion_feeds_url_unique" ON "yaminion_feeds" USING btree ("url");--> statement-breakpoint
CREATE INDEX "yaminion_feeds_enabled_idx" ON "yaminion_feeds" USING btree ("enabled");