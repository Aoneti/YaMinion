import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { Readability } from "@mozilla/readability";
import { XMLParser } from "fast-xml-parser";
import { JSDOM } from "jsdom";

export type FeedItem = {
  title: string;
  url: string;
  guid: string;
  publishedAt: Date | null;
  excerpt: string;
  contentHtml: string;
  contentText: string;
  imageUrl: string | null;
  author: string;
  hasFullContent: boolean;
};

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;
const userAgent = "YaMinion/1.0 (+local editorial RSS reader)";

export function visibleCharCount(value: string): number {
  const Segmenter = Intl.Segmenter;
  return Segmenter ? Array.from(new Segmenter("ru", { granularity: "grapheme" }).segment(value)).length : Array.from(value).length;
}

export function normalizeText(value: string): string {
  return value.replace(/\r/g, "").replace(/[\t\u00a0 ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function normalizeUrl(raw: string): string {
  try {
    const url = new URL(raw.trim());
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid|yclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    }
    if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) url.port = "";
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
    url.searchParams.sort();
    return url.toString();
  } catch {
    return "";
  }
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function isPublicAddress(value: string): boolean {
  try {
    const address = ipaddr.process(value);
    return address.range() === "unicast";
  } catch {
    return false;
  }
}

async function assertPublicUrl(raw: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Укажите корректный абсолютный URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Разрешены только HTTP- и HTTPS-адреса.");
  if (url.username || url.password) throw new Error("URL с логином или паролем запрещён.");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Локальные и служебные адреса запрещены.");
  }
  if (ipaddr.isValid(host)) {
    if (!isPublicAddress(host)) throw new Error("Запрос к частным, loopback и служебным IP-адресам запрещён.");
  } else {
    let addresses: Array<{ address: string; family: number }>;
    try {
      addresses = await lookup(host, { all: true, verbatim: true });
    } catch {
      throw new Error("Не удалось определить публичный IP-адрес сайта.");
    }
    if (!addresses.length || addresses.some((entry) => !isPublicAddress(entry.address))) {
      throw new Error("Домен указывает на частный или служебный IP-адрес и заблокирован.");
    }
  }
  return url.toString();
}

type SafeResponse = { status: number; headers: Headers; finalUrl: string; body: string };

async function safeGet(rawUrl: string, headers: HeadersInit = {}, signal?: AbortSignal): Promise<SafeResponse> {
  let nextUrl = rawUrl;
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const url = await assertPublicUrl(nextUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const relayAbort = () => controller.abort();
    signal?.addEventListener("abort", relayAbort, { once: true });
    let response: Response;
    try {
      response = await fetch(url, {
        method: "GET",
        headers: { "User-Agent": userAgent, Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html, application/xhtml+xml;q=0.9, */*;q=0.5", ...Object.fromEntries(new Headers(headers).entries()) },
        redirect: "manual",
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (error) {
      if (signal?.aborted) throw new Error("Операция отменена.");
      if (controller.signal.aborted) throw new Error("Превышено время ожидания ответа сайта.");
      throw new Error(`Не удалось подключиться к сайту: ${error instanceof Error ? error.message : "сетевая ошибка"}`);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", relayAbort);
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => undefined);
      if (!location) throw new Error("Сайт вернул редирект без адреса назначения.");
      if (redirect === MAX_REDIRECTS) throw new Error("Превышено допустимое число перенаправлений.");
      nextUrl = new URL(location, url).toString();
      continue;
    }
    if (response.status === 304) return { status: response.status, headers: response.headers, finalUrl: url, body: "" };
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_RESPONSE_BYTES) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error("Ответ сайта превышает допустимый размер 8 МБ.");
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_RESPONSE_BYTES) throw new Error("Ответ сайта превышает допустимый размер 8 МБ.");
    const charset = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(response.headers.get("content-type") || "")?.[1] || "utf-8";
    let body = "";
    try {
      body = new TextDecoder(charset).decode(bytes);
    } catch {
      body = new TextDecoder("utf-8").decode(bytes);
    }
    return { status: response.status, headers: response.headers, finalUrl: url, body };
  }
  throw new Error("Не удалось загрузить страницу.");
}

function retryAfterMs(headers: Headers): number {
  const value = headers.get("retry-after");
  if (!value) return 1200;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.min(Math.max(seconds * 1000, 0), 5000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.min(Math.max(date - Date.now(), 0), 5000) : 1200;
}

export async function fetchFeedXml(rawUrl: string, conditionals: { etag?: string | null; lastModified?: string | null } = {}, signal?: AbortSignal) {
  const headers = new Headers();
  if (conditionals.etag) headers.set("If-None-Match", conditionals.etag);
  if (conditionals.lastModified) headers.set("If-Modified-Since", conditionals.lastModified);
  let result = await safeGet(rawUrl, headers, signal);
  if (result.status === 429 || result.status >= 500) {
    const wait = result.status === 429 ? retryAfterMs(result.headers) : 800;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, wait);
      signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("Операция отменена.")); }, { once: true });
    });
    result = await safeGet(rawUrl, headers, signal);
  }
  if (result.status === 304) return { notModified: true as const, finalUrl: result.finalUrl, etag: result.headers.get("etag"), lastModified: result.headers.get("last-modified"), items: [] as FeedItem[], title: "", siteUrl: result.finalUrl, format: "RSS", nextOlderPage: null as string | null };
  if (!result.status || result.status < 200 || result.status >= 300) {
    const status = result.status;
    if (status === 401 || status === 403) throw new Error(`Сайт запретил доступ к ленте (HTTP ${status}).`);
    if (status === 404) throw new Error("Лента не найдена (HTTP 404). Проверьте URL.");
    throw new Error(`Сервер ленты вернул HTTP ${status}.`);
  }
  const parsed = parseFeedXml(result.body, result.finalUrl);
  return {
    notModified: false as const,
    finalUrl: result.finalUrl,
    etag: result.headers.get("etag"),
    lastModified: result.headers.get("last-modified"),
    ...parsed,
  };
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  parseTagValue: false,
  trimValues: true,
  processEntities: false,
  cdataPropName: "#cdata",
  removeNSPrefix: false,
  allowBooleanAttributes: false,
});

function arrayOf<T>(value: T | T[] | null | undefined): T[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function nodeText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  if (typeof record["#text"] === "string") return record["#text"].trim();
  if (typeof record["#cdata"] === "string") return record["#cdata"].trim();
  return "";
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const text = nodeText(value);
    if (text) return text;
  }
  return "";
}

function stripHtml(html: string): string {
  if (!html) return "";
  try {
    const dom = new JSDOM(`<body>${html}</body>`);
    dom.window.document.querySelectorAll("script,style,noscript,iframe,svg,form,nav,button").forEach((node) => node.remove());
    return normalizeText(dom.window.document.body.textContent || "");
  } catch {
    return normalizeText(html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;/g, "'"));
  }
}

function cleanHtml(html: string): string {
  if (!html) return "";
  try {
    const dom = new JSDOM(`<body>${html}</body>`);
    const document = dom.window.document;
    document.querySelectorAll("script,style,noscript,iframe,object,embed,form,button,svg,nav").forEach((node) => node.remove());
    document.querySelectorAll("*").forEach((node) => {
      for (const attribute of [...node.attributes]) {
        if (/^on/i.test(attribute.name) || ["srcdoc", "style"].includes(attribute.name.toLowerCase())) node.removeAttribute(attribute.name);
        if (["href", "src"].includes(attribute.name.toLowerCase()) && /^\s*javascript:/i.test(attribute.value)) node.removeAttribute(attribute.name);
      }
    });
    return document.body.innerHTML;
  } catch {
    return "";
  }
}

function getField(record: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) if (record[key] !== undefined) return record[key];
  return undefined;
}

function resolveUrl(raw: string, base: string): string {
  try {
    const url = new URL(raw, base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function atomLink(value: unknown, base: string): string {
  const links = arrayOf(value as Record<string, unknown> | Record<string, unknown>[]);
  const chosen = links.find((link) => link["@_rel"] === "alternate") || links.find((link) => !link["@_rel"] || link["@_rel"] === "") || links[0];
  if (!chosen) return "";
  return resolveUrl(String(chosen["@_href"] || nodeText(chosen)), base);
}

function imageFrom(record: Record<string, unknown>, base: string): string | null {
  const enclosure = arrayOf(record.enclosure as Record<string, unknown> | Record<string, unknown>[])[0];
  const media = (record["media:content"] || record["media:thumbnail"]) as Record<string, unknown> | undefined;
  const raw = String(enclosure?.["@_url"] || media?.["@_url"] || "");
  return raw ? resolveUrl(raw, base) || null : null;
}

export function parseFeedXml(xml: string, baseUrl: string) {
  if (!xml.trim()) throw new Error("Сервер вернул пустой ответ вместо RSS/Atom.");
  if (/<!\s*(?:DOCTYPE|ENTITY)/i.test(xml)) throw new Error("XML с DTD или внешними сущностями запрещён.");
  if (/^\s*<!doctype\s+html|^\s*<html/i.test(xml)) throw new Error("По URL получена HTML-страница, а не RSS/Atom-лента.");
  let root: Record<string, unknown>;
  try {
    root = parser.parse(xml) as Record<string, unknown>;
  } catch {
    throw new Error("Получен некорректный XML. Проверьте прямую ссылку на RSS/Atom.");
  }
  const feedKey = Object.keys(root).find((key) => ["rss", "feed", "rdf:rdf", "rdf"].includes(key.toLowerCase()));
  if (!feedKey) throw new Error("Формат ленты не распознан. Поддерживаются RSS 2.0 и Atom.");
  const isAtom = feedKey.toLowerCase() === "feed";
  const feedRoot = (root[feedKey] || {}) as Record<string, unknown>;
  const channel = isAtom ? feedRoot : ((feedRoot.channel || feedRoot) as Record<string, unknown>);
  const title = firstText(channel.title, feedRoot.title) || "Без названия";
  const siteUrl = isAtom ? atomLink(feedRoot.link, baseUrl) || baseUrl : resolveUrl(nodeText(channel.link), baseUrl) || baseUrl;
  const rawItems = isAtom ? feedRoot.entry : channel.item || feedRoot.item;
  const format = isAtom ? "Atom" : "RSS";
  const items: FeedItem[] = arrayOf(rawItems as Record<string, unknown> | Record<string, unknown>[]).map((entry) => {
    const rawContent = isAtom
      ? firstText(entry.content, entry.summary)
      : firstText(entry["content:encoded"], entry["content:encoded"] && (entry["content:encoded"] as Record<string, unknown>)["#text"], entry.description, entry.summary);
    const contentHtml = cleanHtml(rawContent);
    const contentText = stripHtml(rawContent);
    const rawTitle = firstText(entry.title) || "Без заголовка";
    const rawLink = isAtom ? atomLink(entry.link, baseUrl) : resolveUrl(nodeText(entry.link), baseUrl);
    const guid = firstText(entry.guid, entry.id) || rawLink;
    const pubString = firstText(entry.pubDate, entry.published, entry.updated, entry.date, entry["dc:date"]);
    const parsedDate = pubString ? new Date(pubString) : null;
    const publishedAt = parsedDate && Number.isFinite(parsedDate.getTime()) ? parsedDate : null;
    const description = firstText(entry.description, entry.summary);
    const excerpt = stripHtml(description || rawContent).slice(0, 1000);
    const author = firstText(entry.author, entry["dc:creator"], entry.creator, (entry.author as Record<string, unknown> | undefined)?.name);
    const hasFullContent = Boolean(entry["content:encoded"] || (isAtom && entry.content)) && contentText.length >= 600;
    return {
      title: rawTitle.slice(0, 500),
      url: rawLink,
      guid: String(guid).slice(0, 2000),
      publishedAt,
      excerpt,
      contentHtml,
      contentText,
      imageUrl: imageFrom(entry, baseUrl),
      author: author.slice(0, 300),
      hasFullContent,
    };
  }).filter((item) => item.url && item.title);
  const links = arrayOf((feedRoot.link || channel["atom:link"]) as Record<string, unknown> | Record<string, unknown>[])
    .map((link) => link as Record<string, unknown>);
  const older = links.find((link) => ["next", "prev-archive"].includes(String(link["@_rel"] || "").toLowerCase()));
  const nextOlderPage = older?.["@_href"] ? resolveUrl(String(older["@_href"]), baseUrl) : null;
  return { title, siteUrl, format, items, nextOlderPage };
}

export async function extractFullArticle(url: string, signal?: AbortSignal) {
  const response = await safeGet(url, { Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" }, signal);
  if (response.status < 200 || response.status >= 300) {
    if (response.status === 401 || response.status === 403) throw new Error(`Сайт ограничил доступ к статье (HTTP ${response.status}). Сохранён анонс из RSS.`);
    if (response.status === 404) throw new Error("Статья не найдена (HTTP 404). Сохранён анонс из RSS.");
    throw new Error(`Не удалось загрузить страницу статьи (HTTP ${response.status}). Сохранён анонс из RSS.`);
  }
  const contentType = response.headers.get("content-type") || "";
  if (contentType && !/html|xhtml/i.test(contentType)) throw new Error("Оригинальная страница не вернула HTML. Сохранён анонс из RSS.");
  let dom: JSDOM;
  try {
    dom = new JSDOM(response.body, { url: response.finalUrl, contentType: "text/html" });
  } catch {
    throw new Error("Не удалось разобрать HTML страницы.");
  }
  const document = dom.window.document;
  document.querySelectorAll("script,style,noscript,iframe,svg,form,nav,footer,header,aside,[aria-hidden='true']").forEach((node) => node.remove());
  const title = document.querySelector('meta[property="og:title"]')?.getAttribute("content") || document.title || "";
  const reader = new Readability(document, { charThreshold: 300 });
  const article = reader.parse();
  if (!article?.textContent) throw new Error("Не удалось выделить основной текст страницы. Возможно, сайт защищает материал или требует JavaScript.");
  const cleanDom = new JSDOM(`<article>${article.content || ""}</article>`);
  cleanDom.window.document.querySelectorAll("script,style,noscript,iframe,form,nav,button,svg").forEach((node) => node.remove());
  const paragraphs = [...cleanDom.window.document.querySelectorAll("p,h1,h2,h3,blockquote,li")]
    .map((node) => normalizeText(node.textContent || ""))
    .filter((text) => text.length > 35);
  const text = normalizeText(paragraphs.length ? paragraphs.join("\n\n") : article.textContent);
  if (text.length < 500) throw new Error("На странице найден только короткий фрагмент. Полный материал не сохранён.");
  return {
    title: normalizeText(title || article.title || "").slice(0, 500),
    text,
    html: cleanHtml(article.content || ""),
    finalUrl: response.finalUrl,
    author: normalizeText(article.byline || "").slice(0, 300),
  };
}

export type GroqModel = { id: string; name: string; ownedBy?: string; contextWindow?: number };

export async function getGroqModels(apiKey: string): Promise<GroqModel[]> {
  if (!apiKey.trim()) throw new Error("Сначала сохраните Groq API Key в настройках.");
  const response = await fetch("https://api.groq.com/openai/v1/models", {
    headers: { Authorization: `Bearer ${apiKey.trim()}` },
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    const message = response.status === 401 ? "Groq отклонил API Key. Проверьте ключ." : `Groq API вернул HTTP ${response.status} при запросе моделей.`;
    throw new Error(message);
  }
  const body = await response.json() as { data?: Array<Record<string, unknown>> };
  return (body.data || []).map((model) => ({
    id: String(model.id || ""),
    name: String(model.name || model.id || ""),
    ownedBy: typeof model.owned_by === "string" ? model.owned_by : undefined,
    contextWindow: typeof model.context_window === "number" ? model.context_window : undefined,
  })).filter((model) => model.id).sort((a, b) => a.id.localeCompare(b.id));
}

export async function groqComplete(options: {
  apiKey: string;
  model: string;
  system: string;
  user: string;
  json?: boolean;
  signal?: AbortSignal;
  maxTokens?: number;
}): Promise<{ content: string; usage: { inputTokens?: number; outputTokens?: number }; model: string }> {
  if (!options.apiKey.trim()) throw new Error("Groq API Key не настроен. Добавьте его в настройках приложения.");
  if (!options.model.trim()) throw new Error("Выберите модель Groq в настройках.");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);
  const abort = () => controller.abort();
  options.signal?.addEventListener("abort", abort, { once: true });
  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${options.apiKey.trim()}`, "Content-Type": "application/json" },
      cache: "no-store",
      signal: controller.signal,
      body: JSON.stringify({
        model: options.model,
        messages: [{ role: "system", content: options.system }, { role: "user", content: options.user }],
        temperature: 0.3,
        max_tokens: options.maxTokens || 2600,
        ...(options.json ? { response_format: { type: "json_object" } } : {}),
      }),
    });
    const body = await response.json().catch(() => ({})) as {
      error?: { message?: string; code?: string };
      model?: string;
      choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    if (!response.ok) {
      if (response.status === 401) throw new Error("Groq отклонил API Key (HTTP 401). Проверьте ключ в настройках.");
      if (response.status === 403) throw new Error("У выбранного Groq API Key нет доступа к этой модели.");
      if (response.status === 404) throw new Error(`Модель «${options.model}» недоступна. Автоматического переключения нет.`);
      if (response.status === 429) throw new Error("Groq ограничил частоту запросов или исчерпана квота (HTTP 429). Подождите и повторите вручную.");
      if (response.status === 400) throw new Error(body.error?.message || `Groq отклонил запрос (HTTP 400). Проверьте совместимость выбранной модели.`);
      throw new Error(`Ошибка Groq API (HTTP ${response.status}). ${body.error?.message || "Попробуйте позже."}`);
    }
    const choice = body.choices?.[0];
    const content = choice?.message?.content?.trim() || "";
    if (!content) throw new Error(choice?.finish_reason === "length" ? "Ответ модели оборвался по лимиту токенов." : "Groq вернул пустой ответ.");
    return { content, usage: { inputTokens: body.usage?.prompt_tokens, outputTokens: body.usage?.completion_tokens }, model: body.model || options.model };
  } catch (error) {
    if (options.signal?.aborted) throw new Error("AI-операция отменена.");
    if (controller.signal.aborted) throw new Error("Превышено время ожидания Groq API.");
    throw error;
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abort);
  }
}

export function parseJsonResponse<T>(content: string): T {
  const cleaned = content.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("Модель вернула ответ не в формате JSON. Повторите операцию вручную.");
  try {
    return JSON.parse(cleaned.slice(first, last + 1)) as T;
  } catch {
    throw new Error("Не удалось разобрать JSON-ответ модели.");
  }
}

export type GenerateOptions = { apiKey: string; model: string; system: string; user: string; json?: boolean; signal?: AbortSignal; maxTokens?: number };
export type GenerateResult = Awaited<ReturnType<typeof groqComplete>>;
export type ConnectionResult = { ok: true; model: string; latencyMs: number };

/** Provider boundary for adding another OpenAI-compatible/local adapter later. */
export interface AIProviderAdapter {
  getModels(apiKey: string): Promise<GroqModel[]>;
  testConnection(options: { apiKey: string; model: string; signal?: AbortSignal }): Promise<ConnectionResult>;
  generate(options: GenerateOptions): Promise<GenerateResult>;
}

export const groqProviderAdapter: AIProviderAdapter = {
  getModels: getGroqModels,
  async testConnection(options) {
    const started = Date.now();
    const result = await groqComplete({ ...options, system: "You are a connection test. Return exactly OK.", user: "Reply OK." });
    return { ok: true, model: result.model, latencyMs: Date.now() - started };
  },
  generate: groqComplete,
};
