import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;

  const header = request.headers.get("authorization") || "";
  return header === `Bearer ${secret}` || header === secret;
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return Response.json(
      { ok: false, error: "Supabase environment is not configured." },
      { status: 500 },
    );
  }

  const supabase = createClient(supabaseUrl, supabaseKey);

  const { data: category, error: categoryError } = await supabase
    .from("categories")
    .select("id")
    .limit(1)
    .single();

  if (categoryError || !category) {
    return Response.json(
      {
        ok: false,
        error: categoryError?.message || "No category found for keep-alive record.",
      },
      { status: 500 },
    );
  }

  const today = new Date().toISOString().slice(0, 10);

  const { data: inserted, error: insertError } = await supabase
    .from("expenses")
    .insert([
      {
        amount: 0,
        note: "[keep-alive] Supabase active ping",
        expense_date: today,
        category_id: category.id,
      },
    ])
    .select("id")
    .single();

  if (insertError || !inserted) {
    return Response.json(
      {
        ok: false,
        error: insertError?.message || "Failed to insert keep-alive expense.",
      },
      { status: 500 },
    );
  }

  const { error: deleteError } = await supabase
    .from("expenses")
    .delete()
    .eq("id", inserted.id);

  if (deleteError) {
    return Response.json(
      {
        ok: false,
        insertedId: inserted.id,
        error: deleteError.message,
      },
      { status: 500 },
    );
  }

  return Response.json({
    ok: true,
    insertedId: inserted.id,
    deleted: true,
    date: today,
  });
}
