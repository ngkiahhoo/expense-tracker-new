import { NextResponse } from "next/server";
import { accessCookieOptions, createAccessToken, isAccessConfigured, verifyAccessPassword, ACCESS_COOKIE_NAME } from "@/lib/accessAuth";

export async function POST(request: Request) {
  if (!isAccessConfigured()) return NextResponse.json({ error: "Access protection is not configured." }, { status: 503 });
  let body: { password?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  if (typeof body.password !== "string" || !verifyAccessPassword(body.password)) return NextResponse.json({ error: "Invalid password." }, { status: 401 });
  const response = NextResponse.json({ ok: true });
  response.cookies.set(ACCESS_COOKIE_NAME, createAccessToken(), accessCookieOptions);
  return response;
}
