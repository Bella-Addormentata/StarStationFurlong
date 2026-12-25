/** 🕰️ How long ago something was, as a board and a rack's log say it. */

/** "just now", "5 min ago", "3 h ago", "2 d ago", else the date. */
export function noteAge(ts: number, now: number): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 14) return `${d} d ago`;
  return new Date(ts).toLocaleDateString();
}
