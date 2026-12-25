const SENSITIVE_PATTERNS: RegExp[] = [
  /\b(?:pat|eval|web)_[\w-]{43}\b/g,
  /\b(?:ord|apr)_[\w-]{43}\b/g,
  /sk-or-[A-Za-z0-9-]{8,}/g,
  /Bearer\s+\S+/gi,
  /(?:postgres|postgresql|mysql):\/\/[^\s"']+/gi,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
];

export function redactText(value: string): string {
  let out = value;
  for (const pattern of SENSITIVE_PATTERNS) {
    out = out.replace(pattern, "[redacted]");
  }
  return out;
}

export function redactValue(value: unknown): unknown {
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map(redactValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (/(?:secret|password|authorization|cookie|confirmationId|confirmationReference|approvalReference|approvalId|approvalRef|deliveryAddress|databaseUrl|apiKey|api_key|bearer)/i.test(key) ||
          (/token/i.test(key) && !/(?:usage|note|count|tokens)/i.test(key))) {
        out[key] = "[redacted]";
      } else {
        out[key] = redactValue(entry);
      }
    }
    return out;
  }
  return value;
}
