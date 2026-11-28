const buckets = new Map();

export function checkRateLimit(ip, maxPerMinute = 15) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const key = ip || "unknown";
  const entry = buckets.get(key) || { count: 0, resetAt: now + windowMs };

  if (now > entry.resetAt) {
    entry.count = 1;
    entry.resetAt = now + windowMs;
    buckets.set(key, entry);
    return { allowed: true };
  }

  entry.count += 1;
  buckets.set(key, entry);
  return { allowed: entry.count <= maxPerMinute };
}

export function getClientIp(req) {
  const xff = req.headers?.["x-forwarded-for"];
  if (typeof xff === "string" && xff.length > 0) {
    return xff.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

export function isJsonRequest(req) {
  const ct = req.headers?.["content-type"] || "";
  return typeof ct === "string" && ct.toLowerCase().includes("application/json");
}

export function sanitizeText(val, maxLen = 2000) {
  if (typeof val !== "string") return null;
  const cleaned = val
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  if (!cleaned || cleaned.length > maxLen) return null;
  if (/<script\b|javascript:|on\w+\s*=/i.test(cleaned)) return null;
  return cleaned;
}
