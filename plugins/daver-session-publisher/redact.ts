/**
 * Assistant-text redaction (ADR-0021).
 *
 * Pure module: no plugin/runtime imports, no I/O, no environment access.
 *
 * One ordered rule table, transcribed verbatim from the ADR. Each line is
 * `<pattern>\t<replacement>`; a leading `(?i)` is lifted into the JS `i` flag
 * and replacements use `$1` (never `${1}`) so the same table can be transcribed
 * into Go/RE2 with identical output.
 */

/** Final snippet bound, counted in Unicode code points (never bytes). */
export const SNIPPET_MAX_RUNES = 280

interface RedactionRule {
  readonly pattern: RegExp
  readonly replacement: string
}

/**
 * The exact 18-rule table from ADR-0021, in apply order.
 * Tabs separate the pattern from its replacement.
 */
const RULE_TABLE = String.raw`(?i)bearer\s+[A-Za-z0-9._~+/=-]{8,}	Bearer [redacted]
-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----	[redacted]
-----BEGIN PGP PRIVATE KEY BLOCK-----[\s\S]*?-----END PGP PRIVATE KEY BLOCK-----	[redacted]
\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b	[redacted]
(?i)\b([a-z][a-z0-9+.-]*://)[^\s/@:]+:[^\s/@]+@	$1[redacted]@
(?i)\b(\w*(?:api[_-]?key|access[_-]?key|secret|token|password|passwd|pwd|authorization))\b\s*[:=]\s*['"]?([A-Za-z0-9_./+=-]{12,})	$1=[redacted]
\bsk(?:[-_](?:live|test))?[-_][A-Za-z0-9_-]{16,}\b	[redacted]
\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b	[redacted]
\b(?:AKIA|ASIA)[0-9A-Z]{16}\b	[redacted]
\bAIza[0-9A-Za-z_-]{35}\b	[redacted]
\bxox[baprs]-[A-Za-z0-9-]{10,}\b	[redacted]
\bhf_[A-Za-z0-9]{20,}\b	[redacted]
\bnpm_[A-Za-z0-9]{20,}\b	[redacted]
\bglpat-[A-Za-z0-9_-]{20,}\b	[redacted]
\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b	[redacted]
\bAGE-SECRET-KEY-1[0-9A-Z]{20,}\b	[redacted]
\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b	[email]
\b[A-Za-z0-9+/=_-]{32,}\b	[redacted]`

function compileRule(line: string): RedactionRule {
  const separator = line.indexOf("\t")
  if (separator < 0) throw new Error("redaction rule is missing its tab separator")

  let source = line.slice(0, separator)
  const replacement = line.slice(separator + 1)
  let flags = "g"
  if (source.startsWith("(?i)")) {
    source = source.slice(4)
    flags += "i"
  }
  return { pattern: new RegExp(source, flags), replacement }
}

/** Compiled rules, exported for tests that assert the table shape. */
export const REDACTION_RULES: readonly RedactionRule[] = RULE_TABLE.split("\n")
  .filter((line) => line.length > 0)
  .map(compileRule)

/** Unicode `Cf` format characters plus the explicit bidi controls. */
const FORMAT_CHARS =
  /[\p{Cf}\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu

/** Remove Unicode format characters and bidi controls. */
export function stripFormatChars(text: string): string {
  return text.replace(FORMAT_CHARS, "")
}

/** Collapse control characters and whitespace runs to single spaces. */
export function collapseWhitespace(text: string): string {
  return text.replace(/[\s\p{Cc}]+/gu, " ").trim()
}

/**
 * Apply the ordered rule table to the full text. No truncation here: running
 * before the cap preserves PEM `BEGIN … END` pairing and URL userinfo.
 */
export function redactText(text: string): string {
  let output = text
  for (const rule of REDACTION_RULES) {
    output = output.replace(rule.pattern, rule.replacement)
  }
  return output
}

/**
 * Full pipeline: redact the full text, strip format characters, collapse
 * whitespace, then cap at 280 runes.
 */
export function sanitizeSnippet(text: string): string {
  const redacted = redactText(text)
  const stripped = stripFormatChars(redacted)
  const collapsed = collapseWhitespace(stripped)
  return Array.from(collapsed).slice(0, SNIPPET_MAX_RUNES).join("")
}
