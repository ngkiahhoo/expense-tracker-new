export const TELEGRAM_AI_APIS = [
  "create_expense", "create_income", "update_expense", "update_income",
  "delete_expense", "delete_income", "analyze_receipt", "list_assets",
  "list_categories", "clarify",
] as const;

export type TelegramAiApi = (typeof TELEGRAM_AI_APIS)[number];

export type TelegramAiAction = {
  status: "ready" | "needs_clarification" | "error";
  api: TelegramAiApi;
  arguments?: Record<string, unknown>;
  question?: string;
  missing_fields?: string[];
};
