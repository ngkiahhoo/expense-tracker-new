import { createClient } from "@supabase/supabase-js";
import { createExpense } from "@/services/expenseService";

export const dynamic = "force-dynamic";

const TELEGRAM_API_BASE = "https://api.telegram.org";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

type CategoryRow = {
  id: number;
  name: string;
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

async function replyTelegram(token: string, chatId: string, text: string) {
  await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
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

async function parseReceiptWithGemini(
  apiKey: string,
  image: { base64: string; mimeType: string },
  categories: CategoryRow[],
  caption?: string,
): Promise<{ ok: true; amount: number; categoryName: string } | { ok: false; reason: string }> {
  const categoryList = categories.map((c) => c.name).join(", ");
  const prompt = [
    "Extract the total expense amount (as a positive number, ignoring minus signs like -RM38.30 -> 38.30) and best matching category from this receipt/payment screenshot.",
    `Available categories: [${categoryList}].`,
    caption ? `User note/caption: "${caption}".` : "",
    'Return ONLY valid JSON: {"amount": number, "categoryName": string}.',
    'If you cannot find a total amount, return {"amount": 0, "categoryName": ""}.',
  ]
    .filter(Boolean)
    .join(" ");

  const res = await fetch(
    `${GEMINI_API_BASE}/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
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
      }),
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    return { ok: false, reason: `Gemini HTTP ${res.status}: ${errText.slice(0, 180)}` };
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
    };
    const amount = Math.abs(Number(parsed.amount));
    const categoryName =
      typeof parsed.categoryName === "string" ? parsed.categoryName.trim() : "";
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, reason: `Invalid amount in response: ${cleaned.slice(0, 120)}` };
    }
    return { ok: true, amount, categoryName };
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

export async function POST(request: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return Response.json(
      { ok: false, error: "TELEGRAM_BOT_TOKEN is not configured." },
      { status: 500 },
    );
  }

  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (webhookSecret) {
    const headerSecret = request.headers.get("x-telegram-bot-api-secret-token");
    if (headerSecret !== webhookSecret) {
      return Response.json({ ok: false, error: "Unauthorized." }, { status: 401 });
    }
  }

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
    const { data: categoriesData } = await supabase
      .from("categories")
      .select("id, name")
      .order("id", { ascending: true });
    const categories = (categoriesData ?? []) as CategoryRow[];

    const arrayBuffer = await photo.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    const mimeType = photo.type || "image/png";

    const geminiResult = await parseReceiptWithGemini(
      geminiKey,
      { base64, mimeType },
      categories,
    );
    if (!geminiResult.ok) {
      await replyTelegram(token, chatId, `❌ ${geminiResult.reason}`);
      return Response.json({ ok: false, error: geminiResult.reason }, { status: 422 });
    }

    const matchedCategory = matchCategory(categories, geminiResult.categoryName);
    if (!matchedCategory) {
      await replyTelegram(token, chatId, "❌ No categories found.");
      return Response.json({ ok: false, error: "No categories found." }, { status: 500 });
    }

    const today = getTodayDateMY();
    const error = await createExpense({
      amount: geminiResult.amount,
      currency: "MYR",
      note: "",
      expense_date: today,
      category_id: matchedCategory.id,
      asset_id: null,
    });

    if (error) {
      await replyTelegram(token, chatId, "❌ Failed to save expense.");
      return Response.json({ ok: false, error: "Failed to save expense." }, { status: 500 });
    }

    await replyTelegram(
      token,
      chatId,
      `✅ Added RM ${geminiResult.amount.toFixed(2)}\n📁 ${matchedCategory.name}\n📅 ${today}\n💳 Default Asset`,
    );
    return Response.json({ ok: true, amount: geminiResult.amount, category: matchedCategory.name });
  }

  const update = (await request.json().catch(() => null)) as TelegramUpdate | null;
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
  const { data: categoriesData } = await supabase
    .from("categories")
    .select("id, name")
    .order("id", { ascending: true });
  const categories = (categoriesData ?? []) as CategoryRow[];

  let parsed: { amount: number; categoryName: string } | null = null;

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
    parsed = { amount: geminiResult.amount, categoryName: geminiResult.categoryName };
  } else if (message?.text) {
    parsed = parseTextExpense(message.text);
    if (!parsed) {
      await replyTelegram(
        token,
        chatId,
        "📸 Send a receipt photo, or type `15.50 Food` to add an expense.",
      );
      return Response.json({ ok: true });
    }
  } else {
    return Response.json({ ok: true });
  }

  const matchedCategory = matchCategory(categories, parsed.categoryName);
  if (!matchedCategory) {
    await replyTelegram(token, chatId, "❌ No categories found in database.");
    return Response.json({ ok: true });
  }

  const today = getTodayDateMY();
  const error = await createExpense({
    amount: parsed.amount,
    currency: "MYR",
    note: "",
    expense_date: today,
    category_id: matchedCategory.id,
    asset_id: null,
  });

  if (error) {
    await replyTelegram(token, chatId, "❌ Failed to save expense.");
    return Response.json({ ok: true });
  }

  await replyTelegram(
    token,
    chatId,
    `✅ Added RM ${parsed.amount.toFixed(2)}\n📁 ${matchedCategory.name}\n📅 ${today}\n💳 Default Asset`,
  );
  return Response.json({ ok: true });
}
