import { TELEGRAM_AI_APIS, type TelegramAiAction } from "@/types/telegramAi";

export function normalizeTelegramAiAction(value: unknown): TelegramAiAction | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const api = typeof row.api === "string" && TELEGRAM_AI_APIS.includes(row.api as TelegramAiAction["api"])
    ? row.api as TelegramAiAction["api"]
    : null;
  const status = row.status === "ready" || row.status === "needs_clarification" || row.status === "error" ? row.status : null;
  if (!api || !status) return null;
  return {
    status,
    api,
    arguments: row.arguments && typeof row.arguments === "object" ? row.arguments as Record<string, unknown> : undefined,
    question: typeof row.question === "string" ? row.question : undefined,
    missing_fields: Array.isArray(row.missing_fields) ? row.missing_fields.filter((v): v is string => typeof v === "string") : undefined,
  };
}
