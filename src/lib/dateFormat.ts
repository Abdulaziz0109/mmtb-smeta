/**
 * Formats an ISO timestamp into crisp Uzbek accounting format: "DD.MM.YYYY, HH:mm".
 */
export function formatUpdatedAtUz(iso?: string | null): string {
  if (!iso) return 'Hali yangilanmagan';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Hali yangilanmagan';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
