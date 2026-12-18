"use client";

import {
  Archive, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bookmark, Check, CheckCheck, ChevronDown, ChevronLeft,
  ChevronRight, CircleAlert, CircleCheck, Clipboard, Clock3, CloudDownload, Copy, ExternalLink, FileText,
  Heart, Inbox, LoaderCircle, Menu, Newspaper, Plus, RefreshCw, RotateCcw, Search, Send, Settings2,
  Sparkles, Trash2, Upload, X, Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import Mascot, { type MascotState } from "@/components/mascot";

type Section = "news" | "digest" | "drafts" | "sources" | "settings";
type FilterKind = "all" | "unread" | "read" | "saved";
type Source = { id: string; name: string; url: string; siteUrl?: string; format: string; enabled: boolean; articleCount: number; unreadCount: number; lastSuccessAt?: string | null; lastAttemptAt?: string | null; lastError?: string | null; nextOlderPage?: string | null; oldestPublishedAt?: string | null; latestPublishedAt?: string | null };
type Article = { id: string; title: string; url: string; guid?: string | null; excerpt: string; contentText?: string; contentHtml?: string; author?: string | null; imageUrl?: string | null; extractionStatus: string; extractionMessage?: string | null; publishedAt?: string | null; fetchedAt: string; readAt?: string | null; savedAt?: string | null; sources: Array<{ id: string; name: string; url?: string }> };
type Draft = { id: string; type: "x" | "telegram" | "digest"; articleId?: string | null; articleTitle: string; sourceUrl: string; periodLabel?: string | null; text: string; originalText: string; provider: string; model: string; manuallyEdited: boolean; warnings: string[]; articleIds: string[]; createdAt: string; updatedAt: string };
type Settings = { provider: string; model: string; xLimit: number; telegramPreferences: string; timezone: string; autoMarkRead: boolean; cleanupEnabled: boolean; retentionDays: number; groqConfigured: boolean; groqKeyMask: string; groqKeySource: "file" | "environment" | "none"; groqLocalKeyConfigured: boolean; groqEnvironmentConfigured: boolean; groqEnvFallbackConfigured: boolean };
type GroqModelOption = { id: string; name: string; ownedBy?: string; active?: boolean; contextWindow?: number; maxCompletionTokens?: number };
type Prompt = { content: string; isOverride: boolean; updatedAt: string | null };
type DigestCandidate = { articleId: string; title: string; url: string; publishedAt: string | null; sourceNames: string[]; summary?: string; main_fact?: string; category?: string; location?: string; audience_impact?: string; importance_score?: number; urgency_score?: number; key_facts?: string[]; uncertainties?: string[] };
type DigestPlan = { periodLabel: string; totalFound: number; eligible: number; processed: number; cacheHits: number; newAiRequests: number; excluded: Array<{ id: string; title: string; reason: string }>; coverage: { from: string | null; to: string | null }; warning: string; recommended: DigestCandidate[]; model: string };

const API = "/api/yaminion/";
type ApiFailureDetails = Record<string, string | number>;
class ApiRequestError extends Error {
  code?: string;
  details?: ApiFailureDetails;
  constructor(message: string, code?: string, details?: ApiFailureDetails) {
    super(message);
    this.name = "ApiRequestError";
    this.code = code;
    this.details = details;
  }
}
async function request<T>(slug: string, options: { method?: string; body?: unknown; query?: Record<string, string | number | undefined>; signal?: AbortSignal } = {}): Promise<T> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(options.query || {})) if (value !== undefined && value !== "") params.set(key, String(value));
  const url = `${API}${slug}${params.size ? `?${params.toString()}` : ""}`;
  let response: Response;
  try {
    response = await fetch(url, { method: options.method || "GET", headers: options.body === undefined ? undefined : { "Content-Type": "application/json" }, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: options.signal, cache: "no-store" });
  } catch {
    if (options.signal?.aborted) throw new ApiRequestError("Запрос отменён.", "cancelled");
    throw new ApiRequestError("Не удалось связаться с сервером YaMinion. Проверьте подключение и повторите запрос.", "network_error");
  }
  const data = await response.json().catch(() => ({})) as { error?: string; code?: string; details?: ApiFailureDetails };
  if (!response.ok) throw new ApiRequestError(data.error || `Запрос завершился с ошибкой (${response.status}).`, data.code, data.details);
  return data as T;
}
function graphemes(text: string) { const Segmenter = Intl.Segmenter; return Segmenter ? Array.from(new Segmenter("ru", { granularity: "grapheme" }).segment(text)).length : Array.from(text).length; }
function dateLabel(value?: string | null) { if (!value) return "Дата не указана"; const date = new Date(value); if (Number.isNaN(date.getTime())) return "Дата не указана"; return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(date); }
function fullDate(value?: string | null) { if (!value) return "Дата не указана"; const date = new Date(value); return Number.isNaN(date.getTime()) ? "Дата не указана" : new Intl.DateTimeFormat("ru-RU", { dateStyle: "full", timeStyle: "short" }).format(date); }
function relativeDate(value?: string | null) { if (!value) return "ещё не обновлялась"; const date = new Date(value); if (Number.isNaN(date.getTime())) return "неизвестно"; const mins = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000)); if (mins < 1) return "только что"; if (mins < 60) return `${mins} мин. назад`; const hours = Math.floor(mins / 60); if (hours < 24) return `${hours} ч. назад`; return `${Math.floor(hours / 24)} дн. назад`; }
function localDate(date: Date, timezone: string) { const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date); const part = (name: string) => parts.find((value) => value.type === name)?.value || "00"; return `${part("year")}-${part("month")}-${part("day")}`; }
function zonedDateTime(value: string, timezone: string, end = false) {
  const [year, month, day] = value.split("-").map(Number); const target = Date.UTC(year, month - 1, day, end ? 23 : 0, end ? 59 : 0, end ? 59 : 0, end ? 999 : 0); let guess = target;
  for (let i = 0; i < 3; i += 1) { const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(guess)); const n = (key: string) => Number(parts.find((part) => part.type === key)?.value || 0); const represented = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"), end ? 999 : 0); guess += target - represented; }
  return new Date(guess).toISOString();
}
function periodRange(period: string, timezone: string, customFrom: string, customTo: string) {
  const now = new Date(); const today = localDate(now, timezone);
  if (period === "24h") return { from: new Date(now.getTime() - 86_400_000).toISOString(), to: now.toISOString(), label: "Последние 24 часа" };
  if (period === "yesterday") { const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000); const date = localDate(yesterday, timezone); return { from: zonedDateTime(date, timezone), to: new Date(new Date(zonedDateTime(today, timezone)).getTime() - 1).toISOString(), label: "Вчера" }; }
  if (period === "3d" || period === "7d") { const days = period === "3d" ? 3 : 7; const start = new Date(Date.parse(`${today}T12:00:00Z`) - (days - 1) * 86_400_000); const date = localDate(start, timezone); return { from: zonedDateTime(date, timezone), to: now.toISOString(), label: period === "3d" ? "Последние 3 дня" : "Последние 7 дней" }; }
  if (period === "custom") return { from: customFrom ? zonedDateTime(customFrom, timezone) : undefined, to: customTo ? zonedDateTime(customTo, timezone, true) : undefined, label: customFrom && customTo ? `${customFrom} — ${customTo}` : "Произвольный период" };
  return { from: zonedDateTime(today, timezone), to: now.toISOString(), label: "Сегодня" };
}
function formatNumber(value: number) { return new Intl.NumberFormat("ru-RU").format(value); }
function Toast({ message, onClose, details = [] }: { message: string; onClose: () => void; details?: string[] }) {
  const isError = /не удалось|ошибка|не прошёл|не прошла|не выполнен|не выполнена|недоступ|не найден|превыш|исчерпан|отказал|отказал|запретил|отменён|не принял|не отвечает|нет соединения/i.test(message);
  useEffect(() => { const timer = setTimeout(onClose, details.length ? 9000 : 5200); return () => clearTimeout(timer); }, [message, onClose, details.length]);
  return <div className={`toast ${isError ? "toast-error" : ""}`} role={isError ? "alert" : "status"}>
    {isError ? <CircleAlert size={18} /> : <CircleCheck size={18} />}
    <div className="toast-copy"><span>{message}</span>{details.length > 0 && <details className="toast-details"><summary>Подробности Groq</summary><ul>{details.map((detail) => <li key={detail}>{detail}</li>)}</ul></details>}</div>
    <button onClick={onClose} aria-label="Закрыть уведомление"><X size={16} /></button>
  </div>;
}
function Button({ children, onClick, variant = "secondary", disabled, title, type = "button", className = "" }: { children: ReactNode; onClick?: () => void; variant?: "primary" | "secondary" | "quiet" | "danger"; disabled?: boolean; title?: string; type?: "button" | "submit"; className?: string }) { return <button type={type} title={title} onClick={onClick} disabled={disabled} className={`button button-${variant} ${className}`}>{children}</button>; }
function StatusPill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "pink" | "green" | "amber" | "red" }) { return <span className={`status-pill pill-${tone}`}>{children}</span>; }

export default function YaminionApp() {
  const [section, setSection] = useState<Section>("news");
  const [feeds, setFeeds] = useState<Source[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [settings, setSettings] = useState<Settings>({ provider: "groq", model: "", xLimit: 280, telegramPreferences: "", timezone: "Europe/Moscow", autoMarkRead: false, cleanupEnabled: false, retentionDays: 365, groqConfigured: false, groqKeyMask: "", groqKeySource: "none", groqLocalKeyConfigured: false, groqEnvironmentConfigured: false, groqEnvFallbackConfigured: false });
  const [articleTotal, setArticleTotal] = useState(0);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [filter, setFilter] = useState<FilterKind>("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [readMode, setReadMode] = useState<"excerpt" | "full">("full");
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [generating, setGenerating] = useState<"x" | "telegram" | null>(null);
  const [aiAbort, setAiAbort] = useState<AbortController | null>(null);
  const [allowExcerpt, setAllowExcerpt] = useState(false);
  const [activeDraft, setActiveDraft] = useState<Draft | null>(null);
  const [draftText, setDraftText] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const [toast, setToastValue] = useState("");
  const [toastDetails, setToastDetails] = useState<string[]>([]);
  const [mascotFeedback, setMascotFeedback] = useState<{ state: "success" | "error"; message: string } | null>(null);
  const mascotTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState("");
  const [isMobileList, setIsMobileList] = useState(true);
  const [mobileNav, setMobileNav] = useState(false);
  const [feedForm, setFeedForm] = useState({ url: "", name: "" });
  const [feedPreview, setFeedPreview] = useState<Record<string, unknown> | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [feedBusy, setFeedBusy] = useState<string | null>(null);
  const [editingFeed, setEditingFeed] = useState<string | null>(null);
  const [editingFeedForm, setEditingFeedForm] = useState({ name: "", url: "" });
  const [lastRefresh, setLastRefresh] = useState("");
  const [bulkUndo, setBulkUndo] = useState<string[]>([]);
  const [models, setModels] = useState<GroqModelOption[]>([]);
  const [modelInput, setModelInput] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [testingGroq, setTestingGroq] = useState(false);
  const [prompts, setPrompts] = useState<Record<string, Prompt>>({});
  const [promptActive, setPromptActive] = useState("style");
  const [promptDraft, setPromptDraft] = useState("");
  const [promptSaved, setPromptSaved] = useState("");
  const [promptBusy, setPromptBusy] = useState(false);
  const [period, setPeriod] = useState("24h");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [digestSources, setDigestSources] = useState<string[]>([]);
  const [topN, setTopN] = useState(7);
  const [digestPlan, setDigestPlan] = useState<DigestPlan | null>(null);
  const [digestSelected, setDigestSelected] = useState<string[]>([]);
  const [digestBusy, setDigestBusy] = useState(false);
  const [digestStage, setDigestStage] = useState<"analysis" | "composition" | null>(null);
  const [digestDraft, setDigestDraft] = useState<Draft | null>(null);
  const [digestText, setDigestText] = useState("");
  const [digestCount, setDigestCount] = useState(0);
  const [digestAbort, setDigestAbort] = useState<AbortController | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const articleRef = useRef<Article | null>(null);

  function setToast(message: string) {
    setToastValue(message);
    setToastDetails([]);
  }
  function showRequestError(cause: unknown, fallback: string) {
    const message = cause instanceof Error ? cause.message : fallback;
    const details = cause instanceof ApiRequestError && cause.details
      ? Object.entries(cause.details).map(([key, value]) => `${key}: ${value}`)
      : [];
    setToastValue(message);
    setToastDetails(details);
  }
  function showMascotFeedback(state: "success" | "error", message: string) {
    if (mascotTimer.current) clearTimeout(mascotTimer.current);
    setMascotFeedback({ state, message });
    mascotTimer.current = setTimeout(() => setMascotFeedback(null), 4200);
  }
  useEffect(() => () => { if (mascotTimer.current) clearTimeout(mascotTimer.current); }, []);

  const refreshCounts = useCallback(async () => {
    const [all, unread] = await Promise.all([
      request<{ total: number }>("articles", { query: { limit: 1 } }),
      request<{ total: number }>("articles", { query: { filter: "unread", limit: 1 } }),
    ]);
    setArticleTotal(all.total); setUnreadTotal(unread.total);
  }, []);
  const loadInitial = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [feedData, articleData, draftData, settingData, unreadData] = await Promise.all([
        request<{ feeds: Source[] }>("feeds"), request<{ articles: Article[]; total: number; hasMore: boolean }>("articles", { query: { limit: 90 } }), request<{ drafts: Draft[] }>("drafts"), request<{ settings: Settings }>("settings"), request<{ total: number }>("articles", { query: { filter: "unread", limit: 1 } }),
      ]);
      setFeeds(feedData.feeds); setArticles(articleData.articles); setArticleTotal(articleData.total); setHasMore(articleData.hasMore); setDrafts(draftData.drafts); setSettings(settingData.settings); setModelInput(settingData.settings.model || ""); setUnreadTotal(unreadData.total); setLastRefresh(new Date().toISOString());
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Не удалось подключиться к YaMinion API."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadInitial(); }, [loadInitial]);
  useEffect(() => { const timer = setTimeout(() => setSearch(searchInput.trim()), 260); return () => clearTimeout(timer); }, [searchInput]);
  const queryDates = useMemo(() => {
    if (dateFilter === "all") return { from: undefined, to: undefined };
    const range = periodRange(dateFilter === "today" ? "today" : dateFilter === "week" ? "7d" : "24h", settings.timezone || "Europe/Moscow", "", ""); return { from: range.from, to: range.to };
  }, [dateFilter, settings.timezone]);
  const articleQuery = useMemo(() => ({ filter, q: search || undefined, sourceId: sourceFilter || undefined, page, limit: 90, from: queryDates.from, to: queryDates.to, sort }), [filter, search, sourceFilter, page, queryDates, sort]);
  const queryRef = useRef(articleQuery); queryRef.current = articleQuery;
  const fetchArticleList = useCallback(async (append = false) => {
    setListLoading(true);
    try {
      const response = await request<{ articles: Article[]; total: number; hasMore: boolean }>("articles", { query: queryRef.current as Record<string, string | number | undefined> });
      setArticles((current) => append ? [...current, ...response.articles] : response.articles); setArticleTotal(response.total); setHasMore(response.hasMore);
    } catch (cause) { setToast(cause instanceof Error ? cause.message : "Не удалось загрузить список."); }
    finally { setListLoading(false); }
  }, []);
  useEffect(() => { if (!loading) { setPage(0); void fetchArticleList(false); } }, [filter, search, sourceFilter, dateFilter, sort, loading, fetchArticleList]);
  useEffect(() => { if (!loading && page > 0) void fetchArticleList(true); }, [page, loading, fetchArticleList]);
  const unreadHere = useMemo(() => articles.filter((article) => !article.readAt).length, [articles]);

  const loadSelected = useCallback(async (id: string) => {
    if (activeDraft && draftText !== activeDraft.text && !window.confirm("В черновике есть несохранённые изменения. Открыть другую статью без сохранения?")) return;
    try {
      const response = await request<{ article: Article }>("article", { query: { id } });
      setSelectedArticle(response.article); articleRef.current = response.article; setReadMode("full"); setAllowExcerpt(false); setActiveDraft(null); setDraftText("");
      if (settings.autoMarkRead && !response.article.readAt) {
        await request("article", { method: "PATCH", body: { id, read: true } });
        setSelectedArticle((current) => current?.id === id ? { ...current, readAt: new Date().toISOString() } : current);
        setArticles((current) => current.map((item) => item.id === id ? { ...item, readAt: new Date().toISOString() } : item)); void refreshCounts();
      }
      setIsMobileList(false);
    } catch (cause) { showRequestError(cause, "Не удалось открыть статью."); }
  }, [settings.autoMarkRead, refreshCounts, activeDraft, draftText]);

  const updateArticle = useCallback(async (id: string, patch: { read?: boolean; saved?: boolean }) => {
    try {
      await request("article", { method: "PATCH", body: { id, ...patch } });
      setSelectedArticle((current) => current?.id === id ? { ...current, ...(patch.read !== undefined ? { readAt: patch.read ? new Date().toISOString() : null } : {}), ...(patch.saved !== undefined ? { savedAt: patch.saved ? new Date().toISOString() : null } : {}) } : current);
      setArticles((current) => current.map((item) => item.id === id ? { ...item, ...(patch.read !== undefined ? { readAt: patch.read ? new Date().toISOString() : null } : {}), ...(patch.saved !== undefined ? { savedAt: patch.saved ? new Date().toISOString() : null } : {}) } : item));
      if (patch.read !== undefined) void refreshCounts();
    } catch (cause) { setToast(cause instanceof Error ? cause.message : "Не удалось сохранить статус."); }
  }, [refreshCounts]);

  const closeArticle = useCallback(() => {
    if (activeDraft && draftText !== activeDraft.text && !window.confirm("В черновике есть несохранённые изменения. Закрыть редактор без сохранения?")) return;
    setSelectedArticle(null); setIsMobileList(true); setActiveDraft(null); setDraftText("");
  }, [activeDraft, draftText]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent | globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(target.tagName) || target.isContentEditable)) return;
      if (event.key === "Escape" && selectedArticle) { closeArticle(); return; }
      if (!selectedArticle || !["r", "R", "s", "S"].includes(event.key)) return;
      if (event.key.toLowerCase() === "r") { event.preventDefault(); void updateArticle(selectedArticle.id, { read: !selectedArticle.readAt }); }
      if (event.key.toLowerCase() === "s") { event.preventDefault(); void updateArticle(selectedArticle.id, { saved: !selectedArticle.savedAt }); }
    };
    window.addEventListener("keydown", onKey as globalThis.EventListener); return () => window.removeEventListener("keydown", onKey as globalThis.EventListener);
  }, [selectedArticle, closeArticle, updateArticle]);

  async function refreshAll() {
    if (refreshing) return;
    setRefreshing(true);
    setToast("");
    try {
      const result = await request<{ results: Array<{ name: string; ok: boolean; error?: string | null }>; added: number; failed: number }>("feeds-sync", { method: "POST", body: {} });
      const failures = result.results.filter((item) => !item.ok);
      if (!result.results.length) {
        setToast("Сначала добавьте RSS-источник.");
      } else if (failures.length) {
        setToast(`Добавлено новостей: ${result.added}. Не обновилось источников: ${failures.length}. ${failures[0]?.name}: ${failures[0]?.error || "проверьте источник"}`);
        showMascotFeedback("error", "Не все источники обновились.");
      } else {
        setToast(result.added ? `Ленты обновлены. Новых публикаций: ${result.added}.` : "Ленты обновлены. Новых публикаций нет.");
        showMascotFeedback("success", "Новости обновлены.");
      }
      setLastRefresh(new Date().toISOString());
      await Promise.all([loadInitial(), fetchArticleList(false)]);
    } catch (cause) {
      showRequestError(cause, "Не удалось обновить ленты.");
      showMascotFeedback("error", "Не удалось обновить новости.");
    } finally {
      setRefreshing(false);
    }
  }

  async function extractFullText() {
    if (!selectedArticle || extracting) return;
    setExtracting(true);
    try {
      const result = await request<{ article: Article }>("article-extract", { method: "POST", body: { id: selectedArticle.id } });
      setSelectedArticle(result.article);
      articleRef.current = result.article;
      setReadMode("full");
      setToast("Полный текст загружен и сохранён в архиве.");
      showMascotFeedback("success", "Полный текст готов.");
      await fetchArticleList(false);
    } catch (cause) {
      showRequestError(cause, "Не удалось загрузить полный текст.");
      showMascotFeedback("error", "Не удалось загрузить полный текст.");
    } finally {
      setExtracting(false);
    }
  }

  async function generate(type: "x" | "telegram") {
    if (!selectedArticle || generating) return;
    const hasUnsavedText = Boolean(activeDraft && draftText !== activeDraft.text);
    if ((activeDraft?.manuallyEdited || hasUnsavedText) && !window.confirm("В текущем черновике есть ручные правки. Новый результат откроется отдельно; несохранённые изменения будут потеряны. Продолжить?")) return;
    const controller = new AbortController();
    setAiAbort(controller);
    setGenerating(type);
    setError("");
    try {
      const result = await request<{ draft: Draft; text: string; charCount: number; limit: number | null; warnings: string[] }>("generate", { method: "POST", body: { articleId: selectedArticle.id, type, allowExcerpt }, signal: controller.signal });
      setActiveDraft(result.draft);
      setDraftText(result.text);
      setDrafts((current) => [result.draft, ...current]);
      setToast(type === "x" && result.limit && result.charCount > result.limit ? "Черновик сохранён, но превышает лимит X." : "Черновик создан и сохранён.");
      showMascotFeedback("success", "Черновик готов. Проверьте факты и формулировки.");
    } catch (cause) {
      if (controller.signal.aborted) {
        setToast("Запрос отменён. Черновик не сохранён.");
      } else {
        showRequestError(cause, "Не удалось подготовить публикацию.");
        showMascotFeedback("error", "Не удалось подготовить публикацию.");
      }
    } finally {
      setGenerating(null);
      setAiAbort(null);
    }
  }

  async function saveDraft(draft: Draft | null, text: string) {
    if (!draft || savingDraft) return;
    setSavingDraft(true);
    try {
      const result = await request<{ draft: Draft }>("draft", { method: "PATCH", body: { id: draft.id, text } });
      setDrafts((current) => current.map((item) => item.id === draft.id ? result.draft : item));
      setActiveDraft(result.draft);
      setDraftText(result.draft.text);
      if (draft.type === "digest") { setDigestDraft(result.draft); setDigestText(result.draft.text); }
      setToast("Изменения сохранены.");
    } catch (cause) {
      showRequestError(cause, "Не удалось сохранить черновик.");
    } finally {
      setSavingDraft(false);
    }
  }
  async function resetDraft(draft: Draft | null) {
    if (!draft || savingDraft) return;
    const hasUnsavedLocal = (activeDraft?.id === draft.id && draftText !== draft.text) || (digestDraft?.id === draft.id && digestText !== draft.text);
    if ((draft.manuallyEdited || hasUnsavedLocal) && !window.confirm("Вернуть исходный вариант ИИ? Ручные изменения будут потеряны.")) return;
    setSavingDraft(true);
    try {
      const result = await request<{ draft: Draft }>("draft", { method: "PATCH", body: { id: draft.id, reset: true } });
      setDrafts((current) => current.map((item) => item.id === draft.id ? result.draft : item));
      setActiveDraft(result.draft);
      setDraftText(result.draft.text);
      if (draft.type === "digest") { setDigestDraft(result.draft); setDigestText(result.draft.text); }
      setToast("Исходный вариант восстановлен.");
    } catch (cause) {
      showRequestError(cause, "Не удалось восстановить текст.");
    } finally {
      setSavingDraft(false);
    }
  }
  async function copyText(text: string, withLink = false, url = "") {
    try { await navigator.clipboard.writeText(withLink && url ? `${text.trim()}\n\n${url}` : text); setToast(withLink ? "Текст со ссылкой скопирован." : "Текст скопирован."); }
    catch { setToast("Браузер запретил доступ к буферу обмена."); }
  }

  async function markCurrentRead() {
    try {
      const result = await request<{ changedIds: string[]; changed: number; capped?: boolean }>("articles-bulk-read", { method: "POST", body: { read: true, filter, sourceId: sourceFilter || undefined, q: search || undefined, from: queryDates.from, to: queryDates.to } });
      const ids = result.changedIds;
      if (!ids.length) { setToast("В текущем фильтре нет непрочитанных статей."); return; }
      setBulkUndo(ids); setArticles((current) => current.map((item) => ids.includes(item.id) ? { ...item, readAt: new Date().toISOString() } : item)); setToast(`Отмечено прочитанным: ${ids.length}${result.capped ? " (первые 5 000 записей)" : ""}. Изменение можно отменить.`); void refreshCounts();
    } catch (cause) { setToast(cause instanceof Error ? cause.message : "Массовое действие не выполнено."); }
  }
  async function markSourceRead(feed: Source) {
    try {
      const result = await request<{ changedIds: string[]; changed: number }>("articles-bulk-read", { method: "POST", body: { read: true, filter: "unread", sourceId: feed.id } });
      if (!result.changedIds.length) { setToast(`В источнике «${feed.name}» нет непрочитанных публикаций.`); return; }
      setBulkUndo(result.changedIds); setArticles((current) => current.map((item) => result.changedIds.includes(item.id) ? { ...item, readAt: new Date().toISOString() } : item)); setToast(`Прочитано в источнике «${feed.name}»: ${result.changedIds.length}. Можно отменить.`); await loadInitial();
    } catch (cause) { setToast(cause instanceof Error ? cause.message : "Не удалось изменить статусы источника."); }
  }
  async function undoBulk() { if (!bulkUndo.length) return; try { await request("articles-bulk-read", { method: "POST", body: { ids: bulkUndo, read: false } }); setArticles((current) => current.map((item) => bulkUndo.includes(item.id) ? { ...item, readAt: null } : item)); setBulkUndo([]); setToast("Прочтение отменено, статусы восстановлены."); void refreshCounts(); } catch (cause) { setToast(cause instanceof Error ? cause.message : "Не удалось отменить."); } }

  async function loadFeedPreview(event: FormEvent) {
    event.preventDefault(); if (!feedForm.url.trim()) return; setPreviewBusy(true); setFeedPreview(null);
    try { const result = await request<{ preview: Record<string, unknown> }>("feed-preview", { method: "POST", body: { url: feedForm.url.trim() } }); setFeedPreview(result.preview); setToast("Лента проверена. Проверьте название и сохраните источник."); }
    catch (cause) { setToast(cause instanceof Error ? cause.message : "Проверка ленты не прошла."); }
    finally { setPreviewBusy(false); }
  }
  async function addFeed(event: FormEvent) {
    event.preventDefault(); if (!feedForm.url.trim()) return;
    setFeedBusy("new"); try { const result = await request<{ feed: Source; added: number }>("feeds", { method: "POST", body: { url: feedForm.url.trim(), name: feedForm.name.trim() || undefined } }); setFeedForm({ url: "", name: "" }); setFeedPreview(null); setToast(`Источник добавлен. Сохранено новых публикаций: ${result.added}.`); await loadInitial(); }
    catch (cause) { setToast(cause instanceof Error ? cause.message : "Не удалось добавить источник."); }
    finally { setFeedBusy(null); }
  }
  async function feedAction(feed: Source, action: "sync" | "toggle" | "older" | "delete" | "save") {
    setFeedBusy(feed.id);
    try {
      if (action === "sync") { const result = await request<{ added: number; ok: boolean; error?: string }>("feed-sync", { method: "POST", body: { id: feed.id } }); setToast(result.ok ? `«${feed.name}» обновлён. Новых статей: ${result.added}.` : `${feed.name}: ${result.error}`); }
      if (action === "toggle") await request("feed-edit", { method: "PATCH", body: { id: feed.id, enabled: !feed.enabled } });
      if (action === "older") { const result = await request<{ added: number; hasMore: boolean }>("feed-load-older", { method: "POST", body: { id: feed.id } }); setToast(result.added ? `Загружено архивных публикаций: ${result.added}.` : "На архивной странице нет новых публикаций."); }
      if (action === "delete") { if (!window.confirm(`Удалить источник «${feed.name}»? Сохранённые статьи останутся в архиве.`)) return; await request("feed-delete", { method: "DELETE", body: { id: feed.id } }); setToast("Источник удалён. Архив публикаций сохранён."); }
      if (action === "save") { await request("feed-edit", { method: "PATCH", body: { id: feed.id, ...editingFeedForm } }); setEditingFeed(null); setToast("Источник обновлён."); }
      await loadInitial();
    } catch (cause) { setToast(cause instanceof Error ? cause.message : "Операция с источником не выполнена."); }
    finally { setFeedBusy(null); }
  }

  async function loadModels() {
    setError("");
    try {
      const result = await request<{ models: GroqModelOption[] }>("groq-models");
      setModels(result.models);
      setToast(`Активных моделей Groq: ${result.models.length}.`);
    } catch (cause) {
      showRequestError(cause, "Не удалось загрузить список моделей.");
    }
  }
  async function saveSettings(patch: Partial<Settings> & { groqApiKey?: string; deleteGroqKey?: boolean }) {
    try {
      const result = await request<{ settings: Settings }>("settings", { method: "PUT", body: patch });
      setSettings(result.settings);
      setModelInput(result.settings.model || "");
      setApiKeyInput("");
      if (patch.deleteGroqKey && result.settings.groqKeySource === "environment") {
        setToast("Локальный ключ удалён. Продолжает использоваться GROQ_API_KEY из окружения.");
      } else if (patch.deleteGroqKey) {
        setToast("Локальный Groq-ключ удалён.");
      } else if (patch.groqApiKey) {
        setToast("Ключ сохранён на этом компьютере.");
      } else if (patch.model !== undefined) {
        setToast("Модель сохранена.");
      } else {
        setToast("Настройки сохранены.");
      }
    } catch (cause) {
      showRequestError(cause, "Не удалось сохранить настройки.");
    }
  }
  async function testGroq() {
    if (!settings.groqConfigured || !modelInput.trim() || testingGroq) return;
    setTestingGroq(true);
    try {
      const result = await request<{ ok: boolean; model: string; latencyMs: number }>("groq-test", { method: "POST", body: { model: modelInput.trim() } });
      setToast(`Проверка прошла: ${result.model}, ${result.latencyMs} мс.`);
    } catch (cause) {
      showRequestError(cause, "Не удалось проверить подключение к выбранной модели.");
    } finally {
      setTestingGroq(false);
    }
  }
  async function loadPrompts() {
    try { const result = await request<{ prompts: Record<string, Prompt> }>("prompts"); setPrompts(result.prompts); setPromptDraft(result.prompts[promptActive]?.content || ""); setPromptSaved(result.prompts[promptActive]?.content || ""); }
    catch (cause) { setToast(cause instanceof Error ? cause.message : "Не удалось загрузить промпты."); }
  }
  useEffect(() => { if (section === "settings") void loadPrompts(); }, [section]);
  useEffect(() => { if (prompts[promptActive]) { setPromptDraft(prompts[promptActive].content); setPromptSaved(prompts[promptActive].content); } }, [promptActive, prompts]);
  async function savePrompt() {
    setPromptBusy(true); try { const result = await request<{ prompt: Prompt }>("prompt", { method: "PUT", body: { name: promptActive, content: promptDraft } }); setPrompts((current) => ({ ...current, [promptActive]: result.prompt })); setPromptSaved(promptDraft); setToast("Промпт сохранён. Следующая AI-операция использует новую версию."); }
    catch (cause) { setToast(cause instanceof Error ? cause.message : "Не удалось сохранить промпт."); }
    finally { setPromptBusy(false); }
  }
  async function resetPrompt() {
    if (!window.confirm("Вернуть стандартную поставляемую версию промпта? Пользовательское переопределение будет удалено.")) return;
    setPromptBusy(true); try { const result = await request<{ prompt: Prompt }>("prompt-reset", { method: "POST", body: { name: promptActive } }); setPrompts((current) => ({ ...current, [promptActive]: result.prompt })); setPromptDraft(result.prompt.content); setPromptSaved(result.prompt.content); setToast("Восстановлена стандартная версия из файла проекта."); }
    catch (cause) { setToast(cause instanceof Error ? cause.message : "Не удалось сбросить промпт."); }
    finally { setPromptBusy(false); }
  }

  const digestRange = useMemo(() => periodRange(period, settings.timezone || "Europe/Moscow", customFrom, customTo), [period, settings.timezone, customFrom, customTo]);
  useEffect(() => {
    if (section !== "digest") return;
    let cancelled = false;
    void request<{ total: number }>("articles", { query: { from: digestRange.from, to: digestRange.to, sourceIds: digestSources.length ? digestSources.join(",") : undefined, limit: 1 } }).then((result) => { if (!cancelled) setDigestCount(result.total); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [section, digestRange.from, digestRange.to, digestSources]);
  async function prepareDigest() {
    if (!settings.model) { setToast("Сначала выберите модель в настройках."); setSection("settings"); return; }
    if (!settings.groqConfigured) { setToast("Сначала добавьте Groq API-ключ в настройках."); setSection("settings"); return; }
    const controller = new AbortController();
    setDigestAbort(controller);
    setDigestBusy(true);
    setDigestStage("analysis");
    setDigestPlan(null);
    setDigestDraft(null);
    setDigestText("");
    try {
      const result = await request<DigestPlan>("digest-prepare", { method: "POST", body: { from: digestRange.from, to: digestRange.to, periodLabel: digestRange.label, sourceIds: digestSources, topN }, signal: controller.signal });
      setDigestPlan(result);
      setDigestSelected(result.recommended.map((item) => item.articleId));
      setToast(`Подборка готова: ${result.processed} материалов, ${result.cacheHits} из сохранённых сводок, ${result.newAiRequests} запросов к модели.`);
      showMascotFeedback("success", "Подборка готова. Проверьте список новостей.");
    } catch (cause) {
      if (controller.signal.aborted) setToast("Подготовка подборки отменена.");
      else {
        showRequestError(cause, "Не удалось подготовить подборку.");
        showMascotFeedback("error", "Не удалось подготовить дайджест.");
      }
    } finally {
      setDigestBusy(false);
      setDigestStage(null);
      setDigestAbort(null);
    }
  }
  async function composeDigest() {
    if (!digestSelected.length) { setToast("Выберите хотя бы одну публикацию."); return; }
    const controller = new AbortController();
    setDigestAbort(controller);
    setDigestBusy(true);
    setDigestStage("composition");
    try {
      const result = await request<{ draft: Draft; text: string; warnings: string[] }>("digest-compose", { method: "POST", body: { articleIds: digestSelected, topN, periodLabel: digestRange.label, from: digestRange.from, to: digestRange.to }, signal: controller.signal });
      setDigestDraft(result.draft);
      setDigestText(result.text);
      setDrafts((current) => [result.draft, ...current]);
      setToast("Дайджест собран и сохранён в черновиках.");
      showMascotFeedback("success", "Дайджест готов. Проверьте текст.");
    } catch (cause) {
      if (controller.signal.aborted) setToast("Сборка дайджеста отменена.");
      else {
        showRequestError(cause, "Не удалось собрать дайджест.");
        showMascotFeedback("error", "Не удалось собрать дайджест.");
      }
    } finally {
      setDigestBusy(false);
      setDigestStage(null);
      setDigestAbort(null);
    }
  }
  function toggleDigestId(id: string) { setDigestSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]); }
  function moveDigest(id: string, direction: -1 | 1) { setDigestSelected((current) => { const index = current.indexOf(id); const target = index + direction; if (index < 0 || target < 0 || target >= current.length) return current; const next = [...current]; [next[index], next[target]] = [next[target], next[index]]; return next; }); }

  async function cleanupArchive() {
    if (!settings.cleanupEnabled) { setToast("Сначала разрешите очистку по кнопке в настройках архива."); return; }
    if (!window.confirm(`Удалить прочитанные и не сохранённые статьи старше ${settings.retentionDays} дней? Материалы, используемые черновиками, останутся.`)) return;
    try { const result = await request<{ deleted: number; keptForDrafts: number }>("cleanup", { method: "POST", body: {} }); setToast(`Удалено статей: ${result.deleted}. Сохранено для черновиков: ${result.keptForDrafts}.`); await loadInitial(); }
    catch (cause) { setToast(cause instanceof Error ? cause.message : "Очистка архива не выполнена."); }
  }
  async function exportData() {
    try { const result = await request<Record<string, unknown>>("export"); const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = `yaminion-backup-${new Date().toISOString().slice(0, 10)}.json`; anchor.click(); URL.revokeObjectURL(url); setToast("Резервная копия создана. API-ключ в неё не включён."); }
    catch (cause) { setToast(cause instanceof Error ? cause.message : "Экспорт не выполнен."); }
  }
  async function importData(file?: File) {
    if (!file) return;
    try { const data = JSON.parse(await file.text()); const result = await request<{ imported: { feeds: number; articles: number }; note: string }>("import", { method: "POST", body: { data } }); setToast(`Импортировано источников: ${result.imported.feeds}, статей: ${result.imported.articles}. API-ключи не переносились.`); await loadInitial(); }
    catch (cause) { setToast(cause instanceof Error ? cause.message : "Файл резервной копии некорректен."); }
    finally { if (importRef.current) importRef.current.value = ""; }
  }

  const articleList = articles;
  const digestCandidates = useMemo(() => {
    if (!digestPlan) return [];
    const byId = new Map(digestPlan.recommended.map((candidate) => [candidate.articleId, candidate]));
    const chosen = digestSelected.flatMap((id) => { const candidate = byId.get(id); return candidate ? [candidate] : []; });
    const remaining = digestPlan.recommended.filter((candidate) => !digestSelected.includes(candidate.articleId));
    return [...chosen, ...remaining];
  }, [digestPlan, digestSelected]);
  const selectedText = selectedArticle ? (readMode === "excerpt" ? selectedArticle.excerpt : selectedArticle.contentText || selectedArticle.excerpt) : "";
  const navItems: Array<{ id: Section; label: string; icon: typeof Inbox; count?: number }> = [
    { id: "news", label: "Новости", icon: Inbox, count: unreadTotal },
    { id: "digest", label: "Дайджест", icon: Newspaper },
    { id: "drafts", label: "Черновики", icon: FileText, count: drafts.length },
    { id: "sources", label: "Источники", icon: Archive, count: feeds.length },
    { id: "settings", label: "Настройки", icon: Settings2 },
  ];

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-mark"><span>Y</span><span className="brand-dot" /></div><div><div className="brand-name">YaMinion</div><div className="brand-caption">Помощник редакции</div></div><button className="mobile-close" onClick={() => setMobileNav(false)} aria-label="Закрыть меню"><X size={18} /></button></div>
      <nav className="side-nav" aria-label="Основная навигация">{navItems.map(({ id, label, icon: Icon, count: badge }) => <button key={id} className={`nav-item ${section === id ? "nav-active" : ""}`} onClick={() => { setSection(id); setMobileNav(false); if (id !== "news") { setSelectedArticle(null); setIsMobileList(true); } }}><Icon size={18} strokeWidth={1.8} /><span>{label}</span>{typeof badge === "number" && badge > 0 && <span className={`nav-count ${id === "news" ? "count-pink" : ""}`}>{badge > 99 ? "99+" : badge}</span>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="local-status"><span className="local-dot" /><div><strong>Локальное хранилище</strong><span>данные остаются у вас</span></div></div></div>
    </aside>
    {mobileNav && <button className="mobile-scrim" aria-label="Закрыть меню" onClick={() => setMobileNav(false)} />}

    <main className="main-area">
      <header className="topbar">
        <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Открыть меню"><Menu size={20} /></button>
        <div className="topbar-title"><h1>{navItems.find((item) => item.id === section)?.label}</h1></div>
        {section === "news" && <div className="topbar-actions"><span className="unread-chip"><span className="unread-dot" />{formatNumber(unreadTotal)} непрочитано</span><Button variant="primary" onClick={() => void refreshAll()} disabled={refreshing}><RefreshCw size={16} className={refreshing ? "spin" : ""} />{refreshing ? "Обновляю…" : "Обновить"}</Button><span className="last-sync">{lastRefresh ? `Обновлено ${relativeDate(lastRefresh)}` : ""}</span></div>}
        {section !== "news" && <div className="topbar-actions"><span className="model-chip"><span className={`provider-dot ${settings.groqConfigured ? "provider-ready" : ""}`} />Groq {settings.model ? `· ${settings.model}` : "· модель не выбрана"}</span></div>}
      </header>

      {error && <div className="error-banner"><CircleAlert size={18} /><span>{error}</span><Button variant="quiet" onClick={() => void loadInitial()}>Повторить</Button></div>}

      {section === "news" && <div className={`news-workspace ${selectedArticle && !isMobileList ? "reader-open" : ""}`}>
        <section className={`feed-column ${selectedArticle && !isMobileList ? "mobile-hidden" : ""}`}>
          <div className="feed-toolbar"><label className="search-field"><Search size={17} aria-hidden="true" /><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Поиск в архиве" aria-label="Поиск по заголовкам и тексту" />{searchInput && <button type="button" onClick={() => setSearchInput("")} aria-label="Очистить поиск" title="Очистить поиск"><X size={15} /></button>}</label></div>
          <div className="filter-row">{(["all", "unread", "read", "saved"] as FilterKind[]).map((item) => <button key={item} className={`filter-chip ${filter === item ? "filter-selected" : ""}`} onClick={() => { setFilter(item); setPage(0); }}>{item === "all" ? "Все" : item === "unread" ? "Непрочитанные" : item === "read" ? "Прочитанные" : "Сохранённые"}{item === "unread" && unreadHere > 0 && <span>{unreadHere}</span>}</button>)}</div>
          <div className="list-controls"><select value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)} aria-label="Фильтр по источнику"><option value="">Все источники</option>{feeds.map((feed) => <option key={feed.id} value={feed.id}>{feed.name}</option>)}</select><select value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} aria-label="Период"><option value="all">Любой период</option><option value="today">Сегодня</option><option value="24h">Последние 24 часа</option><option value="week">Последние 7 дней</option></select><select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Сортировка"><option value="newest">Сначала новые</option><option value="oldest">Сначала старые</option></select><button className="bulk-read" onClick={() => void markCurrentRead()} disabled={!unreadHere} aria-label="Отметить все прочитанными" title="Отметить все публикации текущей подборки прочитанными"><CheckCheck size={17} />Отметить все прочитанными</button></div>
          <div className="list-summary"><span>{search || sourceFilter ? `${formatNumber(articleTotal)} результатов` : `${formatNumber(articleTotal)} публикаций в архиве`}</span>{listLoading && <LoaderCircle size={14} className="spin muted" />}</div>
          {bulkUndo.length > 0 && <div className="undo-banner"><span>Изменено статусов: {bulkUndo.length}</span><button onClick={() => void undoBulk()}><RotateCcw size={13} />Отменить последнее действие</button></div>}
          <div className="article-list" aria-label="Список публикаций">
            {loading && <div className="skeleton-list">{[0, 1, 2, 3].map((item) => <div className="skeleton-card" key={item}><i /><i /><i /></div>)}</div>}
            {!loading && !articleList.length && <div className="empty-state list-empty"><div className="empty-icon"><Inbox size={22} /></div><strong>{feeds.length ? "Публикаций не найдено" : "Архив пока пуст"}</strong><p>{feeds.length ? "Измените фильтры или добавьте RSS-источник." : "Добавьте RSS/Atom-ленту, чтобы начать собирать редакционный архив."}</p>{!feeds.length && <Button variant="primary" onClick={() => setSection("sources")}><Plus size={16} />Добавить источник</Button>}</div>}
            {articleList.map((article) => <button key={article.id} className={`article-card ${selectedArticle?.id === article.id ? "article-card-active" : ""} ${!article.readAt ? "article-unread" : ""}`} onClick={() => void loadSelected(article.id)}>
              <div className="article-card-top"><span className="source-name">{article.sources?.[0]?.name || "Архивный источник"}</span><span className="card-time">{dateLabel(article.publishedAt || article.fetchedAt)}</span></div>
              <div className="article-card-content">{article.imageUrl && <div className="article-thumb" style={{ backgroundImage: `url("${article.imageUrl.replaceAll('"', "%22")}")` }} aria-label="Миниатюра статьи" />}{!article.readAt && <span className="article-dot" />}</div>
              <h3>{article.title}</h3><p className="article-excerpt">{article.excerpt || "Краткое описание в ленте отсутствует."}</p>
              <div className="article-card-bottom"><span className={`text-status ${["full", "loaded"].includes(article.extractionStatus) ? "text-ready" : "text-partial"}`}>{["full", "loaded"].includes(article.extractionStatus) ? <Check size={12} /> : <FileText size={12} />}{article.extractionStatus === "loaded" ? "Полный текст загружен" : article.extractionStatus === "full" ? "Полный текст RSS" : "Анонс"}</span>{article.savedAt && <Bookmark size={14} className="saved-mark" fill="currentColor" />}</div>
            </button>)}
            {!loading && hasMore && <button className="load-more" onClick={() => setPage((current) => current + 1)} disabled={listLoading}>Загрузить ещё публикации <ChevronDown size={15} /></button>}
          </div>
          <div className="list-footnote">{formatNumber(unreadTotal)} непрочитанных <span>·</span> архив не очищается автоматически</div>
        </section>

        <section className={`reader-column ${!selectedArticle || isMobileList ? "reader-placeholder" : ""}`}>
          {!selectedArticle && <div className="reader-welcome"><div className="welcome-art"><div className="welcome-card welcome-card-back" /><div className="welcome-card welcome-card-front"><span className="welcome-line pink-line" /><span className="welcome-line" /><span className="welcome-line short" /><div className="welcome-orbit"><Sparkles size={18} /></div></div></div><div className="eyebrow">ВАШ РЕДАКТОРСКИЙ ПОТОК</div><h2>Сначала факты.<br /><em>Потом формулировки.</em></h2><p>Выберите публикацию в ленте, чтобы прочитать материал, загрузить полный текст и подготовить черновик для социальных сетей.</p><div className="welcome-shortcuts"><span><kbd>R</kbd> прочитано</span><span><kbd>S</kbd> сохранить</span><span><kbd>Esc</kbd> закрыть статью</span></div></div>}
          {selectedArticle && <article className="reader-article">
            <div className="reader-back-row"><button className="back-to-list" onClick={closeArticle}><ArrowLeft size={16} />К ленте</button><div className="reader-actions"><button className="icon-button" title={selectedArticle.readAt ? "Вернуть в непрочитанные (R)" : "Отметить прочитанной (R)"} onClick={() => void updateArticle(selectedArticle.id, { read: !selectedArticle.readAt })}>{selectedArticle.readAt ? <CheckCheck size={17} /> : <Check size={17} />}</button><button className={`icon-button ${selectedArticle.savedAt ? "saved-action" : ""}`} title="Сохранить / убрать из сохранённых (S)" onClick={() => void updateArticle(selectedArticle.id, { saved: !selectedArticle.savedAt })}><Bookmark size={17} fill={selectedArticle.savedAt ? "currentColor" : "none"} /></button><a className="icon-button" href={selectedArticle.url} target="_blank" rel="noreferrer" title="Открыть оригинал на сайте"><ExternalLink size={17} /></a></div></div>
            <div className="reader-meta"><span className="reader-source">{selectedArticle.sources?.map((source) => source.name).join(" · ") || "Источник удалён"}</span><span className="meta-dot">·</span><span>{fullDate(selectedArticle.publishedAt || selectedArticle.fetchedAt)}</span></div>
            <h2 className="reader-title">{selectedArticle.title}</h2>
            {selectedArticle.imageUrl && <div className="reader-hero-image" style={{ backgroundImage: `url("${selectedArticle.imageUrl.replaceAll('"', "%22")}")` }} />}
            <div className="reader-source-link"><ExternalLink size={14} /><a href={selectedArticle.url} target="_blank" rel="noreferrer">Оригинал публикации</a><button onClick={() => void copyText(selectedArticle.url)} title="Скопировать ссылку"><Copy size={13} /></button></div>
            <div className="extraction-bar"><span className={`extraction-dot ${["loaded", "full"].includes(selectedArticle.extractionStatus) ? "dot-ok" : selectedArticle.extractionStatus === "error" ? "dot-error" : "dot-warning"}`} /><div><strong>{selectedArticle.extractionStatus === "loaded" ? "Полный текст загружен" : selectedArticle.extractionStatus === "full" ? "В RSS найден полный текст" : selectedArticle.extractionStatus === "loading" ? "Загружаю полный текст…" : selectedArticle.extractionStatus === "error" ? "Не удалось извлечь полный текст" : "В архиве сохранён только анонс"}</strong><span>{selectedArticle.extractionMessage || (selectedArticle.extractionStatus === "loaded" ? "Материал сохранён локально и готов к редакционной работе." : selectedArticle.extractionStatus === "full" ? "Содержимое статьи поступило из полной RSS-записи." : "ИИ не получит короткий анонс без вашего отдельного подтверждения.")}</span></div>{selectedArticle.extractionStatus !== "loading" && <Button variant="secondary" onClick={() => void extractFullText()} disabled={extracting}>{extracting ? <LoaderCircle size={15} className="spin" /> : <CloudDownload size={15} />}{selectedArticle.extractionStatus === "loaded" ? "Загрузить заново" : "Загрузить полный текст"}</Button>}</div>
            <div className="reader-tabs"><button className={readMode === "full" ? "reader-tab-active" : ""} onClick={() => setReadMode("full")}>Полный текст</button><button className={readMode === "excerpt" ? "reader-tab-active" : ""} onClick={() => setReadMode("excerpt")}>Анонс RSS</button><span className="reader-char-count">{formatNumber(graphemes(selectedText))} знаков</span></div>
            <div className="reader-body">{selectedText ? selectedText.split(/\n\s*\n/).map((paragraph, index) => <p key={`${index}-${paragraph.slice(0, 18)}`}>{paragraph}</p>) : <p className="muted">В RSS нет текста публикации. Откройте оригинал или загрузите статью с сайта.</p>}</div>
            <div className="source-copy-row"><Button variant="quiet" onClick={() => void copyText(selectedText || selectedArticle.excerpt)}><Copy size={14} />Скопировать исходный текст</Button>{selectedArticle.author && <span>Автор: {selectedArticle.author}</span>}</div>
            <div className="ai-workbench"><div className="workbench-heading"><div><span className="eyebrow">РУЧНОЙ ЗАПУСК</span><h3>Подготовить публикацию</h3></div><span className="provider-caption"><span className={`provider-dot ${settings.groqConfigured ? "provider-ready" : ""}`} />Groq {settings.model ? `· ${settings.model}` : "· выберите модель в настройках"}</span></div>
              {!settings.groqConfigured && <div className="notice notice-warn"><CircleAlert size={16} /><span>AI-провайдер не настроен. Сохраните Groq API Key и выберите модель в настройках.</span><button onClick={() => setSection("settings")}>Настроить</button></div>}
              {!settings.groqConfigured && <div className="ai-buttons"><Button variant="primary" disabled><Zap size={16} />Подготовить для X</Button><Button variant="secondary" disabled><Send size={16} />Подготовить для Telegram</Button></div>}
              {settings.groqConfigured && <div className="ai-buttons"><Button variant="primary" onClick={() => void generate("x")} disabled={!!generating || !settings.model}><Zap size={16} />{generating === "x" ? <><LoaderCircle size={15} className="spin" />Генерирую…</> : "Подготовить для X"}</Button><Button variant="secondary" onClick={() => void generate("telegram")} disabled={!!generating || !settings.model}><Send size={16} />{generating === "telegram" ? <><LoaderCircle size={15} className="spin" />Генерирую…</> : "Подготовить для Telegram"}</Button>{generating && <Button variant="quiet" onClick={() => aiAbort?.abort()}><X size={14} />Отменить</Button>}</div>}
              {!(["full", "loaded"].includes(selectedArticle.extractionStatus) && (selectedArticle.contentText || "").length >= 500) && <label className="excerpt-confirm"><input type="checkbox" checked={allowExcerpt} onChange={(event) => setAllowExcerpt(event.target.checked)} /><span>Я понимаю, что доступен только неполный текст, и разрешаю обработать анонс. Результат будет отмечен как неполный источник.</span></label>}
              <p className="workbench-note">Операция выполняется только по нажатию. Текст отправляется выбранной модели Groq, автоматически не публикуется. Ключ хранится только в локальном конфигурационном файле.</p>
            </div>
            {activeDraft && <div className="generated-editor"><div className="generated-heading"><div><span className="eyebrow">ЧЕРНОВИК · {activeDraft.type === "x" ? "X / TWITTER" : "TELEGRAM"}</span><strong>Редактируемый результат</strong></div><button className="icon-button" onClick={() => void resetDraft(activeDraft)} title="Вернуть исходный результат ИИ"><RotateCcw size={16} /></button></div><textarea className="draft-textarea" value={draftText} onChange={(event) => setDraftText(event.target.value)} aria-label="Текст черновика" />
                <div className="draft-toolbar"><span className={`counter ${activeDraft.type === "x" && graphemes(draftText) > settings.xLimit ? "counter-over" : ""}`}>{formatNumber(graphemes(draftText))}{activeDraft.type === "x" ? ` / ${settings.xLimit}` : " знаков"}</span><span className="draft-model">Groq · {activeDraft.model}</span></div>
                {activeDraft.warnings?.map((warning) => <div className="notice notice-warn compact" key={warning}><CircleAlert size={14} />{warning}</div>)}
                <div className="draft-actions"><Button onClick={() => void saveDraft(activeDraft, draftText)} variant="primary"><Check size={15} />Сохранить</Button><Button onClick={() => void copyText(draftText)}><Copy size={15} />Копировать</Button><Button onClick={() => void copyText(draftText, true, selectedArticle.url)}><ExternalLink size={15} />Скопировать со ссылкой</Button><Button onClick={() => void generate(activeDraft.type === "x" ? "x" : "telegram")} disabled={!!generating}><RotateCcw size={15} />Повторить</Button></div></div>}
          </article>}
        </section>
      </div>}

      {section === "sources" && <section className="page-content sources-page"><div className="page-intro"><div><span className="eyebrow">RSS / ATOM</span><h2>Ваши источники</h2><p>Каждая лента обновляется независимо. Ошибка одного сайта не затрагивает сохранённые публикации и другие источники.</p></div><Button variant="primary" onClick={() => void refreshAll()} disabled={refreshing}><RefreshCw size={16} className={refreshing ? "spin" : ""} />Обновить все источники</Button></div>
        <div className="source-add-card"><div className="card-title-row"><div className="small-icon-box"><Plus size={18} /></div><div><h3>Добавить RSS/Atom-ленту</h3><p>Сначала проверьте URL и формат, затем сохраните источник.</p></div></div><form onSubmit={feedPreview ? addFeed : loadFeedPreview} className="source-form"><label className="form-field"><span>Адрес RSS или Atom</span><input type="url" value={feedForm.url} onChange={(event) => { setFeedForm({ ...feedForm, url: event.target.value }); setFeedPreview(null); }} placeholder="https://example.com/feed.xml" required /></label><label className="form-field"><span>Название в приложении <small>необязательно</small></span><input value={feedForm.name} onChange={(event) => setFeedForm({ ...feedForm, name: event.target.value })} placeholder="Название источника" /></label>{feedPreview && <label className="form-field"><span>Проверенное название</span><input value={feedForm.name || String(feedPreview.title || "")} onChange={(event) => setFeedForm({ ...feedForm, name: event.target.value })} placeholder={String(feedPreview.title || "Название RSS")}/></label>}
            <div className="source-form-footer">{feedPreview && <div className="preview-result"><CircleCheck size={17} /><div><strong>{String(feedPreview.title)} · {String(feedPreview.format)}</strong><span>{String(feedPreview.found)} публикаций найдено · {String(feedPreview.url)}</span></div></div>}<Button type="submit" variant={feedPreview ? "primary" : "secondary"} disabled={previewBusy || feedBusy === "new"}>{previewBusy || feedBusy === "new" ? <LoaderCircle size={15} className="spin" /> : feedPreview ? <Plus size={16} /> : <Search size={15} />}{previewBusy ? "Проверяю…" : feedBusy === "new" ? "Сохраняю…" : feedPreview ? "Сохранить источник" : "Проверить ленту"}</Button></div></form></div>
        <div className="source-list-heading"><div><h3>Подключённые ленты <span>{feeds.length}</span></h3><p>В архиве {formatNumber(articleTotal)} публикаций</p></div></div>
        {!feeds.length && <div className="empty-state source-empty"><div className="empty-icon"><Archive size={22} /></div><strong>Источники ещё не добавлены</strong><p>Добавьте RSS или Atom, чтобы наполнить архив материалами редакции.</p></div>}
        <div className="source-list">{feeds.map((feed) => <div className="source-card" key={feed.id}>
          <div className="source-card-main"><div className={`source-status-mark ${feed.enabled ? "mark-enabled" : "mark-disabled"}`}><Newspaper size={18} /></div><div className="source-primary"><div className="source-name-line"><h3>{feed.name}</h3><StatusPill tone={feed.enabled ? "green" : "neutral"}>{feed.enabled ? "Активен" : "Отключён"}</StatusPill><StatusPill>{feed.format}</StatusPill>{feed.lastError && <StatusPill tone="red">Ошибка обновления</StatusPill>}</div><a href={feed.url} target="_blank" rel="noreferrer">{feed.url}<ExternalLink size={12} /></a>{feed.lastError && <div className="source-error"><CircleAlert size={14} />{feed.lastError}</div>}{editingFeed === feed.id && <div className="source-edit-form"><input aria-label="Название источника" value={editingFeedForm.name} onChange={(event) => setEditingFeedForm({ ...editingFeedForm, name: event.target.value })} /><input aria-label="URL источника" value={editingFeedForm.url} onChange={(event) => setEditingFeedForm({ ...editingFeedForm, url: event.target.value })} /><Button variant="primary" onClick={() => void feedAction(feed, "save")} disabled={feedBusy === feed.id}>Сохранить</Button><Button onClick={() => setEditingFeed(null)}>Отмена</Button></div>}</div>
            <div className="source-stats"><div><strong>{formatNumber(feed.articleCount || 0)}</strong><span>в архиве</span></div><div><strong>{formatNumber(feed.unreadCount || 0)}</strong><span>непрочитано</span></div><div><strong>{relativeDate(feed.lastSuccessAt)}</strong><span>последнее успешное обновление</span></div></div>
            <div className="source-card-actions"><button className="icon-button" title="Обновить источник" onClick={() => void feedAction(feed, "sync")} disabled={feedBusy === feed.id}>{feedBusy === feed.id ? <LoaderCircle size={16} className="spin" /> : <RefreshCw size={16} />}</button><button className="icon-button" title="Отметить все публикации источника прочитанными" onClick={() => void markSourceRead(feed)} disabled={!feed.unreadCount}><CheckCheck size={16} /></button>{feed.nextOlderPage && <button className="icon-button" title="Загрузить более старые публикации" onClick={() => void feedAction(feed, "older")} disabled={feedBusy === feed.id}><CloudDownload size={16} /></button>}<button className="icon-button" title={feed.enabled ? "Отключить источник" : "Включить источник"} onClick={() => void feedAction(feed, "toggle")}><span className={`toggle-mini ${feed.enabled ? "toggle-on" : ""}`} /></button><button className="icon-button" title="Редактировать" onClick={() => { setEditingFeed(feed.id); setEditingFeedForm({ name: feed.name, url: feed.url }); }}><Settings2 size={16} /></button><button className="icon-button danger-icon" title="Удалить источник" onClick={() => void feedAction(feed, "delete")}><Trash2 size={16} /></button></div>
          </div>{(feed.oldestPublishedAt || feed.latestPublishedAt) && <div className="source-range"><Clock3 size={13} />Диапазон архива: {dateLabel(feed.oldestPublishedAt)} — {dateLabel(feed.latestPublishedAt)}{feed.nextOlderPage ? <span> · доступны старые страницы</span> : null}</div>}
        </div>)}</div>
        <div className="privacy-note"><CircleAlert size={16} /><span>RSS и тексты хранятся в локальной базе. Источники не подключаются к внешним прокси, а обновление RSS никогда не вызывает ИИ.</span></div>
      </section>}

      {section === "digest" && <section className="page-content digest-page"><div className="page-intro digest-intro"><div><span className="eyebrow">АРХИВ → РЕДАКТОРСКИЙ ОТБОР</span><h2>Дайджест начинается с отбора</h2><p>Саммари статей сохраняются и кэшируются. Сначала ИИ ранжирует материалы по отдельности, затем вы утверждаете состав и только после этого собираете сводку.</p></div><div className="digest-badge"><Sparkles size={17} /><span>ручной запуск</span></div></div>
        <div className="digest-controls-card"><div className="digest-control-head"><div><h3>Параметры периода</h3><p>Публикации выбираются из локального архива, не из текущего содержимого RSS.</p></div><StatusPill tone={digestCount ? "pink" : "neutral"}>{formatNumber(digestCount)} публикаций</StatusPill></div>
          <div className="digest-form-grid"><label className="form-field"><span>Период · {settings.timezone || "Europe/Moscow"}</span><select value={period} onChange={(event) => setPeriod(event.target.value)}><option value="today">Сегодня</option><option value="24h">Последние 24 часа</option><option value="yesterday">Вчера</option><option value="3d">Последние 3 дня</option><option value="7d">Последние 7 дней</option><option value="custom">Произвольный период</option></select></label>{period === "custom" && <><label className="form-field"><span>Начало</span><input type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} /></label><label className="form-field"><span>Конец</span><input type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} /></label></>}<label className="form-field"><span>Количество рекомендаций</span><select value={topN} onChange={(event) => setTopN(Number(event.target.value))}>{[3, 5, 7, 10, 12, 15, 20].map((number) => <option key={number} value={number}>{number} материалов</option>)}</select></label></div>
          <div className="digest-source-select"><span>Источники</span><div className="source-check-list"><label><input type="checkbox" checked={digestSources.length === 0} onChange={() => setDigestSources([])} />Все источники</label>{feeds.map((feed) => <label key={feed.id}><input type="checkbox" checked={digestSources.includes(feed.id)} onChange={() => setDigestSources((current) => current.includes(feed.id) ? current.filter((id) => id !== feed.id) : [...current, feed.id])} />{feed.name}</label>)}</div></div>
          {!digestCount && <div className="notice notice-warn"><CircleAlert size={16} /><span>В архиве нет публикаций за этот период. Проверьте диапазон или сначала обновите RSS-источники.</span></div>}
          <div className="digest-actions-row"><div className="digest-model-note"><span className={`provider-dot ${settings.groqConfigured ? "provider-ready" : ""}`} />{settings.model ? `Groq · ${settings.model}` : "Модель не выбрана"}<span>· ссылки добавляются архивом</span></div><Button variant="primary" onClick={() => void prepareDigest()} disabled={digestBusy || !digestCount || !settings.groqConfigured}>{digestBusy ? <><LoaderCircle size={16} className="spin" />Обрабатываю статьи…</> : <><Sparkles size={16} />Подготовить дайджест</>}</Button></div>
          {digestBusy && <div className="digest-progress"><div className="progress-track"><span /></div><div><strong>Этап 1 из 2 · Анализ архивных материалов</strong><span>Запросы ограничены двумя параллельными задачами. Готовые саммари берутся из кэша. ИИ не запускается в фоне.</span></div><Button variant="quiet" onClick={() => digestAbort?.abort()}>Отменить</Button></div>}
        </div>
        {digestPlan && <>
          <div className="digest-metrics"><div><strong>{digestPlan.totalFound}</strong><span>найдено в архиве</span></div><div><strong>{digestPlan.processed}</strong><span>обработано</span></div><div><strong>{digestPlan.cacheHits}</strong><span>из кэша</span></div><div><strong>{digestPlan.newAiRequests}</strong><span>новых AI-запросов</span></div><div><strong>{digestPlan.excluded.length}</strong><span>исключено</span></div></div>
          {digestPlan.warning && <div className="notice notice-warn digest-warning"><CircleAlert size={17} /><span>{digestPlan.warning}</span></div>}
          <div className="digest-candidate-head"><div><span className="eyebrow">ЭТАП 2 · РЕДАКТОРСКИЙ СПИСОК</span><h3>Рекомендованные новости <span>{digestSelected.length} выбрано</span></h3><p>Снимите флажок, чтобы исключить новость. Порядок меняется стрелками.</p></div><Button variant="primary" onClick={() => void composeDigest()} disabled={digestBusy || !digestSelected.length}><Sparkles size={15} />{digestBusy ? "Собираю…" : "Собрать дайджест"}</Button></div>
          <div className="candidate-list">{digestCandidates.map((candidate, index) => <div className={`candidate-card ${digestSelected.includes(candidate.articleId) ? "candidate-selected" : ""}`} key={candidate.articleId}><label className="candidate-check"><input type="checkbox" checked={digestSelected.includes(candidate.articleId)} onChange={() => toggleDigestId(candidate.articleId)} /></label><div className="importance-score"><strong>{candidate.importance_score ?? "—"}</strong><span>важность</span></div><div className="candidate-main"><div className="candidate-meta"><StatusPill tone="pink">{candidate.category || "Новость"}</StatusPill><span>{candidate.sourceNames?.join(" · ") || "Архив"}</span><span>{dateLabel(candidate.publishedAt)}</span></div><h4>{candidate.title}</h4><p>{candidate.main_fact || candidate.summary}</p>{candidate.audience_impact && <div className="candidate-impact"><strong>Значение:</strong> {candidate.audience_impact}</div>}{candidate.uncertainties?.length ? <div className="candidate-uncertainty"><CircleAlert size={13} />{candidate.uncertainties.join(" · ")}</div> : null}<a href={candidate.url} target="_blank" rel="noreferrer">Оригинал <ExternalLink size={12} /></a></div><div className="candidate-order"><button title="Переместить выше" onClick={() => moveDigest(candidate.articleId, -1)} disabled={!digestSelected.includes(candidate.articleId) || index === 0}><ArrowUp size={15} /></button><button title="Переместить ниже" onClick={() => moveDigest(candidate.articleId, 1)} disabled={!digestSelected.includes(candidate.articleId) || index === digestPlan.recommended.length - 1}><ArrowDown size={15} /></button></div></div>)}</div>
          {digestPlan.excluded.length > 0 && <details className="excluded-details"><summary>Исключено из подборки: {digestPlan.excluded.length}</summary><div>{digestPlan.excluded.slice(0, 30).map((item) => <div key={item.id}><strong>{item.title}</strong><span>{item.reason}</span></div>)}</div></details>}
        </>}
        {digestDraft && <div className="digest-editor-card"><div className="generated-heading"><div><span className="eyebrow">ГОТОВЫЙ ДАЙДЖЕСТ · {digestDraft.periodLabel}</span><strong>Редактор публикации</strong></div><Button variant="quiet" onClick={() => void resetDraft(digestDraft)} title="Вернуть исходный результат"><RotateCcw size={15} />Восстановить ИИ</Button></div><textarea className="digest-final-text" value={digestText} onChange={(event) => setDigestText(event.target.value)} aria-label="Итоговый текст дайджеста"/><div className="draft-toolbar"><span>{formatNumber(graphemes(digestText))} знаков</span><span className="draft-model">Groq · {digestDraft.model}</span></div><div className="draft-actions"><Button variant="primary" onClick={() => void saveDraft(digestDraft, digestText)}><Check size={15} />Сохранить</Button><Button onClick={() => void copyText(digestText)}><Copy size={15} />Копировать</Button><Button onClick={() => void copyText(digestText, true)}><ExternalLink size={15} />Копировать со ссылками</Button></div></div>}
      </section>}

      {section === "drafts" && <section className="page-content drafts-page"><div className="page-intro"><div><span className="eyebrow">СОХРАНЁННЫЕ РЕЗУЛЬТАТЫ</span><h2>Черновики редакции</h2><p>Каждый результат сохраняется локально. Изменения можно редактировать, копировать или вернуть к исходной версии ИИ.</p></div><StatusPill>{drafts.length} черновиков</StatusPill></div>
        {!drafts.length && <div className="empty-state drafts-empty"><div className="empty-icon"><FileText size={22} /></div><strong>Черновиков пока нет</strong><p>Подготовленные публикации и собранные дайджесты появятся здесь.</p><Button variant="primary" onClick={() => setSection("news")}>Открыть новости</Button></div>}
        {drafts.length > 0 && <div className="draft-workspace"><div className="draft-list">{drafts.map((draft) => <button key={draft.id} className={`draft-list-item ${activeDraft?.id === draft.id ? "draft-item-active" : ""}`} onClick={() => { setActiveDraft(draft); setDraftText(draft.text); setDigestDraft(draft.type === "digest" ? draft : null); setDigestText(draft.text); }}><span className={`draft-type-icon type-${draft.type}`}>{draft.type === "x" ? <Zap size={16} /> : draft.type === "telegram" ? <Send size={16} /> : <Newspaper size={16} />}</span><span className="draft-list-copy"><strong>{draft.articleTitle || draft.periodLabel || "Без названия"}</strong><span>{draft.type === "x" ? "X / Twitter" : draft.type === "telegram" ? "Telegram" : `Дайджест · ${draft.periodLabel || "период"}`}</span><span className="draft-list-date">{dateLabel(draft.updatedAt || draft.createdAt)}</span></span>{draft.manuallyEdited && <span className="edited-indicator" title="Изменён вручную">Изменён</span>}</button>)}</div>
          {activeDraft && <div className="draft-edit-panel"><div className="draft-edit-heading"><div><span className="eyebrow">{activeDraft.type === "x" ? "X / TWITTER" : activeDraft.type === "telegram" ? "TELEGRAM" : "ДАЙДЖЕСТ"} · {activeDraft.provider} · {activeDraft.model}</span><h3>{activeDraft.articleTitle || activeDraft.periodLabel || "Черновик"}</h3><span>Создан {fullDate(activeDraft.createdAt)}</span></div><button className="icon-button danger-icon" title="Удалить черновик" onClick={async () => { if (!window.confirm("Удалить этот черновик?")) return; await request("draft", { method: "DELETE", body: { id: activeDraft.id } }); setDrafts((current) => current.filter((item) => item.id !== activeDraft.id)); setActiveDraft(null); setToast("Черновик удалён."); }}><Trash2 size={17} /></button></div><textarea className="draft-textarea draft-textarea-large" value={draftText} onChange={(event) => setDraftText(event.target.value)} aria-label="Редактор черновика"/><div className="draft-toolbar"><span className={`counter ${activeDraft.type === "x" && graphemes(draftText) > settings.xLimit ? "counter-over" : ""}`}>{formatNumber(graphemes(draftText))}{activeDraft.type === "x" ? ` / ${settings.xLimit}` : " знаков"}</span><span className="draft-model">{activeDraft.manuallyEdited ? "Есть ручные изменения" : "Исходная версия ИИ"}</span></div>{activeDraft.warnings?.map((warning) => <div className="notice notice-warn compact" key={warning}><CircleAlert size={14} />{warning}</div>)}<div className="draft-actions"><Button variant="primary" onClick={() => void saveDraft(activeDraft, draftText)}><Check size={15} />Сохранить</Button><Button onClick={() => void copyText(draftText)}><Copy size={15} />Копировать</Button><Button onClick={() => void copyText(draftText, true, activeDraft.sourceUrl)}><ExternalLink size={15} />Копировать со ссылкой</Button><Button onClick={() => void resetDraft(activeDraft)}><RotateCcw size={15} />Исходный ИИ</Button>{activeDraft.articleId && <Button onClick={() => { setSection("news"); void loadSelected(activeDraft.articleId!); }}><ArrowRight size={15} />К статье</Button>}</div></div>}
          {!activeDraft && <div className="draft-edit-empty"><FileText size={26} /><span>Выберите черновик слева, чтобы редактировать текст.</span></div>}</div>}
      </section>}

      {section === "settings" && <section className="page-content settings-page"><div className="page-intro"><div><span className="eyebrow">ЛОКАЛЬНАЯ КОНФИГУРАЦИЯ</span><h2>Настройки YaMinion</h2><p>Провайдеры, редакционные правила, чтение и резервное копирование находятся под вашим контролем.</p></div></div>
        <div className="settings-tabs"><button className="settings-tab-active">AI и генерация</button><button onClick={() => document.getElementById("prompt-editor")?.scrollIntoView({ behavior: "smooth" })}>Промпты</button><button onClick={() => document.getElementById("storage-settings")?.scrollIntoView({ behavior: "smooth" })}>Данные и RSS</button></div>
        <div className="settings-grid"><div className="settings-main-column">
          <div className="settings-card"><div className="settings-card-title"><div className="settings-icon pink-icon"><Sparkles size={18} /></div><div><h3>AI-провайдер · Groq</h3><p>Запросы идут через локальный backend. Модель не зашита и выбирается из динамического списка.</p></div><StatusPill tone={settings.groqConfigured ? "green" : "amber"}>{settings.groqConfigured ? "Ключ сохранён" : "Не настроено"}</StatusPill></div>
            <div className="form-field"><span>Groq API Key <small>никогда не отправляется в браузер или экспорт</small></span><div className="secret-input"><input type={showApiKey ? "text" : "password"} value={apiKeyInput} onChange={(event) => setApiKeyInput(event.target.value)} placeholder={settings.groqConfigured ? settings.groqKeyMask : "Вставьте ключ из Groq Console"} autoComplete="new-password" /><button type="button" onClick={() => setShowApiKey((value) => !value)}>{showApiKey ? "Скрыть" : "Показать"}</button></div><small className="field-help">Получить ключ можно на <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">console.groq.com/keys <ExternalLink size={11} /></a>. Ключ хранится в локальном файле с правами доступа только владельцу.</small></div>
            <div className="settings-actions"><Button variant="primary" onClick={() => void saveSettings({ groqApiKey: apiKeyInput })} disabled={!apiKeyInput.trim()}><Check size={15} />Сохранить ключ</Button>{settings.groqConfigured && <Button variant="danger" onClick={() => { if (window.confirm("Удалить локально сохранённый Groq API Key?")) void saveSettings({ deleteGroqKey: true }); }}><Trash2 size={15} />Удалить ключ</Button>}<Button onClick={() => void testGroq()} disabled={!settings.groqConfigured || !modelInput || testingGroq}>{testingGroq ? <LoaderCircle size={15} className="spin" /> : <Zap size={15} />}Проверить подключение</Button></div>
            <div className="model-selector"><div className="form-field"><span>Доступные модели <small>список загружается из Groq API</small></span><div className="model-row"><select value={modelInput} onChange={(event) => { setModelInput(event.target.value); }}><option value="">Выберите модель…</option>{models.map((model) => <option key={model.id} value={model.id}>{model.id}</option>)}</select><Button onClick={() => void loadModels()} disabled={!settings.groqConfigured}><RefreshCw size={15} />Обновить список</Button></div></div><div className="form-field"><span>Или вручную укажите ID модели</span><input value={modelInput} onChange={(event) => setModelInput(event.target.value)} placeholder="ID модели из Groq Console" /></div><Button variant="primary" onClick={() => void saveSettings({ model: modelInput.trim() })} disabled={!modelInput.trim() || modelInput === settings.model}><Check size={15} />{settings.model === modelInput ? `Активна: ${settings.model}` : "Сохранить модель"}</Button></div>
            <div className="privacy-note"><CircleAlert size={16} /><span>Groq — единственный сейчас реализованный AI-провайдер. При ошибке приложение не переключается на другую модель. Текст статьи отправляется только после явного нажатия кнопки генерации.</span></div>
          </div>
          <div className="settings-card"><div className="settings-card-title"><div className="settings-icon"><Zap size={18} /></div><div><h3>Параметры генерации</h3><p>Лимит X проверяется приложением по Unicode-графемам, включая пробелы и пунктуацию.</p></div></div><div className="settings-form-grid"><label className="form-field"><span>Лимит X / Twitter</span><div className="number-input"><input type="number" min={40} max={1000} value={settings.xLimit} onChange={(event) => setSettings((current) => ({ ...current, xLimit: Number(event.target.value) }))}/><span>символов</span></div></label><label className="form-field"><span>Часовой пояс дайджеста</span><input value={settings.timezone} onChange={(event) => setSettings((current) => ({ ...current, timezone: event.target.value }))} placeholder="Europe/Moscow" /></label><label className="form-field settings-span"><span>Параметры Telegram-версии</span><textarea value={settings.telegramPreferences} onChange={(event) => setSettings((current) => ({ ...current, telegramPreferences: event.target.value }))} rows={3} /></label></div><div className="settings-actions"><Button variant="primary" onClick={() => void saveSettings({ xLimit: settings.xLimit, timezone: settings.timezone, telegramPreferences: settings.telegramPreferences })}><Check size={15} />Сохранить параметры</Button></div></div>
          <div className="settings-card" id="prompt-editor"><div className="settings-card-title"><div className="settings-icon pink-icon"><FileText size={18} /></div><div><h3>Редактор промптов</h3><p>Поставка хранится в Markdown-файлах проекта, ваши версии — в локальной базе.</p></div><StatusPill tone={prompts[promptActive]?.isOverride ? "pink" : "neutral"}>{prompts[promptActive]?.isOverride ? "Есть переопределение" : "Стандартная версия"}</StatusPill></div>
            <div className="prompt-tabs">{[{ id: "style", name: "Style Guide" }, { id: "x", name: "X / Twitter" }, { id: "telegram", name: "Telegram" }, { id: "digest", name: "Дайджест" }].map((item) => <button key={item.id} className={promptActive === item.id ? "prompt-tab-active" : ""} onClick={() => setPromptActive(item.id)}>{item.name}</button>)}</div>
            <div className="prompt-meta"><span>Файл: <code>{promptActive === "style" ? "prompts/_style_guide.md" : `prompts/${promptActive}.md`}</code></span><span>{prompts[promptActive]?.updatedAt ? `Изменён ${dateLabel(prompts[promptActive].updatedAt)}` : "Поставляемая версия"}</span></div>
            <textarea className="prompt-textarea" value={promptDraft} onChange={(event) => setPromptDraft(event.target.value)} spellCheck={false} aria-label="Текст выбранного промпта" />
            {promptDraft !== promptSaved && <div className="unsaved-note"><CircleAlert size={14} />Есть несохранённые изменения</div>}
            <details className="prompt-preview"><summary>Проверить сборку промпта с общим Style Guide</summary><pre>{`${prompts.style?.content || ""}\n\n--- ЗАДАЧА ---\n\n${promptDraft}`}</pre></details>
            <div className="settings-actions"><Button variant="primary" onClick={() => void savePrompt()} disabled={promptBusy || promptDraft === promptSaved}>{promptBusy ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}Сохранить промпт</Button><Button variant="danger" onClick={() => void resetPrompt()} disabled={promptBusy}><RotateCcw size={15} />Вернуть стандартную версию</Button></div>
          </div>
        </div>
        <aside className="settings-side-column"><div className="settings-card compact-settings"><div className="settings-card-title"><div className="settings-icon"><Inbox size={17} /></div><div><h3>Поведение читалки</h3><p>Определяйте, когда статья считается прочитанной.</p></div></div><label className="setting-check"><input type="checkbox" checked={settings.autoMarkRead} onChange={(event) => void saveSettings({ autoMarkRead: event.target.checked })}/><span><strong>Автоматически отмечать прочитанной при открытии</strong><small>По умолчанию выключено.</small></span></label><div className="setting-divider"/><div className="storage-stat"><span>Источников</span><strong>{feeds.length}</strong></div><div className="storage-stat"><span>Материалов в архиве</span><strong>{formatNumber(articleTotal)}</strong></div><div className="storage-stat"><span>Черновиков</span><strong>{drafts.length}</strong></div><div className="storage-stat"><span>Непрочитанных</span><strong>{formatNumber(unreadTotal)}</strong></div><div className="setting-divider"/><label className="setting-check"><input type="checkbox" checked={settings.cleanupEnabled} onChange={(event) => setSettings((current) => ({ ...current, cleanupEnabled: event.target.checked }))}/><span><strong>Разрешить очистку по кнопке</strong><small>Автоматического удаления нет. Архив по умолчанию сохраняется полностью.</small></span></label><div className="retention-row"><span>Срок хранения</span><input type="number" min={1} max={3650} value={settings.retentionDays} onChange={(event) => setSettings((current) => ({ ...current, retentionDays: Number(event.target.value) }))}/><span>дней</span></div><div className="settings-actions"><Button onClick={() => void saveSettings({ cleanupEnabled: settings.cleanupEnabled, retentionDays: settings.retentionDays })}><Check size={14} />Сохранить настройки архива</Button><Button variant="danger" onClick={() => void cleanupArchive()} disabled={!settings.cleanupEnabled}><Trash2 size={14} />Очистить сейчас</Button></div></div>
          <div className="settings-card compact-settings" id="storage-settings"><div className="settings-card-title"><div className="settings-icon"><Archive size={17} /></div><div><h3>Резервная копия</h3><p>Экспортируйте архив и настройки в JSON. Секреты не включаются.</p></div></div><Button variant="primary" onClick={() => void exportData()}><CloudDownload size={15} />Экспорт JSON</Button><Button onClick={() => importRef.current?.click()}><Upload size={15} />Импорт JSON</Button><input ref={importRef} type="file" accept="application/json,.json" className="visually-hidden" onChange={(event: ChangeEvent<HTMLInputElement>) => void importData(event.target.files?.[0])}/><div className="setting-divider"/><p className="side-note">Данные статей, черновики, настройки и промпты хранятся в PostgreSQL проекта. Groq API Key — отдельный локальный файл с ограниченными правами и никогда не попадает в экспорт.</p></div>
          <div className="settings-card compact-settings"><div className="settings-card-title"><div className="settings-icon"><RefreshCw size={17} /></div><div><h3>RSS-обновления</h3><p>Обновление источников запускается вручную с верхней панели.</p></div></div><p className="side-note">Фоновые запросы выключены. Используются ETag и Last-Modified, таймауты, повтор при временных ошибках и отдельная обработка каждого источника. Никаких фоновых AI-операций.</p><Button onClick={() => { setSection("sources"); }}><Archive size={15} />Открыть источники</Button></div>
        </aside></div>
      </section>}
    </main>
    {toast && <Toast message={toast} onClose={() => setToast("")} />}
  </div>;
}
