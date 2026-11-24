/**
 * Formats a numeric sum cleanly for pasting into Excel, UzASBO, or a calculator:
 * - Rounds to 2 decimal places to avoid floating-point artifacts (e.g. 100.00000001 -> "100")
 * - Removes thousand spaces so pasted values are parsed as real numbers
 * - Preserves sign and minimal decimals (e.g. -1250000.5 -> "-1250000.5", 450000 -> "450000")
 */
export function formatMoneyForClipboard(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  if (Object.is(rounded, -0) || rounded === 0) return '0';
  if (Number.isInteger(rounded)) return String(rounded);
  return String(rounded);
}

/**
 * Copies plain text to the user's clipboard with a reliable fallback for iframe/HTTP contexts.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback (common inside sandboxed iframes or HTTP LAN)
  }

  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
