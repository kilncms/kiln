/**
 * "Add a form" in the editor: the three starting points, the field list the
 * owner edits, and the plain HTML written into the page. Kiln checks the form
 * when the owner presses Add or Save, and keeps it when the page is published
 * (POST /editor/forms then gives its id and the address it posts to); this
 * HTML is a normal change to the page. It is the same
 * markup the dashboard's "Copy the HTML" gives (worker/forms.js formHtml),
 * with the owner's button text, so the page stays plain HTML that works with
 * no script at all.
 */

export const FORM_TYPES = [
  ['text', 'Short text'], ['email', 'Email'], ['tel', 'Phone'], ['textarea', 'Long text'],
  ['select', 'Dropdown'], ['checkbox', 'Checkbox'], ['date', 'Date'],
];

export const FORM_TEMPLATES = {
  contact: { title: 'Contact', name: 'Contact', button: 'Send', fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'email', label: 'Email', type: 'email', required: true },
    { name: 'phone', label: 'Phone', type: 'tel', required: false },
    { name: 'message', label: 'Message', type: 'textarea', required: true },
  ] },
  signup: { title: 'Sign-up', name: 'Sign-up', button: 'Sign up', fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'email', label: 'Email', type: 'email', required: true },
    { name: 'news', label: 'Send me news', type: 'checkbox', required: false },
  ] },
  booking: { title: 'Booking request', name: 'Booking request', button: 'Send the request', fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'email', label: 'Email', type: 'email', required: true },
    { name: 'phone', label: 'Phone', type: 'tel', required: false },
    { name: 'date', label: 'Preferred date', type: 'date', required: false },
    { name: 'message', label: 'Message', type: 'textarea', required: false },
  ] },
};

/** A copy of a template, so editing it leaves the template as it was. */
export const fromTemplate = (key) => {
  const t = FORM_TEMPLATES[key] || FORM_TEMPLATES.contact;
  return { name: t.name, button: t.button, thanks: '', fields: t.fields.map(f => ({ ...f })) };
};

/** A field name made from its label: what the entry's columns are called. A field that already has one keeps it. */
export function fieldNames(fields) {
  const seen = new Set();
  return fields.map((f) => {
    let name = typeof f.name === 'string' && /^[A-Za-z0-9_.\-[\]]{1,80}$/.test(f.name) && !f.name.startsWith('_kiln') && !seen.has(f.name) ? f.name : '';
    if (!name) {
      const base = String(f.label || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'field';
      name = base;
      for (let n = 2; seen.has(name) || name.startsWith('_kiln') || name === 'cf-turnstile-response'; n++) name = `${base}_${n}`;
    }
    seen.add(name);
    return { ...f, name };
  });
}

/** What the panel holds, as /editor/forms takes it: { name, fields, thanks } (and id when it changes a form). */
export function formForService(model) {
  const fields = fieldNames(model.fields).map((f) => {
    const out = { name: f.name, label: String(f.label || '').trim(), type: f.type, required: !!f.required };
    if (f.type === 'select') out.options = (Array.isArray(f.options) ? f.options : String(f.options || '').split('\n')).map(o => String(o).trim()).filter(Boolean);
    return out;
  });
  return { ...(model.id ? { id: model.id } : {}), name: String(model.name || '').trim() || 'Form', fields, thanks: String(model.thanks || '').trim() };
}

/** What the panel says is missing before anything is sent: '' when the form can be saved. */
export function formProblem(model) {
  if (!model.fields.length) return 'A form needs at least one field.';
  const blank = model.fields.find(f => !String(f.label || '').trim());
  if (blank) return 'Every field needs a label.';
  const dd = model.fields.find(f => f.type === 'select' && !(Array.isArray(f.options) ? f.options : String(f.options || '').split('\n')).some(o => String(o).trim()));
  if (dd) return `“${dd.label}” needs its choices, one on each line.`;
  return '';
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oneLine = (v, most) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '');

/**
 * The mark of a field list (its names, kinds and which are required), exactly as worker/forms.js fieldsStamp makes it
 * (a test holds the two together). The form's HTML carries it, so the service knows which list a visitor's page has.
 */
export function fieldsStamp(fields) {
  const text = (Array.isArray(fields) ? fields : []).map(f => `${f?.name}\u0000${f?.type}\u0000${f?.required ? 1 : 0}`).join('\u0001');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The form's HTML, exactly as worker/forms.js formHtml writes it (a test holds the two together). */
export function formHtml(form, action) {
  const fields = Array.isArray(form?.fields) ? form.fields : [];
  const at = (n) => `kf-${String(form.id || '').slice(0, 6)}-${String(n).replace(/[^A-Za-z0-9_-]+/g, '-')}`;
  const lines = [`<form action="${esc(action)}" method="post" class="kiln-form" data-kiln-form="${esc(form.id)}">`];
  for (const f of fields) {
    const req = f.required ? ' required' : '', id = at(f.name), label = `<label for="${esc(id)}">${esc(f.label)}</label>`;
    if (f.type === 'checkbox') lines.push(`  <p><input type="checkbox" id="${esc(id)}" name="${esc(f.name)}" value="Yes"${req}> ${label}</p>`);
    else if (f.type === 'textarea') lines.push(`  <p>${label}<br><textarea id="${esc(id)}" name="${esc(f.name)}" rows="5"${req}></textarea></p>`);
    else if (f.type === 'select') lines.push(`  <p>${label}<br><select id="${esc(id)}" name="${esc(f.name)}"${req}><option value="">Choose one</option>${(f.options || []).map(o => `<option>${esc(o)}</option>`).join('')}</select></p>`);
    else lines.push(`  <p>${label}<br><input type="${esc(f.type)}" id="${esc(id)}" name="${esc(f.name)}"${f.type === 'email' ? ' autocomplete="email"' : f.type === 'tel' ? ' autocomplete="tel"' : ''}${req}></p>`);
  }
  lines.push(`  <input type="hidden" name="_kiln_v" value="${fieldsStamp(fields)}">`);   // which field list this page has
  lines.push('  <p style="position:absolute;left:-10000px" aria-hidden="true"><label>Leave this empty <input type="text" name="_kiln_hp" tabindex="-1" autocomplete="off"></label></p>');
  // `look`: the style of the button this one took the place of (button-look.js). Only the editor hands one in.
  lines.push(`  <p><button type="submit"${form.look ? ` style="${esc(form.look)}"` : ''}>${esc(oneLine(form.button, 80) || 'Send')}</button></p>`, '</form>');
  return lines.join('\n');
}

/** A new form's place on the page: a section of its own, the width a form reads well at. */
export const formSection = (formMarkup) => `\n<section class="kiln-added kiln-form-section" style="padding:2.5rem 0"><div style="max-width:640px;margin:0 auto;padding:0 1.25rem">\n${formMarkup}\n</div></section>\n`;

/** Whether a page's file holds the Kiln form `id` (a <form data-kiln-form="id">). */
export function pageHasForm(text, id) {
  const safe = String(id || '').replace(/[^A-Za-z0-9_-]/g, '');
  return !!safe && safe === String(id) && new RegExp(`data-kiln-form\\s*=\\s*["']?${safe}(?![A-Za-z0-9_-])`).test(String(text || ''));
}

/**
 * The switched-off forms a publish brought back to a page: in the file now and not in the file before it (a version
 * restored from History does that). A form that was on the page already, paused on purpose, is not one of them.
 */
export function formsBroughtBack(before, after, list) {
  return offFormsOn(after, list).filter(id => !pageHasForm(before, id));
}

/**
 * Whether a page's copy of a form is behind the service's: it carries a mark (the hidden `_kiln_v`) and the mark is
 * not that of the service's field list. A copy with no mark is left alone: the service judges it by the list as it is.
 */
export function formIsBehind(pageMark, fields) {
  const m = String(pageMark ?? '').trim();
  return /^[0-9a-f]{8}$/.test(m) && m !== fieldsStamp(fields);
}

/** The forms in a page's file that the service has switched off: their ids, in the page's order. `list` is the service's own (GET /editor/forms). */
export function offFormsOn(text, list) {
  const off = new Set((list || []).filter(f => f && f.off).map(f => f.id));
  const out = [];
  for (const m of String(text || '').matchAll(/data-kiln-form\s*=\s*["']?([a-z0-9]{20})(?![a-z0-9])/g)) if (off.has(m[1]) && !out.includes(m[1])) out.push(m[1]);
  return out;
}

/**
 * The plain look of a Kiln form, exactly as the form script (src/features.js FORM_LOOK) gives it to visitors (a test
 * holds the two together): a box round each field, room to type, a size a phone does not zoom on, 44px to press.
 * The rules sit in a cascade layer of their own (kiln-form), and the sheet goes first in the page, so that layer is
 * the first one named: any rule of the site's own for its fields and buttons wins, whether it is in a layer of the
 * site's (as all of Tailwind 4's are) or in none. Every rule is also written with :where(), which counts for nothing.
 */
export const FORM_LOOK_CSS = "@layer kiln-form{\n:where(form.kiln-form) :where(input:not([type=checkbox]):not([type=radio]):not([type=hidden]),select,textarea){box-sizing:border-box;width:100%;max-width:100%;min-height:44px;margin:.3em 0 0;padding:.55em .7em;border:1px solid rgba(127,127,127,.65);border-radius:6px;font:inherit;font-size:max(16px,1em);line-height:1.4}\n:where(form.kiln-form) :where(textarea){min-height:7.5em;resize:vertical}\n:where(form.kiln-form) :where(input[type=checkbox],input[type=radio]){width:1.25em;height:1.25em;margin:0 .5em 0 0;vertical-align:middle}\n:where(form.kiln-form) :where(button){min-height:44px;padding:.55em 1.4em;border:1px solid rgba(127,127,127,.65);border-radius:6px;font:inherit;font-size:max(16px,1em);cursor:pointer}\n}";

/** The button text of a Kiln form already on the page. */
const buttonOn = (formEl) => formEl?.querySelector('button[type="submit"], button:not([type])') || null;
export const buttonTextOf = (formEl) => oneLine(buttonOn(formEl)?.textContent || '', 80) || 'Send';
/** And the look that was carried over to it from an old form's, so that a change of the form keeps it. */
export const buttonLookOf = (formEl) => buttonOn(formEl)?.getAttribute('style') || '';
