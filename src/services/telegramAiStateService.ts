import type { SupabaseClient } from "@supabase/supabase-js";

export async function claimTelegramUpdate(db: SupabaseClient, updateId: number, chatId: string) {
  const { data, error } = await db.from("telegram_processed_updates").insert({ update_id: updateId, chat_id: chatId, status: "processing" }).select("update_id").maybeSingle();
  if (error) {
    if (error.code === "23505") return false;
    throw error;
  }
  return Boolean(data);
}

export async function finishTelegramUpdate(db: SupabaseClient, updateId: number, status: "completed" | "failed", result?: unknown) {
  await db.from("telegram_processed_updates").update({ status, result: result ?? null, completed_at: new Date().toISOString() }).eq("update_id", updateId);
}

export async function getTelegramConversation(db: SupabaseClient, chatId: string) {
  const { data } = await db.from("telegram_conversations").select("*").eq("chat_id", chatId).maybeSingle();
  return data as { chat_id: string; status: string; pending_action: Record<string, unknown> | null; messages: unknown[] } | null;
}

export async function saveTelegramConversation(db: SupabaseClient, chatId: string, status: string, pendingAction: unknown, messages: unknown[] = []) {
  await db.from("telegram_conversations").upsert({ chat_id: chatId, status, pending_action: pendingAction ?? null, messages, updated_at: new Date().toISOString() }, { onConflict: "chat_id" });
}

export async function clearTelegramConversation(db: SupabaseClient, chatId: string) {
  await saveTelegramConversation(db, chatId, "idle", null, []);
}
