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
  lines.push(`  <p><button type="submit">${esc(oneLine(form.button, 80) || 'Send')}</button></p>`, '</form>');
  return lines.join('\n');
}

/** A new form's place on the page: a section of its own, the width a form reads well at. */
export const formSection = (formMarkup) => `\n<section class="kiln-added kiln-form-section" style="padding:2.5rem 0"><div style="max-width:640px;margin:0 auto;padding:0 1.25rem">\n${formMarkup}\n</div></section>\n`;

/** The button text of a Kiln form already on the page. */
export const buttonTextOf = (formEl) => oneLine(formEl?.querySelector('button[type="submit"], button:not([type])')?.textContent || '', 80) || 'Send';
