/**
 * Derive the short project/source label the BFF archives with a saved run.
 *
 * The label is the basename of the session's directory, never typed by the
 * owner (ADR-0022). It is sanitized to a bounded ASCII charset so the durable
 * column is predictable; an empty or unusable path becomes `unknown`.
 */

export const PROJECT_LABEL_MAX = 64

export function projectLabel(directory: string | undefined): string {
  if (typeof directory !== "string") return "unknown"

  const trimmed = directory.trim().replace(/\/+$/, "")
  if (!trimmed) return "unknown"

  const base = trimmed.slice(trimmed.lastIndexOf("/") + 1).trim()
  if (!base) return "unknown"

  const cleaned = base
    .replace(/[^A-Za-z0-9._-]/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, PROJECT_LABEL_MAX)

  return cleaned.length > 0 ? cleaned : "unknown"
}
