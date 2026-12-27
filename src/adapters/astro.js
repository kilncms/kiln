/**
 * Astro source adapter (SOURCE-MODE-SPEC §4.2, §16.1).
 *
 * Teaches Kiln to edit the SOURCES an Astro site is built from — markdown
 * content-collection entries and their YAML frontmatter — instead of the
 * generated HTML. Pure functions over text: no network, no filesystem, no
 * credentials (§14). All writes are surgical splices; everything outside an
 * edited value round-trips byte-identical (§8.3).
 *
 * Pointer roots this adapter understands (§4.3):
 *   /frontmatter/<key>[/…]   a value in the entry's frontmatter (YAML between
 *                            --- fences, or TOML between +++ fences)
 *   /body                    the markdown body, whole
 *
 * File support:
 *   .md / .markdown  — frontmatter + body
 *   .mdx             — frontmatter, and the body's prose: an edit to an MDX
 *                      body is taken only when its code (imports, exports,
 *                      components, expressions) is exactly as it was, in the
 *                      same order, with none added. Kiln never edits code (§8.4).
 */

import { parsePointer } from './pointer.js';
import { frontmatterRange as findFrontmatter, applyFrontmatterEdits, readFrontmatterValue, validateFrontmatter, formatName, frontmatterText } from './frontmatter.js';
import { mdxCode } from './markdown.js';
import { detectScore } from './detect.js';

const MD_EXT = /\.(md|markdown)$/i;
const MDX_EXT = /\.mdx$/i;

/** Locate the frontmatter: { format, fmStart, fmEnd, bodyStart } or null (YAML or TOML; Astro reads both). */
function frontmatterRange(text) {
  const r = findFrontmatter(text);
  return r && r.format !== 'json' ? r : null;
}

/** Parse a source file into the addressable shape read()/tests use. */
function parseSource(text, path) {
  const r = frontmatterRange(text);
  if (!r) return { frontmatter: null, fmText: null, format: null, bodyStart: 0, body: text };
  return {
    frontmatter: { start: r.fmStart, end: r.fmEnd },
    format: r.format,
    fmText: text.slice(r.fmStart, r.fmEnd),
    bodyStart: r.bodyStart,
    body: text.slice(r.bodyStart),
  };
}

/** The same code, in the same order, none added: what an MDX body edit must keep. */
export function sameCode(oldBody, newBody) {
  const a = mdxCode(oldBody);
  const b = mdxCode(newBody);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export default {
  id: 'astro',
  displayName: 'Astro',

  /** Which file paths this adapter will write at all. */
  canEdit(path) {
    return MD_EXT.test(String(path || '')) || MDX_EXT.test(String(path || ''));
  },

  /** Confidence 0..1 that a shallow file listing is an Astro repo (§7.1). */
  detect(files) {
    return detectScore('astro', files);
  },

  /**
   * Which source file(s) could have produced this URL, best guess first.
   * Informational in v1 — provenance attributes carry the real file per field.
   */
  mapRoute(pathname) {
    let p = String(pathname || '/').replace(/^\/+/, '').replace(/\/+$/, '');
    if (p === '') p = 'index';
    const base = `src/pages/${p}`;
    return [`${base}.astro`, `${base}.md`, `${base}/index.astro`, `${base}/index.md`];
  },

  /** Parse a source file into an addressable tree. */
  parse(text, path) {
    return parseSource(String(text), path);
  },

  /**
   * An entry at a glance: { format, fields, body }. `fields` holds the
   * top-level front matter values that are text, numbers, yes/no, dates
   * (written YYYY-MM-DD) or lists of those; a group of fields is left out.
   */
  fields(text, path) {
    const src = parseSource(String(text), path);
    const out = { format: src.format, fields: {}, body: src.body };
    if (src.fmText == null) return out;
    const all = readFrontmatterValue(src.format, src.fmText, []);
    if (!all || typeof all !== 'object' || Array.isArray(all)) return out;
    const plain = (v) => (v instanceof Date ? (Number.isNaN(v.getTime()) ? undefined : v.toISOString().slice(0, 10))
      : ['string', 'number', 'boolean'].includes(typeof v) ? v : undefined);
    for (const [k, v] of Object.entries(all)) {
      if (Array.isArray(v)) { const items = v.map(plain); if (items.every(i => i !== undefined)) out.fields[k] = items; continue; }
      const p = plain(v);
      if (p !== undefined) out.fields[k] = p;
    }
    return out;
  },

  /** The text of a new entry: YAML front matter from `fields`, a blank line, and its text. */
  newEntry(fields, body = '') {
    const text = String(body || '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
    return `---\n${frontmatterText('yaml', fields)}---\n${text ? `\n${text}\n` : ''}`;
  },

  /** Read one pointer's current value (editor prefill, tests). */
  read(parsed, pointer) {
    const segs = Array.isArray(pointer) ? pointer : parsePointer(String(pointer));
    if (!segs || !segs.length) return undefined;
    if (segs[0] === 'body' && segs.length === 1) return parsed.body;
    if (segs[0] === 'frontmatter' && segs.length > 1 && parsed.fmText != null) {
      return readFrontmatterValue(parsed.format, parsed.fmText, segs.slice(1));
    }
    return undefined;
  },

  /**
   * Apply edits and re-serialise. Mirrors engine.applyEdits()'s contract:
   *   edits: [{ pointer: '/frontmatter/title', value, type?, key? }]
   *   returns { content, applied: [key], skipped: [{ key, reason }] }
   * Never throws on a bad pointer — skips it with a reason (§8.1). A file this
   * adapter cannot parse is never written.
   */
  applyEdits(text, edits, path) {
    const raw = String(text);
    const applied = [];
    const skipped = [];
    const fmEdits = [];
    let bodyEdit = null;

    const mdx = MDX_EXT.test(String(path || ''));
    if (!this.canEdit(path)) {
      return { content: raw, applied: [], skipped: (edits || []).map(e => ({ key: e.key ?? e.pointer, reason: 'file type not editable by this adapter' })) };
    }

    for (const e of edits || []) {
      const key = e.key ?? e.pointer;
      const segs = parsePointer(String(e.pointer || ''));
      if (!segs || !segs.length) { skipped.push({ key, reason: 'malformed pointer' }); continue; }
      if (segs[0] === 'frontmatter' && segs.length > 1) {
        fmEdits.push({ key, segs: segs.slice(1), value: e.value, type: e.type, ...(e.add === true && { add: true }) });
      } else if (segs[0] === 'body' && segs.length === 1) {
        if (bodyEdit) { skipped.push({ key, reason: `duplicate pointer of "${bodyEdit.key}"` }); continue; }
        if (typeof e.value !== 'string') { skipped.push({ key, reason: 'body must be text' }); continue; }
        bodyEdit = { key, value: e.value };
      } else {
        skipped.push({ key, reason: 'unsupported pointer root' });
      }
    }

    const src = parseSource(raw, path);
    let out = raw;

    if (fmEdits.length) {
      if (!src.frontmatter) {
        for (const e of fmEdits) skipped.push({ key: e.key, reason: 'file has no frontmatter' });
      } else {
        const r = applyFrontmatterEdits(src.format, src.fmText, fmEdits);
        skipped.push(...r.skipped);
        if (r.text !== null && r.applied.length) {
          out = out.slice(0, src.frontmatter.start) + r.text + out.slice(src.frontmatter.end);
          applied.push(...r.applied);
        }
      }
    }

    if (bodyEdit) {
      // Recompute the body offset against the (possibly re-spliced) text.
      const now = parseSource(out, path);
      const start = now.bodyStart;
      const old = out.slice(start);
      // In MDX the code stays exactly as it was: an edit that would change,
      // move or add an import, an export, a component or an expression is not made.
      if (mdx && !sameCode(old, bodyEdit.value)) {
        skipped.push({ key: bodyEdit.key, reason: 'MDX code may not change: components, expressions, imports and exports stay as written' });
        return { content: out, applied, skipped };
      }
      // The file stays as it was around the text: the blank lines between the
      // frontmatter and the text, and whatever ends the file after it. Blank
      // lines sent around the new text are not added to those.
      const lead = /^(?:[ \t]*\r?\n)*/.exec(old)[0];
      const had = old.slice(lead.length);
      const text = bodyEdit.value.replace(/^(?:[ \t]*\r?\n)+/, '').replace(/\s+$/, '');
      let tail = /\s*$/.exec(had)[0];
      // A file with no text yet: the new text ends with a line break.
      if (!had && text) tail = /\r\n/.test(out) ? '\r\n' : '\n';
      out = out.slice(0, start) + lead + (text ? text + tail : '');
      applied.push(bodyEdit.key);
    }

    return { content: out, applied, skipped };
  },

  /** Cheap pre-commit validation (§9). Returns null, or a plain reason. */
  validate(text, path) {
    const src = parseSource(String(text), path);
    if (src.frontmatter) {
      const bad = validateFrontmatter(src.format, src.fmText);
      if (bad) return `frontmatter is not valid ${formatName(src.format)}: ${bad}`;
    }
    return null;
  },

  /** What Kiln should tell the host / the wizard should verify (§15). */
  buildHints() {
    return { framework: 'Astro', buildCommand: 'astro build', minNodeVersion: 18, outputDir: 'dist', publicDir: 'public' };
  },

  /** Paths an editor may never reach, beyond the global refusal list (§8.4). */
  sensitivePaths() {
    return ['.kiln/', 'astro.config.mjs', 'astro.config.js', 'astro.config.ts', 'src/content.config.ts', 'src/content/config.ts'];
  },
};
