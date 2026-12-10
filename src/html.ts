// Ported from the app (src/core/jobs/html.ts). Keep the two in sync by hand.
const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bull: '•', middot: '·', euro: '€', pound: '£',
  copy: '©', reg: '®', trade: '™', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', uuml: 'ü',
  ouml: 'ö', auml: 'ä', szlig: 'ß',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try {
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      } catch {
        return m;
      }
    }
    return NAMED[e] ?? NAMED[e.toLowerCase()] ?? m;
  });
}

// An escaped tag, possibly escaped more than once: "&lt;div", "&amp;lt;/p", "&amp;amp;lt;span".
const ESCAPED_TAG = /&(?:amp;)*lt;\s*\/?[a-z!]/i;
// A real-looking tag. Strict, so plain text like "a < b and c > d" survives.
const TAG = /<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/gi;

function stripTags(s: string): string {
  return s
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/(p|div|h[1-6]|ul|ol|tr|section)\s*>/gi, '\n')
    .replace(/<\s*li\b[^>]*>/gi, '\n- ')
    .replace(TAG, '');
}

/**
 * HTML → readable plain text. Handles entity-escaped markup (Arbeitnow, Greenhouse:
 * "&lt;div class=&quot;content-intro&quot;&gt;…"), double-escaped markup from JSON-LD
 * ("&amp;lt;p&amp;gt;") and a mix of real and escaped tags: decode until no escaped tags
 * remain, strip, decode, then strip any tags that only appeared after decoding.
 */
export function htmlToText(input: string | null | undefined): string {
  let s = input ?? '';
  for (let i = 0; i < 3 && ESCAPED_TAG.test(s); i++) s = decodeEntities(s);
  s = decodeEntities(stripTags(s));
  if (new RegExp(TAG.source, 'i').test(s)) s = stripTags(s);
  return s
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
