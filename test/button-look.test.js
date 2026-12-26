/** The look of an old form's button, carried over to the form that takes its place (src/editor/button-look.js). The measuring itself is tried in a browser (scripts/ui-check.mjs "old form"). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { hasLook, isClear, lookStyle } from '../src/editor/button-look.js';
import { formHtml, buttonLookOf } from '../src/editor/forms-panel.js';

const look = (more = {}) => ({ 'background-color': 'rgba(0, 0, 0, 0)', 'background-image': 'none', 'box-shadow': 'none', 'border-radius': '6px', color: 'rgb(34, 51, 68)', 'font-family': 'system-ui', 'font-size': '18px', 'font-weight': '400', 'font-style': 'normal', 'letter-spacing': 'normal', 'text-transform': 'none',
  'border-top': '1px solid rgb(34, 51, 68)', 'border-right': '1px solid rgb(34, 51, 68)', 'border-bottom': '1px solid rgb(34, 51, 68)', 'border-left': '1px solid rgb(34, 51, 68)', 'padding-top': '10px', 'padding-right': '25px', 'padding-bottom': '10px', 'padding-left': '25px', width: 'auto', ...more });
const edge = (what) => Object.fromEntries(['top', 'right', 'bottom', 'left'].map(s => [`border-${s}`, what]));

test('a coloured button keeps its colour, its words\' colour, its corners and its room, and nothing that is the same is written', () => {
  const was = look({ 'background-color': 'rgb(168, 72, 31)', color: 'rgb(255, 255, 255)', 'border-radius': '4px', ...edge('0'), 'padding-top': '9.6px', 'padding-bottom': '9.6px', 'padding-left': '22.4px', 'padding-right': '22.4px' });
  assert.equal(lookStyle(was, look()), 'background-color:rgb(168, 72, 31);color:rgb(255, 255, 255);border-radius:4px;border:0;padding:9.6px 22.4px');
  assert.equal(lookStyle(was, was), '', 'the site\'s own rules reach the new button already');
});

test('one line under the words, four sides of room, a wash of colour, and a button as wide as its form', () => {
  const was = look({ 'background-image': 'linear-gradient(rgb(1, 2, 3), rgb(4, 5, 6))', ...edge('0'), 'border-bottom': '2px solid rgb(9, 9, 9)', 'padding-left': '40px', width: '100%' });
  const css = lookStyle(was, look());
  assert.match(css, /background-image:linear-gradient\(/);
  assert.match(css, /border-top:0;border-right:0;border-bottom:2px solid rgb\(9, 9, 9\);border-left:0/);
  assert.match(css, /padding:10px 25px 10px 40px/);
  assert.match(css, /;width:100%$/);
});

test('a button nobody has styled carries nothing: the plain look of a Kiln form stands', () => {
  const grey = look({ 'background-color': 'rgb(239, 239, 239)', color: 'rgb(0, 0, 0)', 'border-radius': '0px', ...edge('2px outset rgb(0, 0, 0)') });
  assert.equal(hasLook(grey), false);
  assert.equal(lookStyle(grey, look()), '');
  assert.equal(hasLook(look({ ...edge('0') })), false, 'words with nothing round them: the colour stands on something the button lies in');
  assert.equal(hasLook(look({ ...edge('1px solid rgba(0, 0, 0, 0)') })), false, 'an edge that cannot be seen');
  assert.equal(hasLook(look({ 'background-color': 'rgb(168, 72, 31)', ...edge('2px outset rgb(0, 0, 0)') })), true, 'coloured, with the browser\'s own edge');
  assert.equal(hasLook(null), false);
  assert.equal(lookStyle(look({ 'background-color': 'rgb(1, 2, 3)' }), null), '');
});

test('colours that show nothing', () => {
  for (const c of ['', 'transparent', 'rgba(0, 0, 0, 0)', 'rgba(255, 255, 255, 0.0)', 'oklch(0.7 0.1 20 / 0)', 'color(srgb 1 1 1 / 0%)']) assert.equal(isClear(c), true, c);
  for (const c of ['rgb(0, 0, 0)', 'rgb(255, 255, 0)', 'rgba(0, 0, 0, 0.5)', 'rgba(0, 0, 0, 0.05)', 'oklch(0.7 0.1 0)', 'oklch(0.7 0.1 20 / 0.5)']) assert.equal(isClear(c), false, c);
});

test('the look is written on the button and nowhere else, and cannot leave its attribute', () => {
  const form = { id: 'abcdefghij0123456789', fields: [{ name: 'email', label: 'Email', type: 'email', required: true }], button: 'Send it' };
  const plain = formHtml(form, '/f/x'), dressed = formHtml({ ...form, look: 'font-family:"Open Sans";color:red' }, '/f/x');
  assert.ok(plain.includes('<p><button type="submit">Send it</button></p>'));
  assert.equal(dressed.replace(' style="font-family:&quot;Open Sans&quot;;color:red"', ''), plain);
  assert.ok(!formHtml({ ...form, look: '"><script>x</script>' }, '/f/x').includes('<script'));
  const at = (style) => ({ querySelector: () => ({ getAttribute: () => style }) });
  assert.equal(buttonLookOf(at('color:red')), 'color:red');
  assert.equal(buttonLookOf(at(null)), '');
  assert.equal(buttonLookOf(null), '');
});
