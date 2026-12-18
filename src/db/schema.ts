import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const created = (name: string) => timestamp(name, { withTimezone: true, mode: "date" }).notNull().defaultNow();
const nullableDate = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const feeds = pgTable("yaminion_feeds", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  siteUrl: text("site_url"),
  format: text("format").notNull().default("RSS"),
  enabled: boolean("enabled").notNull().default(true),
  etag: text("etag"),
  lastModified: text("last_modified"),
  nextOlderPage: text("next_older_page"),
  latestPublishedAt: nullableDate("latest_published_at"),
  oldestPublishedAt: nullableDate("oldest_published_at"),
  lastAttemptAt: nullableDate("last_attempt_at"),
  lastSuccessAt: nullableDate("last_success_at"),
  lastError: text("last_error"),
  lastErrorCode: text("last_error_code"),
  articleCount: integer("article_count").notNull().default(0),
  createdAt: created("created_at"),
  updatedAt: created("updated_at"),
}, (table) => ({ urlUnique: uniqueIndex("yaminion_feeds_url_unique").on(table.url), enabledIndex: index("yaminion_feeds_enabled_idx").on(table.enabled) }));

export const articles = pgTable("yaminion_articles", {
  id: uuid("id").defaultRandom().primaryKey(),
  canonicalUrl: text("canonical_url").notNull(),
  url: text("url").notNull(),
  guid: text("guid"),
  contentHash: text("content_hash").notNull(),
  title: text("title").notNull(),
  author: text("author"),
  excerpt: text("excerpt").notNull().default(""),
  contentHtml: text("content_html").notNull().default(""),
  contentText: text("content_text").notNull().default(""),
  imageUrl: text("image_url"),
  extractionStatus: text("extraction_status").notNull().default("excerpt"),
  extractionMessage: text("extraction_message"),
  publishedAt: nullableDate("published_at"),
  fetchedAt: created("fetched_at"),
  readAt: nullableDate("read_at"),
  savedAt: nullableDate("saved_at"),
  lastUpdatedAt: created("last_updated_at"),
}, (table) => ({
  canonicalUnique: uniqueIndex("yaminion_articles_canonical_unique").on(table.canonicalUrl),
  guidIndex: index("yaminion_articles_guid_idx").on(table.guid),
  hashIndex: index("yaminion_articles_hash_idx").on(table.contentHash),
  dateIndex: index("yaminion_articles_published_idx").on(table.publishedAt),
  readDateIndex: index("yaminion_articles_read_date_idx").on(table.readAt, table.publishedAt),
  titleSearchIndex: index("yaminion_articles_title_idx").on(table.title),
}));

export const articleFeeds = pgTable("yaminion_article_feeds", {
  articleId: uuid("article_id").notNull().references(() => articles.id, { onDelete: "cascade" }),
  feedId: uuid("feed_id").notNull().references(() => feeds.id, { onDelete: "cascade" }),
  sourceGuid: text("source_guid"),
  firstSeenAt: created("first_seen_at"),
}, (table) => ({
  pk: primaryKey({ columns: [table.articleId, table.feedId] }),
  feedIdx: index("yaminion_article_feeds_feed_idx").on(table.feedId),
}));

export const drafts = pgTable("yaminion_drafts", {
  id: uuid("id").defaultRandom().primaryKey(),
  type: text("type").notNull(),
  articleId: uuid("article_id").references(() => articles.id, { onDelete: "set null" }),
  articleTitle: text("article_title").notNull().default(""),
  sourceUrl: text("source_url").notNull().default(""),
  periodLabel: text("period_label"),
  text: text("text").notNull().default(""),
  originalText: text("original_text").notNull().default(""),
  provider: text("provider").notNull().default("groq"),
  model: text("model").notNull().default(""),
  manuallyEdited: boolean("manually_edited").notNull().default(false),
  warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
  articleIds: jsonb("article_ids").$type<string[]>().notNull().default([]),
  createdAt: created("created_at"),
  updatedAt: created("updated_at"),
}, (table) => ({ typeDateIndex: index("yaminion_drafts_type_date_idx").on(table.type, table.createdAt), articleIndex: index("yaminion_drafts_article_idx").on(table.articleId) }));

export const promptOverrides = pgTable("yaminion_prompt_overrides", {
  name: text("name").primaryKey(),
  content: text("content").notNull(),
  updatedAt: created("updated_at"),
});

export const appSettings = pgTable("yaminion_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: created("updated_at"),
});

export const articleSummaries = pgTable("yaminion_article_summaries", {
  id: uuid("id").defaultRandom().primaryKey(),
  articleId: uuid("article_id").notNull().references(() => articles.id, { onDelete: "cascade" }),
  textHash: text("text_hash").notNull(),
  promptVersion: text("prompt_version").notNull(),
  styleVersion: text("style_version").notNull(),
  model: text("model").notNull(),
  result: jsonb("result").$type<Record<string, unknown>>().notNull(),
  createdAt: created("created_at"),
}, (table) => ({
  cacheUnique: uniqueIndex("yaminion_summaries_cache_unique").on(table.articleId, table.textHash, table.promptVersion, table.styleVersion, table.model),
  articleIdx: index("yaminion_summaries_article_idx").on(table.articleId),
}));

export const digests = pgTable("yaminion_digests", {
  id: uuid("id").defaultRandom().primaryKey(),
  periodFrom: nullableDate("period_from"),
  periodTo: nullableDate("period_to"),
  periodLabel: text("period_label").notNull().default(""),
  articleIds: jsonb("article_ids").$type<string[]>().notNull().default([]),
  text: text("text").notNull().default(""),
  originalText: text("original_text").notNull().default(""),
  provider: text("provider").notNull().default("groq"),
  model: text("model").notNull().default(""),
  createdAt: created("created_at"),
  updatedAt: created("updated_at"),
}, (table) => ({ dateIdx: index("yaminion_digests_period_idx").on(table.periodFrom, table.periodTo) }));
