/**
 * The line "Settings" writes into a site's own settings file (assets/kiln-config.js): whether people can sign in with
 * Google. It goes right behind `window.KILN = {`, where a line that ends in a comma can always stand. At the end of the
 * list it could not: a file whose last line has no comma, or that ends without a semicolon, was broken by it, and with
 * that file broken the editor starts nowhere on the site.
 */
const START = /^([ \t]*window\.KILN[ \t]*=[ \t]*\{)/m;
const OURS = /\n[ \t]*\/\/ Managed by Kiln Settings[ \t]*\r?\n\s*(?:loginButton:[^\n]*\n\s*)?auth:[ \t]*\{[^}\n]*\}[ \t]*,?/;   // no further: what else stands on that line is the site's
const BUTTON = /\n[ \t]*loginButton:[^\n]*(?=\n)/;
// One written by hand: on a line of its own, and nothing else in it.
const BY_HAND = /\n[ \t]*auth:[ \t]*\{[ \t]*google:[ \t]*(?:true|false)[ \t]*,?[ \t]*\}[ \t]*,?[ \t]*(?=\r?\n)/;

/** The file with the line in it, or null when it is written in a way this does not touch. */
export function withGoogle(text, on) {
  const rest = String(text).replace(OURS, '').replace(BUTTON, '').replace(BY_HAND, '');
  if (!START.test(rest) || /(?:^|[,{]|\*\/)[ \t]*["']?auth["']?[ \t]*:/m.test(rest)) return null;
  const nl = /\r\n/.test(rest) ? '\r\n' : '\n';
  return rest.replace(START, (all) => `${all}${nl}  // Managed by Kiln Settings${nl}  auth: { google: ${on ? 'true' : 'false'} },`);
}

/** Where the file may stand: at the site's own place first, then where a site that is built keeps what goes out as it is. */
export function settingsPlaces(root = '', built = false) {
  const at = String(root || '').replace(/\/+$/, ''), file = 'assets/kiln-config.js';
  return [...new Set([`${at ? `${at}/` : ''}${file}`, ...(built ? ['public', 'static', 'src/static', 'src'].map(d => `${d}/${file}`) : [])])];
}
