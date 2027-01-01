import { NextRequest, NextResponse } from "next/server";
import { ACCESS_COOKIE_NAME, isAccessConfigured, verifyAccessToken } from "@/lib/accessAuth";

const publicPaths = new Set([
  "/access",
  "/api/access/login",
  "/api/access/logout",
  "/api/cron/expense-reminder",
  "/api/cron/monthly-export",
  "/api/cron/stock-price-sync",
  "/api/telegram/webhook",
]);

export function proxy(request: NextRequest) {
  if (!isAccessConfigured()) return NextResponse.next();
  const path = request.nextUrl.pathname;
  if (publicPaths.has(path) || path.startsWith("/_next/") || path === "/favicon.ico" || path === "/site.webmanifest") return NextResponse.next();
  if (verifyAccessToken(request.cookies.get(ACCESS_COOKIE_NAME)?.value)) return NextResponse.next();
  if (path.startsWith("/api/")) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const url = request.nextUrl.clone();
  url.pathname = "/access";
  url.searchParams.set("next", path);
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!.*\\..*).*)", "/api/:path*"] };
