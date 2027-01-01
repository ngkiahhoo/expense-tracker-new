import { createClient } from "@supabase/supabase-js";
import { createExpense, removeExpense, updateExpense } from "@/services/expenseService";
import { changePaymentInstallment, savePaymentPlan } from "@/services/paymentPlanService";
import { createIncome, removeIncome, updateIncome } from "@/services/incomeService";
import { claimTelegramUpdate, finishTelegramUpdate, getTelegramConversation, saveTelegramConversation, clearTelegramConversation } from "@/services/telegramAiStateService";
import { normalizeTelegramAiAction } from "@/utils/telegramAiAction";

export const dynamic = "force-dynamic";

const TELEGRAM_API_BASE = "https://api.telegram.org";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const API_CATALOG = `Available APIs (choose exactly one):
- create_expense: add an expense
- create_income: add income to a named Asset
- update_expense: edit an existing expense
- update_income: edit an existing income
- delete_expense: delete or undo an expense
- delete_income: delete or undo income
- analyze_receipt: read a receipt or screenshot
- list_assets: list available Assets
- list_categories: list available expense categories
- clarify: ask the user for missing or ambiguous information
Return clarify instead of guessing. Do not execute an action until all required fields are known.`;

async function recordApiCall(request: unknown, response: unknown) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return;
  try {
    let responseObject: Record<string, unknown> | null = null;
    if (response && typeof response === "object") responseObject = response as Record<string, unknown>;
    else if (typeof response === "string") {
      try {
        const parsed = JSON.parse(response) as unknown;
        if (parsed && typeof parsed === "object") responseObject = parsed as Record<string, unknown>;
      } catch { /* response is plain text */ }
    }
    const requestObject: Record<string, unknown> = request && typeof request === "object" ? { ...(request as Record<string, unknown>) } : { value: request };
    if (typeof responseObject?.api === "string") requestObject.method = responseObject.api;
    await createClient(url, key).from("api_records").insert({ request: requestObject, response, time: new Date().toISOString() });
  } catch (error) {
    console.error("Failed to record API call", error);
  }
}

type CategoryRow = {
  id: number;
  name: string;
};

type AssetRow = {
  id: number;
  name: string;
  is_main?: boolean | null;
};

type InstallmentRow = {
  id: number;
  due_date: string;
  amount: number;
  status?: string | null;
};

type PaymentPlanRow = {
  id: string;
  name: string;
  payment_installments?: InstallmentRow[] | null;
};

type ReceiptTemplateRow = {
  title: string;
  description: string;
  image_data_url: string;
};

type TelegramPhotoSize = {
  file_id: string;
  file_size?: number;
};

type TelegramUpdate = {
  update_id?: number;
  message?: {
    chat?: { id?: number | string };
    text?: string;
    caption?: string;
    photo?: TelegramPhotoSize[];
    reply_to_message?: {
      text?: string;
      photo?: TelegramPhotoSize[];
      reply_to_message?: {
        photo?: TelegramPhotoSize[];
      };
    };
  };
  callback_query?: {
    id: string;
    data?: string;
    message?: {
      message_id: number;
      chat?: { id?: number | string };
      text?: string;
      reply_to_message?: {
        photo?: TelegramPhotoSize[];
      };
    };
  };
};

function getTodayDateMY(): string {
  const now = new Date();
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60_000;
  const myTime = new Date(utcMs + 8 * 60 * 60_000);
  const year = myTime.getFullYear();
  const month = String(myTime.getMonth() + 1).padStart(2, "0");
  const day = String(myTime.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function replyTelegram(
  token: string,
  chatId: string,
  text: string,
  expenseId?: number | null,
  recordKind: "expense" | "income" = "expense",
) {
  const body: Record<string, unknown> = { chat_id: chatId, text };
  if (expenseId) {
    const prefix = recordKind === "income" ? "income" : "expense";
    body.reply_markup = {
      inline_keyboard: [
        [
          { text: "❌ 撤销这笔", callback_data: `undo:${expenseId}` },
          { text: "✏️ 修改", callback_data: `edit:${expenseId}` },
        ],
      ],
    };
    if (recordKind === "income") {
      body.reply_markup = { inline_keyboard: [[
        { text: "撤回", callback_data: `undoIncome:${expenseId}` },
        { text: "修改", callback_data: `editIncome:${expenseId}` },
      ]] };
    }
  }
  await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  void recordApiCall({ type: "telegram_reply", chat_id: chatId }, { text, has_actions: Boolean(expenseId) });
}

async function answerCallback(token: string, callbackId: string, text: string) {
  await fetch(`${TELEGRAM_API_BASE}/bot${token}/answerCallbackQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callback_query_id: callbackId, text }),
  }).catch(() => null);
}

async function editTelegramMessage(
  token: string,
  chatId: string,
  messageId: number,
  text: string,
) {
  await fetch(`${TELEGRAM_API_BASE}/bot${token}/editMessageText`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      message_id: messageId,
      text,
    }),
  }).catch(() => null);
}

async function fetchTelegramPhotoBase64(
  token: string,
  fileId: string,
): Promise<{ base64: string; mimeType: string } | null> {
  const fileRes = await fetch(
    `${TELEGRAM_API_BASE}/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`,
  );
  const fileJson = (await fileRes.json().catch(() => null)) as {
    ok?: boolean;
    result?: { file_path?: string };
  } | null;

  const filePath = fileJson?.result?.file_path;
  if (!fileRes.ok || !fileJson?.ok || !filePath) return null;

  const downloadRes = await fetch(
    `${TELEGRAM_API_BASE}/file/bot${token}/${filePath}`,
  );
  if (!downloadRes.ok) return null;

  const arrayBuffer = await downloadRes.arrayBuffer();
  const base64 = Buffer.from(arrayBuffer).toString("base64");
  const mimeType = filePath.endsWith(".png") ? "image/png" : "image/jpeg";
  return { base64, mimeType };
}

type GeminiParsedResult =
  | {
      ok: true;
      kind: "expense";
      amount: number;
      categoryName: string;
      note: string;
      assetName: string;
      expenseDate: string;
    }
  | { ok: true; kind: "income"; amount: number; note: string; assetName: string; incomeDate: string; categoryName: string; expenseDate: string }
  | { ok: true; kind: "list_assets"; amount: number; categoryName: string; note: string; assetName: string; expenseDate: string; incomeDate: string }
  | { ok: true; kind: "list_categories"; amount: number; categoryName: string; note: string; assetName: string; expenseDate: string; incomeDate: string }
  | { ok: true; kind: "update_expense"; id: number; fields: Record<string, unknown>; amount: number; categoryName: string; note: string; assetName: string; expenseDate: string; incomeDate: string }
  | { ok: true; kind: "update_income"; id: number; fields: Record<string, unknown>; amount: number; categoryName: string; note: string; assetName: string; expenseDate: string; incomeDate: string }
  | { ok: true; kind: "delete_expense"; id: number; amount: number; categoryName: string; note: string; assetName: string; expenseDate: string; incomeDate: string }
  | { ok: true; kind: "delete_income"; id: number; amount: number; categoryName: string; note: string; assetName: string; expenseDate: string; incomeDate: string }
  | {
      ok: true;
      kind: "paylater";
      planName: string;
      updates: Array<{ dueDate: string; amount: number }>;
    }
  | {
      ok: true;
      kind: "clarify";
      question: string;
    }
  | { ok: false; reason: string; is503?: boolean };

async function loadReceiptTemplates(
  supabaseUrl: string,
  supabaseKey: string,
): Promise<ReceiptTemplateRow[]> {
  const supabase = createClient(supabaseUrl, supabaseKey);
  const { data } = await supabase
    .from("receipt_templates")
    .select("title, description, image_data_url")
    .order("id", { ascending: false })
    .limit(5);
  return (data ?? []) as ReceiptTemplateRow[];
}

async function parseReceiptWithGemini(
  apiKey: string,
  image: { base64: string; mimeType: string } | null,
  categories: CategoryRow[],
  assets: AssetRow[],
  caption?: string,
  paymentPlans: PaymentPlanRow[] = [],
  extraImage?: { base64: string; mimeType: string },
  templates: ReceiptTemplateRow[] = [],
  textInput?: string,
): Promise<GeminiParsedResult> {
  const categoryList = categories.map((c) => c.name).join(", ");
  const assetList = assets.map((a) => a.name).join(", ");
  const planSummary = paymentPlans
    .map((p) => {
      const pending = (p.payment_installments ?? [])
        .filter((i) => i.status !== "paid" && i.status !== "cancelled")
        .map((i) => `${i.due_date}:RM${i.amount}`)
        .join(", ");
      return `${p.name} [${pending}]`;
    })
    .join("; ");
  const today = getTodayDateMY();
  const prompt = [
    API_CATALOG,
    "The user's API Info templates are personal instructions. Read and apply them on every request before deciding the API.",
    'Return a router action when possible: {"status":"ready","api":"create_expense|create_income|update_expense|update_income|delete_expense|delete_income|analyze_receipt|list_assets|list_categories|clarify","arguments":{...}}. If information is missing, return {"status":"needs_clarification","api":"clarify","question":"...","missing_fields":[...]}. The API catalog action is authoritative; legacy kind output is accepted only for compatibility.',
    textInput ? `Analyze this user message according to the user's Reference instructions: "${textInput}".` : "Analyze this image. It is either (A) a single purchase receipt/payment screenshot, OR (B) a PayLater/Installment bill overview (e.g. Shopee SPayLater 'My Bills' or Grab 'Postpaid Bill').",
    `Available categories: [${categoryList}].`,
    assetList ? `Available assets/wallets: [${assetList}].` : "",
    'When returning assetName or asset_name, it MUST be exactly one of the names in Available assets/wallets. Never invent, translate, abbreviate, or return a generic name such as "bank" unless that exact Asset exists.',
    'When returning categoryName or category, it MUST be exactly one of the names in Available categories. Never invent a new category.',
    planSummary ? `Existing PayLater/Installment plans: [${planSummary}].` : "",
    caption ? `User note/caption: "${caption}".` : "",
    `Today's date is ${today}.`,
    'If the image matches a Reference example or clearly looks like a PayLater/Installment bill (e.g. Shopee SPayLater or Grab Postpaid), directly return {"kind":"paylater","planName":string,"updates":[{"dueDate":"YYYY-MM-DD","amount":number}]} without asking. You MUST include planName and non-empty updates; never return {"kind":"paylater"} alone.',
    'Only return {"kind":"clarify","question":"..."} if the image is completely unreadable or you genuinely cannot tell the amount/type at all.',
    'If (A) single purchase receipt: return ONLY JSON {"kind":"expense","amount":number,"categoryName":string,"note":string,"assetName":string,"expenseDate":"YYYY-MM-DD"}.',
    'Determine the transaction direction from the screenshot, caption, and reference templates. Money credited into a bank account or e-wallet is income, including salary, bonus, commission, allowance, transfer received, refund received, deposit, or top-up received. Money paid to a merchant, bill, food seller, or shopping service is expense. For income return ONLY JSON {"kind":"income","amount":number,"note":string,"assetName":string,"incomeDate":"YYYY-MM-DD"}; use the receiving bank/e-wallet asset. Do not classify an incoming salary or bonus as Food or any expense category. Consult Reference examples and their descriptions first.',
    'Food rule: normal receipt food goes to Food (Need), but if the food total is greater than 40, classify it as Delicious (Want) when that category exists.',
    "- amount: positive total number (e.g. -RM38.30 -> 38.30). If not found, 0.",
    "- note: short merchant or item name (e.g. '99 Speedmart'), or empty string if unclear.",
    "- assetName: best matching asset from Available assets, or empty string if unclear.",
    `- expenseDate: transaction date in YYYY-MM-DD format if visible on receipt, otherwise "${today}".`,
  ]
    .filter(Boolean)
    .join(" ");

  const url = `${GEMINI_API_BASE}/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`;
  const parts: Array<Record<string, unknown>> = [
    { text: prompt },
  ];
  for (const tpl of templates) {
    parts.push({ text: `Reference example (${tpl.title}): ${tpl.description}` });
    if (typeof tpl.image_data_url === "string" && tpl.image_data_url.trim()) {
      const match = tpl.image_data_url.match(/^data:([^;]+);base64,(.+)$/);
      if (match) parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
    }
  }
  parts.push({ text: textInput ? "Now analyze the user's text message:" : "Now analyze the user's new image:" });
  if (image) parts.push({ inline_data: { mime_type: image.mimeType, data: image.base64 } });
  if (extraImage) {
    parts.push({ inline_data: { mime_type: extraImage.mimeType, data: extraImage.base64 } });
  }

  const bodyStr = JSON.stringify({
    contents: [{ parts }],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.1,
    },
  });

  let res: Response | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: bodyStr,
    });
    if (res.status !== 503) break;
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  if (!res || !res.ok) {
    const status = res?.status ?? 500;
    const errText = res ? await res.text().catch(() => "") : "";
    void recordApiCall({ model: "gemini-3.5-flash-lite", prompt, has_image: Boolean(image), has_reference_images: templates.some((tpl) => Boolean(tpl.image_data_url)), api_info_used: templates.map((tpl) => ({ title: tpl.title, description: tpl.description, has_image: Boolean(tpl.image_data_url) })) }, { status, error: errText.slice(0, 1000) });
    return {
      ok: false,
      is503: status === 503,
      reason: `Gemini HTTP ${status}: ${errText.slice(0, 180)}`,
    };
  }

  const data = (await res.json().catch(() => null)) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  } | null;

  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    void recordApiCall({ model: "gemini-3.5-flash-lite", prompt, has_image: Boolean(image), has_reference_images: templates.some((tpl) => Boolean(tpl.image_data_url)), api_info_used: templates.map((tpl) => ({ title: tpl.title, description: tpl.description, has_image: Boolean(tpl.image_data_url) })) }, { error: "Gemini returned empty text" });
    return { ok: false, reason: "Gemini returned empty text." };
  }

  void recordApiCall({ model: "gemini-3.5-flash-lite", prompt, has_image: Boolean(image), has_reference_images: templates.some((tpl) => Boolean(tpl.image_data_url)), api_info_used: templates.map((tpl) => ({ title: tpl.title, description: tpl.description, has_image: Boolean(tpl.image_data_url) })) }, rawText);

  try {
    const cleaned = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const parsed = JSON.parse(cleaned) as {
      kind?: unknown;
      api?: unknown;
      status?: unknown;
      arguments?: Record<string, unknown>;
      planName?: unknown;
      app?: unknown;
      plan?: unknown;
      platform?: unknown;
      updates?: Array<{ dueDate?: unknown; date?: unknown; amount?: unknown }>;
      installments?: Array<{ dueDate?: unknown; date?: unknown; amount?: unknown }>;
      bills?: Array<{ dueDate?: unknown; date?: unknown; amount?: unknown }>;
      plans?: Array<{ dueDate?: unknown; date?: unknown; amount?: unknown }>;
      amount?: unknown;
      categoryName?: unknown;
      note?: unknown;
      assetName?: unknown;
      expenseDate?: unknown;
      incomeDate?: unknown;
    };
    const actionArgs = parsed.arguments ?? {};
    if (typeof parsed.api === "string" && parsed.api === "clarify" && typeof (actionArgs.question ?? (parsed as { question?: unknown }).question) === "string") {
      return { ok: true, kind: "clarify", question: String(actionArgs.question ?? (parsed as { question: string }).question) };
    }
    if (parsed.api === "list_assets") return { ok: true, kind: "list_assets", amount: 0, categoryName: "", note: "", assetName: "", expenseDate: today, incomeDate: today };
    if (parsed.api === "list_categories") return { ok: true, kind: "list_categories", amount: 0, categoryName: "", note: "", assetName: "", expenseDate: today, incomeDate: today };
    if (parsed.api === "update_expense" || parsed.api === "update_income") {
      const pendingId = Number(actionArgs.id);
      const fields = actionArgs.fields && typeof actionArgs.fields === "object" ? actionArgs.fields as Record<string, unknown> : actionArgs;
      if (Number.isFinite(pendingId) && pendingId > 0) return { ok: true, kind: parsed.api, id: pendingId, fields, amount: 0, categoryName: "", note: "", assetName: "", expenseDate: today, incomeDate: today };
    }
    if (parsed.api === "delete_expense" || parsed.api === "delete_income") {
      const deleteId = Number(actionArgs.id);
      if (Number.isFinite(deleteId) && deleteId > 0) return { ok: true, kind: parsed.api, id: deleteId, amount: 0, categoryName: "", note: "", assetName: "", expenseDate: today, incomeDate: today };
    }
    if (typeof parsed.api === "string" && parsed.api === "create_income") {
      parsed.kind = "income";
      parsed.amount = actionArgs.amount ?? parsed.amount;
      parsed.note = actionArgs.note ?? parsed.note;
      parsed.assetName = actionArgs.asset_name ?? actionArgs.assetName ?? parsed.assetName;
      parsed.incomeDate = actionArgs.income_date ?? actionArgs.incomeDate ?? actionArgs.date ?? parsed.incomeDate;
    }
    if (typeof parsed.api === "string" && parsed.api === "create_expense") {
      parsed.kind = "expense";
      parsed.amount = actionArgs.amount ?? parsed.amount;
      parsed.note = actionArgs.note ?? parsed.note;
      parsed.categoryName = actionArgs.category ?? actionArgs.category_name ?? actionArgs.categoryName ?? parsed.categoryName;
      parsed.assetName = actionArgs.asset_name ?? actionArgs.assetName ?? parsed.assetName;
      parsed.expenseDate = actionArgs.expense_date ?? actionArgs.expenseDate ?? actionArgs.date ?? parsed.expenseDate;
    }
    if (parsed.kind === "clarify" && typeof (parsed as { question?: unknown }).question === "string") {
      const question = ((parsed as { question: string }).question || "").trim();
      if (question) return { ok: true, kind: "clarify", question };
    }
    const rawUpdates = Array.isArray(parsed.updates)
      ? parsed.updates
      : Array.isArray(parsed.installments)
        ? parsed.installments
        : Array.isArray(parsed.bills)
          ? parsed.bills
          : Array.isArray(parsed.plans)
            ? parsed.plans
            : null;
    if (parsed.kind === "paylater" && rawUpdates && rawUpdates.length > 0) {
      const rawPlan = parsed.planName ?? parsed.app ?? parsed.plan ?? parsed.platform;
      const planName = typeof rawPlan === "string" ? rawPlan.trim() : "";
      const updates = rawUpdates
        .map((u) => ({
          dueDate: typeof (u.dueDate ?? u.date) === "string" ? String(u.dueDate ?? u.date).trim() : "",
          amount: Math.abs(Number(u.amount)),
        }))
        .filter((u) => /^\d{4}-\d{2}-\d{2}$/.test(u.dueDate) && Number.isFinite(u.amount) && u.amount > 0);
      if (updates.length > 0) {
        return { ok: true, kind: "paylater", planName, updates };
      }
    }
    const amount = Math.abs(Number(parsed.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, reason: `Invalid amount in response: ${cleaned.slice(0, 120)}` };
    }
    const categoryName = typeof parsed.categoryName === "string" ? parsed.categoryName.trim() : "";
    const note = typeof parsed.note === "string" ? parsed.note.trim().slice(0, 80) : "";
    const assetName = typeof parsed.assetName === "string" ? parsed.assetName.trim() : "";
    const rawDate = typeof parsed.expenseDate === "string" ? parsed.expenseDate.trim() : "";
    const expenseDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : today;

    // A clear income caption/note must never fall through to the expense flow,
    // even if Gemini returned an incorrect kind.
    const incomeHint = `${caption ?? ""} ${note}`.toLowerCase();
    if (parsed.kind === "income" || /salary|income|bonus|commission|allowance|received|credited|deposit|refund received|top.?up received|gaji|bonus|薪水|收入|奖金|花红|津贴|到账|入账/.test(incomeHint)) {
      const rawIncomeDate = typeof parsed.incomeDate === "string" ? parsed.incomeDate.trim() : "";
      return { ok: true, kind: "income", amount, note, assetName, categoryName: "", expenseDate: today, incomeDate: /^\d{4}-\d{2}-\d{2}$/.test(rawIncomeDate) ? rawIncomeDate : today };
    }

    return { ok: true, kind: "expense", amount, categoryName, note, assetName, expenseDate };
  } catch {
    return { ok: false, reason: `Failed to parse JSON: ${rawText.slice(0, 120)}` };
  }
}

function parseTextExpense(
  text: string,
): { amount: number; categoryName: string } | null {
  const match = text.trim().match(/^(\d+(?:\.\d{1,2})?)(?:\s+([\s\S]+))?$/);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { amount, categoryName: (match[2] ?? "").trim() };
}

function matchCategory(
  categories: CategoryRow[],
  targetName: string,
): CategoryRow | null {
  if (categories.length === 0) return null;
  const needle = targetName.trim().toLowerCase();
  if (needle) {
    const exact = categories.find((c) => c.name.toLowerCase() === needle);
    if (exact) return exact;
    return null;
  }
  return (
    categories.find((c) => c.name.toLowerCase().includes("food")) ??
    categories[0]
  );
}

function matchAsset(assets: AssetRow[], targetName: string): AssetRow | null {
  if (assets.length === 0) return null;
  const needle = targetName.trim().toLowerCase();
  if (needle) {
    const exact = assets.find((a) => a.name.toLowerCase() === needle);
    if (exact) return exact;
  }
  return assets.find((a) => a.is_main) ?? assets[0];
}

async function applyPayLaterUpdates(
  token: string,
  chatId: string,
  paymentPlans: PaymentPlanRow[],
  planName: string,
  updates: Array<{ dueDate: string; amount: number }>,
  supabaseUrl: string,
  supabaseKey: string,
) {
  const needle = planName.trim().toLowerCase();
  const hasPending = (p: PaymentPlanRow) =>
    (p.payment_installments ?? []).some(
      (i) => i.status !== "paid" && i.status !== "cancelled",
    );
  const plan =
    paymentPlans.find((p) => p.name.toLowerCase() === needle && hasPending(p)) ??
    paymentPlans.find(
      (p) =>
        (p.name.toLowerCase().includes(needle) ||
          needle.includes(p.name.toLowerCase())) &&
        hasPending(p),
    ) ??
    paymentPlans.find((p) => p.name.toLowerCase() === needle) ??
    paymentPlans.find(
      (p) =>
        p.name.toLowerCase().includes(needle) ||
        needle.includes(p.name.toLowerCase()),
    );

  if (!plan) {
    const sorted = [...updates].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const total = sorted.reduce((sum, u) => sum + u.amount, 0);
    const supabase = createClient(supabaseUrl, supabaseKey);
    const [{ data: catRow }, { data: pnRow }, { data: assetRow }] = await Promise.all([
      supabase.from("categories").select("id").order("id", { ascending: true }).limit(1).maybeSingle(),
      supabase.from("payment_names").select("id").eq("is_active", true).order("id", { ascending: true }).limit(1).maybeSingle(),
      supabase.from("assets").select("id").eq("is_main", true).limit(1).maybeSingle(),
    ]);
    try {
      await savePaymentPlan({
        p_id: crypto.randomUUID(),
        p_name: planName || "PayLater",
        p_category_id: (catRow as { id?: number } | null)?.id ?? 1,
        p_currency: "MYR",
        p_total: Number(total.toFixed(2)),
        p_count: sorted.length,
        p_first_date: sorted[0].dueDate,
        p_amounts: sorted.map((u) => u.amount),
        p_payment_name_id: (pnRow as { id?: number } | null)?.id ?? 1,
        p_asset_id: (assetRow as { id?: number } | null)?.id ?? null,
      });
      await replyTelegram(
        token,
        chatId,
        `🆕 已自动新建 ${planName || "PayLater"} 计划（${sorted.length} 期，总计 RM ${total.toFixed(2)}）：\n${sorted.map((u) => `${u.dueDate} → RM ${u.amount.toFixed(2)}`).join("\n")}`,
      );
      return { ok: true as const };
    } catch {
      await replyTelegram(token, chatId, `❌ 自动新建 ${planName || "PayLater"} 计划失败。`);
      return { ok: false as const };
    }
  }

  const pending = (plan.payment_installments ?? []).filter(
    (i) => i.status !== "paid" && i.status !== "cancelled",
  );
  const changed: string[] = [];

  for (const item of updates) {
    const inst =
      pending.find((i) => i.due_date === item.dueDate) ??
      pending.find((i) => i.due_date.slice(0, 7) === item.dueDate.slice(0, 7));
    if (!inst) continue;
    try {
      await changePaymentInstallment(inst.id, false, item.amount, inst.due_date);
      changed.push(`${inst.due_date} → RM ${item.amount.toFixed(2)}`);
    } catch {
      // Skip failed installment update.
    }
  }

  if (changed.length === 0) {
    const dbDates = pending.map((i) => i.due_date).join(", ") || "无";
    const aiDates = updates.map((u) => `${u.dueDate}(RM${u.amount})`).join(", ");
    await replyTelegram(
      token,
      chatId,
      `⚠️ ${plan.name} 没有匹配到可更新的未还期数。\n数据库未还期数：${dbDates}\nAI识别日期：${aiDates}`,
    );
    return { ok: false as const };
  }

  await replyTelegram(
    token,
    chatId,
    `🔄 已更新 ${plan.name}：\n${changed.join("\n")}`,
  );
  return { ok: true as const };
}

async function saveAndNotify(params: {
  token: string;
  chatId: string;
  amount: number;
  category: CategoryRow;
  asset: AssetRow | null;
  note: string;
  expenseDate: string;
  supabaseUrl: string;
  supabaseKey: string;
}) {
  const {
    token,
    chatId,
    amount,
    category,
    asset,
    note,
    expenseDate,
    supabaseUrl,
    supabaseKey,
  } = params;

  const error = await createExpense({
    amount,
    currency: "MYR",
    note,
    expense_date: expenseDate,
    category_id: category.id,
    asset_id: asset?.id ?? null,
  });

  if (error) {
    console.error("Failed to save expense", error);
    const detail = error instanceof Error ? error.message : String(error);
    void recordApiCall({ type: "create_expense", stage: "database_insert", payload: { amount, category_id: category.id, asset_id: asset?.id ?? null, expense_date: expenseDate } }, { error: detail });
    await replyTelegram(token, chatId, `❌ Failed to save expense: ${detail.slice(0, 180)}`);
    return { ok: false as const };
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const { data: latestRow } = await supabase
    .from("expenses")
    .select("id")
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  const lines = [
    `✅ Added RM ${amount.toFixed(2)}`,
    `📁 ${category.name}`,
    note ? `📝 ${note}` : null,
    `📅 ${expenseDate}`,
    `💳 ${asset?.name ?? "Default Asset"}`,
  ].filter(Boolean);

  await replyTelegram(
    token,
    chatId,
    lines.join("\n"),
    (latestRow as { id?: number } | null)?.id ?? null,
  );
  return { ok: true as const };
}

async function saveIncomeAndNotify(params: { token:string; chatId:string; amount:number; asset:AssetRow|null; note:string; incomeDate:string }) {
  const error = await createIncome({ amount: params.amount, currency: "MYR", note: params.note || "Telegram income", income_date: params.incomeDate, asset_id: params.asset?.id ?? null });
  if (error) { await replyTelegram(params.token, params.chatId, "❌ Failed to save income."); return; }
  const db = process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) : null;
  const latest = db ? (await db.from("incomes").select("id").order("id", { ascending: false }).limit(1).maybeSingle()).data as { id?: number } | null : null;
  await replyTelegram(params.token, params.chatId, `✅ Added income RM ${params.amount.toFixed(2)}\n📝 ${params.note || "Income"}\n💳 ${params.asset?.name ?? "Default Asset"}`, latest?.id ?? null, "income");
}

export async function POST(request: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return Response.json(
      { ok: false, error: "TELEGRAM_BOT_TOKEN is not configured." },
      { status: 500 },
    );
  }

  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData().catch(() => null);
    const chatId = String(formData?.get("chat_id") ?? "").trim();
    const photo = formData?.get("photo");

    if (!chatId || !(photo instanceof File)) {
      return Response.json(
        { ok: false, error: "chat_id and photo file are required." },
        { status: 400 },
      );
    }

    const allowedChatId = process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
    if (allowedChatId && chatId !== allowedChatId) {
      return Response.json({ ok: false, error: "Unauthorized chat." }, { status: 401 });
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!geminiKey || !supabaseUrl || !supabaseKey) {
      await replyTelegram(token, chatId, "❌ Server env vars missing.");
      return Response.json({ ok: false, error: "Server env vars missing." }, { status: 500 });
    }

    const supabase = createClient(supabaseUrl, supabaseKey);
    const [{ data: categoriesData }, { data: assetsData }, { data: plansData }] = await Promise.all([
      supabase.from("categories").select("id, name").order("id", { ascending: true }),
      supabase.from("assets").select("id, name, is_main").order("id", { ascending: true }),
      supabase.from("payment_plans").select("id, name, payment_installments(id, due_date, amount, status)"),
    ]);
    const categories = (categoriesData ?? []) as CategoryRow[];
    const assets = (assetsData ?? []) as AssetRow[];
    const paymentPlans = (plansData ?? []) as PaymentPlanRow[];

    const arrayBuffer = await photo.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    const mimeType = photo.type || "image/png";

    const templates = await loadReceiptTemplates(supabaseUrl, supabaseKey);
    const geminiResult = await parseReceiptWithGemini(
      geminiKey,
      { base64, mimeType },
      categories,
      assets,
      undefined,
      paymentPlans,
      undefined,
      templates,
    );
    if (!geminiResult.ok) {
      if (geminiResult.is503) {
        const form = new FormData();
        form.append("chat_id", chatId);
        form.append("photo", new Blob([arrayBuffer], { type: mimeType }), "receipt.png");
        const sentPhotoRes = await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendPhoto`, {
          method: "POST",
          body: form,
        }).catch(() => null);
        const sentPhotoJson = (await sentPhotoRes?.json().catch(() => null)) as {
          result?: { message_id?: number };
        } | null;
        const photoMsgId = sentPhotoJson?.result?.message_id;

        await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            ...(photoMsgId ? { reply_to_message_id: photoMsgId } : {}),
            text: "⚠️ Gemini 服务器拥堵（503），已自动重试 3 次仍失败，要再重试吗？",
            reply_markup: {
              inline_keyboard: [
                [
                  { text: "🔄 继续重试 3 次", callback_data: "retry503" },
                  { text: "🛑 停止", callback_data: "stop503" },
                ],
              ],
            },
          }),
        }).catch(() => null);
      } else {
        await replyTelegram(token, chatId, `❌ ${geminiResult.reason}`);
      }
      return Response.json({ ok: false, error: geminiResult.reason }, { status: 422 });
    }

    if (geminiResult.kind === "paylater") {
      const updated = await applyPayLaterUpdates(
        token,
        chatId,
        paymentPlans,
        geminiResult.planName,
        geminiResult.updates,
        supabaseUrl,
        supabaseKey,
      );
      return Response.json({ ok: updated.ok }, { status: updated.ok ? 200 : 422 });
    }
    if (geminiResult.kind === "clarify") {
      const form = new FormData();
      form.append("chat_id", chatId);
      form.append("photo", new Blob([arrayBuffer], { type: mimeType }), "receipt.png");
      form.append(
        "caption",
        `❓ ${geminiResult.question}\n（直接回复这条消息：可以打字说明，也可以发一张新截图）`,
      );
      form.append("reply_markup", JSON.stringify({ force_reply: true }));
      await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendPhoto`, {
        method: "POST",
        body: form,
      }).catch(() => null);
      return Response.json({ ok: true, clarify: true });
    }

    const matchedCategory = matchCategory(categories, geminiResult.categoryName);
    if (!matchedCategory) {
      await replyTelegram(token, chatId, "❌ No categories found.");
      return Response.json({ ok: false, error: "No categories found." }, { status: 500 });
    }

    const matchedAsset = matchAsset(assets, geminiResult.assetName);
    const saved = await saveAndNotify({
      token,
      chatId,
      amount: geminiResult.amount,
      category: matchedCategory,
      asset: matchedAsset,
      note: geminiResult.note,
      expenseDate: geminiResult.expenseDate,
      supabaseUrl,
      supabaseKey,
    });

    return Response.json(
      saved.ok
        ? { ok: true, amount: geminiResult.amount, category: matchedCategory.name }
        : { ok: false },
      { status: saved.ok ? 200 : 500 },
    );
  }

  if (webhookSecret) {
    const headerSecret = request.headers.get("x-telegram-bot-api-secret-token");
    if (headerSecret !== webhookSecret) {
      return Response.json({ ok: false, error: "Unauthorized." }, { status: 401 });
    }
  }

  const update = (await request.json().catch(() => null)) as TelegramUpdate | null;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const updateId = update?.update_id;
  const updateChatId = update?.callback_query?.message?.chat?.id ?? update?.message?.chat?.id;
  if (updateId !== undefined && updateChatId !== undefined && supabaseUrl && supabaseKey) {
    const updateDb = createClient(supabaseUrl, supabaseKey);
    const claimed = await claimTelegramUpdate(updateDb, updateId, String(updateChatId));
    if (!claimed) return Response.json({ ok: true, duplicate: true });
    await finishTelegramUpdate(updateDb, updateId, "completed");
  }

  if (update?.callback_query) {
    const cb = update.callback_query;
    const cbChatId = cb.message?.chat?.id ? String(cb.message.chat.id) : "";
    const allowedChatId = process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
    if (allowedChatId && cbChatId !== allowedChatId) {
      await answerCallback(token, cb.id, "⛔ Unauthorized.");
      return Response.json({ ok: true });
    }

    const data = cb.data ?? "";
    if (data.startsWith("undoIncome:") && cb.message?.message_id && cbChatId) {
      const incomeId = Number(data.slice("undoIncome:".length));
      const err = await removeIncome(incomeId);
      await answerCallback(token, cb.id, err ? "撤回失败" : "已撤回收入");
      if (!err) await editTelegramMessage(token, cbChatId, cb.message.message_id, `已撤回收入记录 (#${incomeId})`);
      return Response.json({ ok: true });
    }
    if (data.startsWith("editIncome:") && cb.message?.message_id && cbChatId) {
      const incomeId = Number(data.slice("editIncome:".length));
      if (!Number.isSafeInteger(incomeId) || incomeId <= 0) {
        await answerCallback(token, cb.id, "❌ 无效的收入记录");
        return Response.json({ ok: true });
      }
      const editDb = process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
        ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
        : null;
      if (!editDb) {
        await answerCallback(token, cb.id, "❌ 无法读取收入记录");
        await replyTelegram(token, cbChatId, "❌ Supabase is not configured; cannot load the income to edit.");
        return Response.json({ ok: true });
      }
      const { data: income, error: incomeError } = await editDb
        .from("incomes")
        .select("amount, note, assets(name)")
        .eq("id", incomeId)
        .maybeSingle();
      if (incomeError || !income) {
        if (incomeError) console.error("Failed to load income for Telegram edit", incomeError);
        await answerCallback(token, cb.id, "❌ 读取收入记录失败");
        await replyTelegram(token, cbChatId, incomeError
          ? `❌ Failed to load income #${incomeId}; cannot start editing.`
          : `❌ Income #${incomeId} was not found; cannot start editing.`);
        return Response.json({ ok: true });
      }

      await saveTelegramConversation(editDb, cbChatId, "waiting_for_edit", { api: "update_income", id: incomeId });
      await answerCallback(token, cb.id, "请回复需要修改的字段");
      const currentIncome = income as unknown as {
        amount: number;
        note?: string | null;
        assets?: { name?: string } | null;
      };
      const currentAmount = Number(currentIncome.amount);
      const currentNote = typeof currentIncome.note === "string" && currentIncome.note.trim() ? currentIncome.note.trim() : "（无备注）";
      const currentAsset = currentIncome.assets?.name ?? "Default Asset";
      const prompt = [
        `修改收入 #${incomeId}：`,
        `当前金额: RM ${currentAmount.toFixed(2)}`,
        `当前备注: ${currentNote}`,
        `账户: ${currentAsset}`,
        "回复要修改的字段，每行一个（例如：amount: 新金额 或 note: 新备注）；未填写的字段保持不变。",
      ].join("\n");
      await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: cbChatId, text: prompt, reply_markup: { force_reply: true } }) }).catch(() => null);
      return Response.json({ ok: true });
    }
    if (data.startsWith("undo:") && cb.message?.message_id && cbChatId) {
      const expenseId = Number(data.slice(5));
      if (Number.isFinite(expenseId) && expenseId > 0) {
        const err = await removeExpense(expenseId);
        if (err) {
          await answerCallback(token, cb.id, "❌ 撤销失败");
        } else {
          await answerCallback(token, cb.id, "🗑️ 已撤销");
          await editTelegramMessage(
            token,
            cbChatId,
            cb.message.message_id,
            `🗑️ 已撤销这笔记录 (#${expenseId})`,
          );
        }
      }
    } else if (data.startsWith("edit:") && cb.message?.message_id && cbChatId) {
      const expenseId = Number(data.slice(5));
      if (Number.isFinite(expenseId) && expenseId > 0) {
        const editDb = process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
          ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
          : null;
        if (editDb) await saveTelegramConversation(editDb, cbChatId, "waiting_for_edit", { api: "update_expense", id: expenseId });
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        let currentInfo = "";
        if (supabaseUrl && supabaseKey) {
          const supabase = createClient(supabaseUrl, supabaseKey);
          const { data: exp } = await supabase
            .from("expenses")
            .select("amount, note, expense_date, categories(name), assets(name)")
            .eq("id", expenseId)
            .maybeSingle();
          if (exp) {
            const row = exp as unknown as {
              amount: number;
              note?: string | null;
              expense_date: string;
              categories?: { name?: string } | null;
              assets?: { name?: string } | null;
            };
            currentInfo = [
              `amount: ${Number(row.amount).toFixed(2)}`,
              `category: ${row.categories?.name ?? ""}`,
              `note: ${row.note ?? ""}`,
              `date: ${row.expense_date}`,
              `asset: ${row.assets?.name ?? ""}`,
            ].join("\n");
          }
        }
        await answerCallback(token, cb.id, "✏️ 请复制修改后回复");
        await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: cbChatId,
            text: `✏️ 回复这条消息修改 #${expenseId}（只改想改的行，或只写一行如 amount: 98）：\n\n${currentInfo}`,
            reply_markup: { force_reply: true },
          }),
        }).catch(() => null);
      }
    } else if (data === "stop503" && cb.message?.message_id && cbChatId) {
      await answerCallback(token, cb.id, "🛑 已停止");
      await editTelegramMessage(token, cbChatId, cb.message.message_id, "🛑 已停止识别。");
    } else if (data === "retry503" && cb.message?.message_id && cbChatId) {
      const photos = cb.message.reply_to_message?.photo;
      if (!photos || photos.length === 0) {
        await answerCallback(token, cb.id, "❌ 找不到原图，请重发");
        return Response.json({ ok: true });
      }
      await answerCallback(token, cb.id, "🔄 正在重试 3 次...");
      await editTelegramMessage(token, cbChatId, cb.message.message_id, "🔄 正在重试识别中...");

      const geminiKey = process.env.GEMINI_API_KEY;
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!geminiKey || !supabaseUrl || !supabaseKey) {
        await replyTelegram(token, cbChatId, "❌ Server env vars missing.");
        return Response.json({ ok: true });
      }

      const largestPhoto = photos[photos.length - 1];
      const image = await fetchTelegramPhotoBase64(token, largestPhoto.file_id);
      if (!image) {
        await replyTelegram(token, cbChatId, "❌ 下载原图失败，请重发。");
        return Response.json({ ok: true });
      }

      const supabase = createClient(supabaseUrl, supabaseKey);
      const [{ data: categoriesData }, { data: assetsData }, { data: plansData }] = await Promise.all([
        supabase.from("categories").select("id, name").order("id", { ascending: true }),
        supabase.from("assets").select("id, name, is_main").order("id", { ascending: true }),
        supabase.from("payment_plans").select("id, name, payment_installments(id, due_date, amount, status)"),
      ]);
      const categories = (categoriesData ?? []) as CategoryRow[];
      const assets = (assetsData ?? []) as AssetRow[];
      const paymentPlans = (plansData ?? []) as PaymentPlanRow[];

      const geminiResult = await parseReceiptWithGemini(geminiKey, image, categories, assets, undefined, paymentPlans);
      if (!geminiResult.ok) {
        if (geminiResult.is503) {
          await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: cbChatId,
              reply_to_message_id: cb.message.message_id,
              text: "⚠️ 还是拥堵（503），要继续重试 3 次吗？",
              reply_markup: {
                inline_keyboard: [
                  [
                    { text: "🔄 继续重试 3 次", callback_data: "retry503" },
                    { text: "🛑 停止", callback_data: "stop503" },
                  ],
                ],
              },
            }),
          }).catch(() => null);
        } else {
          await replyTelegram(token, cbChatId, `❌ ${geminiResult.reason}`);
        }
        return Response.json({ ok: true });
      }

      if (geminiResult.kind === "paylater") {
        await applyPayLaterUpdates(
          token,
          cbChatId,
          paymentPlans,
          geminiResult.planName,
          geminiResult.updates,
          supabaseUrl,
          supabaseKey,
        );
        return Response.json({ ok: true });
      }
      if (geminiResult.kind === "clarify") {
        await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: cbChatId,
            reply_to_message_id: cb.message.message_id,
            text: `❓ ${geminiResult.question}\n（直接回复这条消息：可以打字说明，也可以发一张新截图）`,
            reply_markup: { force_reply: true },
          }),
        }).catch(() => null);
        return Response.json({ ok: true });
      }

      const matchedCategory = matchCategory(categories, geminiResult.categoryName);
      if (!matchedCategory) {
        await replyTelegram(token, cbChatId, "❌ No categories found.");
        return Response.json({ ok: true });
      }
      const matchedAsset = matchAsset(assets, geminiResult.assetName);
      await saveAndNotify({
        token,
        chatId: cbChatId,
        amount: geminiResult.amount,
        category: matchedCategory,
        asset: matchedAsset,
        note: geminiResult.note,
        expenseDate: geminiResult.expenseDate,
        supabaseUrl,
        supabaseKey,
      });
    }
    return Response.json({ ok: true });
  }

  const message = update?.message;
  const chatId = message?.chat?.id ? String(message.chat.id) : "";
  if (!chatId) {
    return Response.json({ ok: true });
  }

  const allowedChatId = process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
  if (allowedChatId && chatId !== allowedChatId) {
    await replyTelegram(token, chatId, "⛔ Unauthorized chat.");
    return Response.json({ ok: true });
  }

  if (!supabaseUrl || !supabaseKey) {
    await replyTelegram(token, chatId, "❌ Supabase is not configured.");
    return Response.json({ ok: true });
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const conversationState = await getTelegramConversation(supabase, chatId);
  const [{ data: categoriesData }, { data: assetsData }, { data: plansData }] = await Promise.all([
    supabase.from("categories").select("id, name").order("id", { ascending: true }),
    supabase.from("assets").select("id, name, is_main").order("id", { ascending: true }),
    supabase.from("payment_plans").select("id, name, payment_installments(id, due_date, amount, status)"),
  ]);
  const categories = (categoriesData ?? []) as CategoryRow[];
  const assets = (assetsData ?? []) as AssetRow[];
  const paymentPlans = (plansData ?? []) as PaymentPlanRow[];

  let amount = 0;
  let categoryName = "";
  let note = "";
  let assetName = "";
  let expenseDate = getTodayDateMY();

  if (message?.photo && message.photo.length > 0) {
    const geminiKey = process.env.GEMINI_API_KEY;
    if (!geminiKey) {
      await replyTelegram(
        token,
        chatId,
        "❌ GEMINI_API_KEY is not configured on the server.",
      );
      return Response.json({ ok: true });
    }

    const largestPhoto = message.photo[message.photo.length - 1];
    const image = await fetchTelegramPhotoBase64(token, largestPhoto.file_id);
    if (!image) {
      await replyTelegram(token, chatId, "❌ Failed to download receipt image.");
      return Response.json({ ok: true });
    }

    const replyPhotos =
      message.reply_to_message?.reply_to_message?.photo ??
      message.reply_to_message?.photo;
    const oldImage =
      replyPhotos && replyPhotos.length > 0
        ? await fetchTelegramPhotoBase64(token, replyPhotos[replyPhotos.length - 1].file_id)
        : null;

    const templates = await loadReceiptTemplates(supabaseUrl, supabaseKey);
    const geminiResult = await parseReceiptWithGemini(
      geminiKey,
      oldImage ?? image,
      categories,
      assets,
      message.caption,
      paymentPlans,
      oldImage ? image : undefined,
      templates,
    );
    if (!geminiResult.ok) {
      await replyTelegram(
        token,
        chatId,
        `❌ ${geminiResult.reason}\nTry sending e.g. \`15.50 Food\`.`,
      );
      return Response.json({ ok: true });
    }
    if (geminiResult.kind === "paylater") {
      await applyPayLaterUpdates(
        token,
        chatId,
        paymentPlans,
        geminiResult.planName,
        geminiResult.updates,
        supabaseUrl,
        supabaseKey,
      );
      return Response.json({ ok: true });
    }
    if (geminiResult.kind === "clarify") {
      await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: `❓ ${geminiResult.question}\n（直接回复这条消息：可以打字说明，也可以发一张新截图）`,
          reply_markup: { force_reply: true },
        }),
      }).catch(() => null);
      return Response.json({ ok: true });
    }
    amount = geminiResult.amount;
    if (geminiResult.kind === "income") {
      await saveIncomeAndNotify({ token, chatId, amount: geminiResult.amount, asset: matchAsset(assets, geminiResult.assetName), note: geminiResult.note, incomeDate: geminiResult.incomeDate });
      return Response.json({ ok: true });
    }
    categoryName = geminiResult.categoryName;
    note = geminiResult.note;
    assetName = geminiResult.assetName;
    expenseDate = geminiResult.expenseDate;
  } else if (message?.text) {
    const resetConversation = /^(cancel|取消|放弃|放弃修改|新话题|重新开始|重新来|new topic|start over|new)$/i.test(message.text.trim());
    if (resetConversation) {
      await clearTelegramConversation(supabase, chatId);
      await replyTelegram(token, chatId, "✅ 已取消当前操作，可以开始新的请求。");
      return Response.json({ ok: true });
    }
    const replyText =
      message.reply_to_message?.text ??
      (message.reply_to_message as { caption?: string } | undefined)?.caption ??
      "";
    if (replyText.startsWith("❓")) {
      const replyPhotos =
        message.reply_to_message?.photo ??
        message.reply_to_message?.reply_to_message?.photo;
      const geminiKey = process.env.GEMINI_API_KEY;
      if (replyPhotos && replyPhotos.length > 0 && geminiKey) {
        const oldImage = await fetchTelegramPhotoBase64(
          token,
          replyPhotos[replyPhotos.length - 1].file_id,
        );
        if (oldImage) {
          const geminiResult = await parseReceiptWithGemini(
            geminiKey,
            oldImage,
            categories,
            assets,
            message.text,
            paymentPlans,
          );
          if (!geminiResult.ok) {
            await replyTelegram(token, chatId, `❌ ${geminiResult.reason}`);
            return Response.json({ ok: true });
          }
          if (geminiResult.kind === "paylater") {
            await applyPayLaterUpdates(
              token,
              chatId,
              paymentPlans,
              geminiResult.planName,
              geminiResult.updates,
              supabaseUrl,
              supabaseKey,
            );
            return Response.json({ ok: true });
          }
          if (geminiResult.kind === "clarify") {
            await replyTelegram(token, chatId, `❓ ${geminiResult.question}`);
            return Response.json({ ok: true });
          }
          const matchedCategory = matchCategory(categories, geminiResult.categoryName);
          if (matchedCategory) {
            await saveAndNotify({
              token,
              chatId,
              amount: geminiResult.amount,
              category: matchedCategory,
              asset: matchAsset(assets, geminiResult.assetName),
              note: geminiResult.note,
              expenseDate: geminiResult.expenseDate,
              supabaseUrl,
              supabaseKey,
            });
          }
          return Response.json({ ok: true });
        }
      }
    }

    const editMatch =
      replyText.match(/修改 #(\d+)/) ?? message.text.match(/修改 #(\d+)/);
    if (editMatch) {
      const expenseId = Number(editMatch[1]);
      const lines = message.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const patch: Record<string, unknown> = {};

      for (const line of lines) {
        const kv = line.match(/^([a-zA-Z_]+)\s*[:：]\s*(.*)$/);
        if (!kv) continue;
        const key = kv[1].toLowerCase();
        const val = kv[2].trim();
        if (!val) continue;

        if (key === "amount") {
          const num = Number(val.replace(/[^\d.]/g, ""));
          if (Number.isFinite(num) && num > 0) patch.amount = num;
        } else if (key === "category") {
          const matchedCat = matchCategory(categories, val);
          if (matchedCat) patch.category_id = matchedCat.id;
        } else if (key === "note") {
          patch.note = val.slice(0, 80);
        } else if (key === "date") {
          if (/^\d{4}-\d{2}-\d{2}$/.test(val)) patch.expense_date = val;
        } else if (key === "asset") {
          const matchedAst = matchAsset(assets, val);
          if (matchedAst) patch.asset_id = matchedAst.id;
        }
      }

      if (Object.keys(patch).length === 0) {
        await replyTelegram(token, chatId, "❌ 没识别到要修改的字段（格式如 amount: 98）。");
        return Response.json({ ok: true });
      }

      const err = await updateExpense(expenseId, patch);
      if (err) {
        await replyTelegram(token, chatId, `❌ 修改失败 (#${expenseId})`);
      } else {
        await replyTelegram(token, chatId, `✅ 已更新 #${expenseId}`, expenseId);
      }
      return Response.json({ ok: true });
    }

    const parsedText = parseTextExpense(message.text);
    const textGeminiKey = process.env.GEMINI_API_KEY;
    if (textGeminiKey) {
      try {
        const templates = await loadReceiptTemplates(supabaseUrl, supabaseKey);
        const conversationContext = conversationState?.pending_action
          ? `Previous pending conversation state: ${JSON.stringify(conversationState.pending_action)}. User's new reply: ${message.text}`
          : message.text;
        const aiTextResult = await parseReceiptWithGemini(textGeminiKey, null, categories, assets, conversationContext, paymentPlans, undefined, templates, conversationContext);
        if (aiTextResult.ok && aiTextResult.kind === "list_assets") {
          const lines = assets.map((asset) => `${asset.name}${asset.is_main ? " (Main)" : ""}`);
          await replyTelegram(token, chatId, lines.length ? `Available assets:\n${lines.join("\n")}` : "No assets found.");
          return Response.json({ ok: true });
        }
        if (aiTextResult.ok && aiTextResult.kind === "list_categories") {
          const lines = categories.map((category) => category.name);
          await replyTelegram(token, chatId, lines.length ? `Available categories:\n${lines.join("\n")}` : "No categories found.");
          return Response.json({ ok: true });
        }
        if (aiTextResult.ok && (aiTextResult.kind === "update_income" || aiTextResult.kind === "update_expense")) {
          const pending = conversationState?.pending_action;
          const id = aiTextResult.id || Number(pending?.id);
          const fields = aiTextResult.fields;
          const patch: Record<string, unknown> = {};
          if (fields.amount !== undefined) patch.amount = Math.abs(Number(fields.amount));
          if (typeof fields.note === "string") patch.note = fields.note;
          if (typeof fields.income_date === "string") patch.income_date = fields.income_date;
          if (typeof fields.expense_date === "string") patch.expense_date = fields.expense_date;
          if (Object.keys(patch).length === 0) {
            await replyTelegram(token, chatId, "❓ Which field should I update?");
            return Response.json({ ok: true });
          }
          const error = aiTextResult.kind === "update_income" ? await updateIncome(id, patch) : await updateExpense(id, patch);
          if (error) await replyTelegram(token, chatId, `❌ Update failed (#${id})`);
          else { await clearTelegramConversation(supabase, chatId); await replyTelegram(token, chatId, `✅ Updated ${aiTextResult.kind === "update_income" ? "income" : "expense"} #${id}`); }
          return Response.json({ ok: true });
        }
        if (aiTextResult.ok && (aiTextResult.kind === "delete_income" || aiTextResult.kind === "delete_expense")) {
          const pending = conversationState?.pending_action;
          const id = aiTextResult.id || Number(pending?.id);
          const error = aiTextResult.kind === "delete_income" ? await removeIncome(id) : await removeExpense(id);
          if (error) await replyTelegram(token, chatId, `❌ Delete failed (#${id})`);
          else { await clearTelegramConversation(supabase, chatId); await replyTelegram(token, chatId, `✅ Deleted ${aiTextResult.kind === "delete_income" ? "income" : "expense"} #${id}`); }
          return Response.json({ ok: true });
        }
        if (aiTextResult.ok && aiTextResult.kind === "income") {
          await saveIncomeAndNotify({ token, chatId, amount: aiTextResult.amount, asset: matchAsset(assets, aiTextResult.assetName), note: aiTextResult.note, incomeDate: aiTextResult.incomeDate });
          await clearTelegramConversation(supabase, chatId);
          return Response.json({ ok: true });
        }
        if (aiTextResult.ok && aiTextResult.kind === "expense") {
          const aiCategory = matchCategory(categories, aiTextResult.categoryName);
          if (aiCategory) {
            await saveAndNotify({ token, chatId, amount: aiTextResult.amount, category: aiCategory, asset: matchAsset(assets, aiTextResult.assetName), note: aiTextResult.note, expenseDate: aiTextResult.expenseDate, supabaseUrl, supabaseKey });
            await clearTelegramConversation(supabase, chatId);
            return Response.json({ ok: true });
          }
        }
        if (aiTextResult.ok && aiTextResult.kind === "clarify") {
          await saveTelegramConversation(supabase, chatId, "waiting_for_clarification", { question: aiTextResult.question, original_message: message.text });
          await replyTelegram(token, chatId, aiTextResult.question);
          return Response.json({ ok: true });
        }
        await replyTelegram(token, chatId, "❌ AI could not determine the requested API or required fields.");
        return Response.json({ ok: true });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.error("Telegram text AI request failed", error);
        await replyTelegram(token, chatId, `❌ AI request failed: ${reason.slice(0, 180)}`);
        return Response.json({ ok: true });
      }
    }
    if (!parsedText) {
      await replyTelegram(
        token,
        chatId,
        "📸 Send a receipt photo, or type `15.50 Food` to add an expense.",
      );
      return Response.json({ ok: true });
    }
    const textIncomeHint = message.text.toLowerCase();
    if (/salary|income|bonus|commission|allowance|gaji|薪水|收入|奖金|花红|津贴/.test(textIncomeHint)) {
      const textAsset = assets.find((asset) => {
        const name = asset.name.trim().toLowerCase();
        return name.length > 0 && textIncomeHint.includes(name);
      }) ?? null;
      const note = message.text
        .replace(/^\s*\d+(?:\.\d{1,2})?\s*/i, "")
        .replace(/\b(income|salary|bonus|commission|allowance|gaji)\b/gi, "")
        .replace(textAsset?.name ?? "", "")
        .replace(/\s+/g, " ")
        .trim();
      await saveIncomeAndNotify({
        token,
        chatId,
        amount: parsedText.amount,
        asset: textAsset ?? matchAsset(assets, ""),
        note: note || "Income",
        incomeDate: getTodayDateMY(),
      });
      return Response.json({ ok: true });
    }
    amount = parsedText.amount;
    categoryName = parsedText.categoryName;
  } else {
    return Response.json({ ok: true });
  }

  const matchedCategory = matchCategory(categories, categoryName);
  if (!matchedCategory) {
    await replyTelegram(token, chatId, "❌ No categories found in database.");
    return Response.json({ ok: true });
  }

  const matchedAsset = matchAsset(assets, assetName);
  await saveAndNotify({
    token,
    chatId,
    amount,
    category: matchedCategory,
    asset: matchedAsset,
    note,
    expenseDate,
    supabaseUrl,
    supabaseKey,
  });

  return Response.json({ ok: true });
}
