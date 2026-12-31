import { createClient } from "@supabase/supabase-js";
import { createExpense, removeExpense, updateExpense } from "@/services/expenseService";

export const dynamic = "force-dynamic";

const TELEGRAM_API_BASE = "https://api.telegram.org";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

type CategoryRow = {
  id: number;
  name: string;
};

type AssetRow = {
  id: number;
  name: string;
  is_main?: boolean | null;
};

type TelegramPhotoSize = {
  file_id: string;
  file_size?: number;
};

type TelegramUpdate = {
  message?: {
    chat?: { id?: number | string };
    text?: string;
    caption?: string;
    photo?: TelegramPhotoSize[];
    reply_to_message?: {
      text?: string;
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
) {
  const body: Record<string, unknown> = { chat_id: chatId, text };
  if (expenseId) {
    body.reply_markup = {
      inline_keyboard: [
        [
          { text: "❌ 撤销这笔", callback_data: `undo:${expenseId}` },
          { text: "✏️ 修改", callback_data: `edit:${expenseId}` },
        ],
      ],
    };
  }
  await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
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
      amount: number;
      categoryName: string;
      note: string;
      assetName: string;
      expenseDate: string;
    }
  | { ok: false; reason: string; is503?: boolean };

async function parseReceiptWithGemini(
  apiKey: string,
  image: { base64: string; mimeType: string },
  categories: CategoryRow[],
  assets: AssetRow[],
  caption?: string,
): Promise<GeminiParsedResult> {
  const categoryList = categories.map((c) => c.name).join(", ");
  const assetList = assets.map((a) => a.name).join(", ");
  const today = getTodayDateMY();
  const prompt = [
    "Extract expense details from this receipt or payment screenshot.",
    `Available categories: [${categoryList}].`,
    assetList ? `Available assets/wallets: [${assetList}].` : "",
    caption ? `User note/caption: "${caption}".` : "",
    `Today's date is ${today}.`,
    'Return ONLY valid JSON: {"amount": number, "categoryName": string, "note": string, "assetName": string, "expenseDate": "YYYY-MM-DD"}.',
    "- amount: positive total number (e.g. -RM38.30 -> 38.30). If not found, 0.",
    "- note: short merchant or item name (e.g. '99 Speedmart'), or empty string if unclear.",
    "- assetName: best matching asset from Available assets, or empty string if unclear.",
    `- expenseDate: transaction date in YYYY-MM-DD format if visible on receipt, otherwise "${today}".`,
  ]
    .filter(Boolean)
    .join(" ");

  const url = `${GEMINI_API_BASE}/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`;
  const bodyStr = JSON.stringify({
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: image.mimeType,
              data: image.base64,
            },
          },
        ],
      },
    ],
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
    return { ok: false, reason: "Gemini returned empty text." };
  }

  try {
    const cleaned = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const parsed = JSON.parse(cleaned) as {
      amount?: unknown;
      categoryName?: unknown;
      note?: unknown;
      assetName?: unknown;
      expenseDate?: unknown;
    };
    const amount = Math.abs(Number(parsed.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, reason: `Invalid amount in response: ${cleaned.slice(0, 120)}` };
    }
    const categoryName = typeof parsed.categoryName === "string" ? parsed.categoryName.trim() : "";
    const note = typeof parsed.note === "string" ? parsed.note.trim().slice(0, 80) : "";
    const assetName = typeof parsed.assetName === "string" ? parsed.assetName.trim() : "";
    const rawDate = typeof parsed.expenseDate === "string" ? parsed.expenseDate.trim() : "";
    const expenseDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : today;

    return { ok: true, amount, categoryName, note, assetName, expenseDate };
  } catch {
    return { ok: false, reason: `Failed to parse JSON: ${rawText.slice(0, 120)}` };
  }
}

function parseTextExpense(
  text: string,
): { amount: number; categoryName: string } | null {
  const match = text.trim().match(/^(\d+(?:\.\d{1,2})?)(?:\s+(.+))?$/);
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
    const partial = categories.find(
      (c) =>
        c.name.toLowerCase().includes(needle) ||
        needle.includes(c.name.toLowerCase()),
    );
    if (partial) return partial;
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
    const partial = assets.find(
      (a) =>
        a.name.toLowerCase().includes(needle) ||
        needle.includes(a.name.toLowerCase()),
    );
    if (partial) return partial;
  }
  return assets.find((a) => a.is_main) ?? assets[0];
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
    await replyTelegram(token, chatId, "❌ Failed to save expense.");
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
    const [{ data: categoriesData }, { data: assetsData }] = await Promise.all([
      supabase.from("categories").select("id, name").order("id", { ascending: true }),
      supabase.from("assets").select("id, name, is_main").order("id", { ascending: true }),
    ]);
    const categories = (categoriesData ?? []) as CategoryRow[];
    const assets = (assetsData ?? []) as AssetRow[];

    const arrayBuffer = await photo.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    const mimeType = photo.type || "image/png";

    const geminiResult = await parseReceiptWithGemini(
      geminiKey,
      { base64, mimeType },
      categories,
      assets,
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

  if (update?.callback_query) {
    const cb = update.callback_query;
    const cbChatId = cb.message?.chat?.id ? String(cb.message.chat.id) : "";
    const allowedChatId = process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
    if (allowedChatId && cbChatId !== allowedChatId) {
      await answerCallback(token, cb.id, "⛔ Unauthorized.");
      return Response.json({ ok: true });
    }

    const data = cb.data ?? "";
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
      const [{ data: categoriesData }, { data: assetsData }] = await Promise.all([
        supabase.from("categories").select("id, name").order("id", { ascending: true }),
        supabase.from("assets").select("id, name, is_main").order("id", { ascending: true }),
      ]);
      const categories = (categoriesData ?? []) as CategoryRow[];
      const assets = (assetsData ?? []) as AssetRow[];

      const geminiResult = await parseReceiptWithGemini(geminiKey, image, categories, assets);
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

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) {
    await replyTelegram(token, chatId, "❌ Supabase is not configured.");
    return Response.json({ ok: true });
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const [{ data: categoriesData }, { data: assetsData }] = await Promise.all([
    supabase.from("categories").select("id, name").order("id", { ascending: true }),
    supabase.from("assets").select("id, name, is_main").order("id", { ascending: true }),
  ]);
  const categories = (categoriesData ?? []) as CategoryRow[];
  const assets = (assetsData ?? []) as AssetRow[];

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

    const geminiResult = await parseReceiptWithGemini(
      geminiKey,
      image,
      categories,
      assets,
      message.caption,
    );
    if (!geminiResult.ok) {
      await replyTelegram(
        token,
        chatId,
        `❌ ${geminiResult.reason}\nTry sending e.g. \`15.50 Food\`.`,
      );
      return Response.json({ ok: true });
    }
    amount = geminiResult.amount;
    categoryName = geminiResult.categoryName;
    note = geminiResult.note;
    assetName = geminiResult.assetName;
    expenseDate = geminiResult.expenseDate;
  } else if (message?.text) {
    const replyText = message.reply_to_message?.text ?? "";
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
    if (!parsedText) {
      await replyTelegram(
        token,
        chatId,
        "📸 Send a receipt photo, or type `15.50 Food` to add an expense.",
      );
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
