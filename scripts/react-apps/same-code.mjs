/**
 * Is a changed component the same program? Asked of a compiler Kiln did not
 * write: esbuild turns the component into plain JavaScript before and after the
 * change; with the words put where `kilnWords.…` stands and Kiln's attributes
 * and import taken out, the two must be the same text. So white space, character
 * references and quotes are read here by esbuild, not by Kiln.
 */
import { transform } from 'esbuild';
import { parse } from '@babel/parser';

const at = (words, path) => [...path.matchAll(/\.([\w$]+)|\[(\d+)\]/g)].reduce((v, m) => v[m[1] ?? Number(m[2])], words);

export async function sameCode(path, before, after, words) {
  const js = async (code, loader) => (await transform(code, { loader, jsx: 'transform', charset: 'utf8', target: 'esnext', tsconfigRaw: '{}' })).code;
  const kind = path.endsWith('.tsx') ? 'tsx' : path.endsWith('.ts') ? 'ts' : 'jsx';
  const a = await js(before, kind);
  let b = await js(after, kind);
  const added = new Set([...b.matchAll(/"data-kiln-(?:source|inside|attrs)": `[^`]*`/g)].flatMap(m => [...m[0].matchAll(/\$\{([\w$]+)\}/g)].map(x => x[1])));
  b = b.replace(/^import kilnWords from "[^"]+";\n/m, '')
    .replace(/,?\s*"data-kiln-(?:source|pieces|inside|attrs)": (?:"[^"]*"|`[^`]*`)/g, '')
    .replace(/kilnWords((?:\.[\w$]+|\[\d+\])+)/g, (_, p) => JSON.stringify(at(words, p)));
  const was = plain(a);
  for (const n of added) if (!was.includes(JSON.stringify({ type: 'Identifier', name: n }))) b = b.replaceAll(`, ${n}) =>`, ') =>').replaceAll(`, ${n}) {`, ') {');   // an index the change added
  return [was, plain(b)];
}

/** The program without places and spelling. Strings that stand beside each other in an element are one text, as a visitor reads them. */
function plain(code) {
  const said = (n) => (n?.type === 'StringLiteral' ? n.value : n?.type === 'TemplateLiteral' && !n.expressions.length ? n.quasis[0].value.cooked : null);
  const go = (n) => {
    if (Array.isArray(n)) return n.map(go);
    if (!n || typeof n !== 'object') return n;
    if (said(n) !== null) return ['text', said(n)];
    if (n.type === 'LogicalExpression' && n.operator === '||' && said(n.left) === '') return go(n.right);      // a picture the code brings: "" || hero
    if (n.type === 'CallExpression' && n.callee.property?.name === 'createElement') {
      const [what, given, ...kids] = n.arguments, out = [];
      for (const k of kids) { const t = said(k); if (t !== null && typeof out[out.length - 1] === 'string') out[out.length - 1] += t; else out.push(t ?? go(k)); }
      return ['element', go(what), given?.type === 'ObjectExpression' && !given.properties.length ? null : given?.type === 'NullLiteral' ? null : go(given), out];
    }
    return Object.fromEntries(Object.entries(n).filter(([k]) => !['start', 'end', 'loc', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'comments', 'errors'].includes(k)).map(([k, v]) => [k, go(v)]));
  };
  return JSON.stringify(go(parse(code, { sourceType: 'module' }).program));
}
