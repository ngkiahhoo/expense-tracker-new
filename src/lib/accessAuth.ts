import crypto from "node:crypto";

export const ACCESS_COOKIE_NAME = "expense_tracker_access";
const ACCESS_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

function configuredPassword() {
  return process.env.APP_ACCESS_PASSWORD?.trim() || "";
}

function signingSecret() {
  return process.env.APP_ACCESS_SECRET?.trim() || configuredPassword();
}

function digest(value: string) {
  return crypto.createHmac("sha256", signingSecret()).update(value).digest("hex");
}

export function isAccessConfigured() {
  return Boolean(configuredPassword() && signingSecret());
}

export function verifyAccessPassword(password: string) {
  const expected = configuredPassword();
  const actual = password.trim();
  if (!expected || !actual) return false;
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);
  return expectedBuffer.length === actualBuffer.length && crypto.timingSafeEqual(expectedBuffer, actualBuffer);
}

export function createAccessToken() {
  const issued = `${Date.now()}.${crypto.randomBytes(16).toString("hex")}`;
  return `${issued}.${digest(issued)}`;
}

export function verifyAccessToken(token: string | undefined) {
  if (!token || !isAccessConfigured()) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [issued, nonce, signature] = parts;
  if (!issued || !nonce || !signature || !/^\d+$/.test(issued)) return false;
  const age = Date.now() - Number(issued);
  if (age < 0 || age > ACCESS_COOKIE_MAX_AGE * 1000) return false;
  const expected = digest(`${issued}.${nonce}`);
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(signature);
  return expectedBuffer.length === actualBuffer.length && crypto.timingSafeEqual(expectedBuffer, actualBuffer);
}

export const accessCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: ACCESS_COOKIE_MAX_AGE,
};
