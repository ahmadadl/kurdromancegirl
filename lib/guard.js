const buckets = new Map();

export function checkRateLimit(ip, maxPerMinute = 20) {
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

  if (entry.count > maxPerMinute) {
    return { allowed: false };
  }
  return { allowed: true };
}

export function getClientIp(req) {
  const xff = req.headers?.["x-forwarded-for"];
  if (typeof xff === "string" && xff.length > 0) {
    return xff.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

export function isCleanText(val, maxLen = 2000) {
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > maxLen) return false;
  if (/<script\b|javascript:|on\w+\s*=/i.test(trimmed)) return false;
  return true;
}
