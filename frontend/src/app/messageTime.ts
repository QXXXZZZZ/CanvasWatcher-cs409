// Short times for chat history rows and community messages. No imports, so the tests can load it.

/** "3:45 PM" today, "Yesterday", "Dec 5" this year, "Dec 5, 2025" before that. */
export function shortTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(date, now)) return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return "Yesterday";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** A one-line preview of a message for a list row. */
export function preview(body: string, length = 90): string {
  const line = body.replace(/\s+/g, " ").trim();
  return line.length > length ? `${line.slice(0, length - 1).trimEnd()}…` : line;
}

/** Whether a message starts a new run: a different author, or more than 5 minutes after the last one. */
export function startsRun(previous: { author: { id: string }; created_at: string } | undefined, message: { author: { id: string }; created_at: string }): boolean {
  if (!previous || previous.author.id !== message.author.id) return true;
  return Date.parse(message.created_at) - Date.parse(previous.created_at) > 5 * 60_000;
}
