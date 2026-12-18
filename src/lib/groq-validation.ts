import { z } from "zod";
import { parseJsonResponse, type GroqJsonSchema } from "@/lib/yaminion-core";

const stringList = z.array(z.string().trim().min(1).max(600)).max(12);

export const articleSummarySchema = z.object({
  article_id: z.string().uuid(),
  summary: z.string().trim().min(1).max(4000),
  main_fact: z.string().trim().min(1).max(2000),
  category: z.string().trim().min(1).max(200),
  location: z.string().trim().max(500),
  people_and_organizations: stringList,
  audience_impact: z.string().trim().max(2000),
  importance_score: z.number().min(0).max(100),
  urgency_score: z.number().min(0).max(100),
  novelty_score: z.number().min(0).max(100),
  cluster_key: z.string().trim().max(500),
  key_facts: stringList,
  uncertainties: stringList,
}).strict();

export type ArticleSummary = z.infer<typeof articleSummarySchema>;

export const articleSummaryJsonSchema: GroqJsonSchema = {
  type: "object",
  properties: {
    article_id: { type: "string" },
    summary: { type: "string" },
    main_fact: { type: "string" },
    category: { type: "string" },
    location: { type: "string" },
    people_and_organizations: { type: "array", items: { type: "string" } },
    audience_impact: { type: "string" },
    importance_score: { type: "number" },
    urgency_score: { type: "number" },
    novelty_score: { type: "number" },
    cluster_key: { type: "string" },
    key_facts: { type: "array", items: { type: "string" } },
    uncertainties: { type: "array", items: { type: "string" } },
  },
  required: [
    "article_id",
    "summary",
    "main_fact",
    "category",
    "location",
    "people_and_organizations",
    "audience_impact",
    "importance_score",
    "urgency_score",
    "novelty_score",
    "cluster_key",
    "key_facts",
    "uncertainties",
  ],
  additionalProperties: false,
};

const digestItemSchema = z.object({
  article_id: z.string().uuid(),
  text: z.string().trim().min(1).max(8000),
  category: z.string().trim().min(1).max(200),
}).strict();

export const digestResponseSchema = z.object({
  title: z.string().trim().min(1).max(200),
  items: z.array(digestItemSchema).min(1).max(20),
  warnings: z.array(z.string().trim().min(1).max(500)).max(12),
}).strict();

export type DigestResponse = z.infer<typeof digestResponseSchema>;

export const digestResponseJsonSchema: GroqJsonSchema = {
  type: "object",
  properties: {
    title: { type: "string" },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          article_id: { type: "string" },
          text: { type: "string" },
          category: { type: "string" },
        },
        required: ["article_id", "text", "category"],
        additionalProperties: false,
      },
    },
    warnings: { type: "array", items: { type: "string" } },
  },
  required: ["title", "items", "warnings"],
  additionalProperties: false,
};

export function validateArticleSummary(content: string, expectedArticleId: string): ArticleSummary {
  const result = articleSummarySchema.safeParse(parseJsonResponse<unknown>(content));
  if (!result.success) throw new Error("Саммари не соответствует обязательной структуре.");
  if (result.data.article_id !== expectedArticleId) throw new Error("Идентификатор в саммари не совпадает с выбранной статьёй.");
  return result.data;
}

export function validateDigestResponse(content: string, selectedArticleIds: string[], topN: number): DigestResponse {
  const result = digestResponseSchema.safeParse(parseJsonResponse<unknown>(content));
  if (!result.success) throw new Error("Дайджест не соответствует обязательной структуре.");
  if (result.data.items.length > topN) throw new Error("В дайджесте больше пунктов, чем разрешено настройкой.");

  const allowed = new Set(selectedArticleIds);
  const seen = new Set<string>();
  for (const item of result.data.items) {
    if (!allowed.has(item.article_id)) throw new Error("В дайджест попала статья, которую редактор не выбирал.");
    if (seen.has(item.article_id)) throw new Error("В дайджесте повторяется одна и та же статья.");
    seen.add(item.article_id);
  }
  return result.data;
}
