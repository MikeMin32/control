import { AppError } from "../errors";

// A separate, deliberately limited Telegram label. Never copy inventory fields.
export function reminderName(value: unknown): string {
  if (typeof value !== "string" || !/^[\p{L}\p{N} _()-]{1,48}$/u.test(value.trim()) ||
      !value.trim() || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value.trim())) {
    throw new AppError("Use 1–48 letters, numbers, spaces, underscores, hyphens or brackets.");
  }
  return value.trim();
}
