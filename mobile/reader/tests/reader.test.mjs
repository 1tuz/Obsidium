import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { Window } from '../../../obsidium-app/node_modules/happy-dom/lib/index.js';

const window = new Window({ url: 'https://reader.local/' });
window.document.write(await readFile('web/index.html', 'utf8'));
const values = new Map();
window.Reader = { open() {}, load: (key) => values.get(key) || '', save: (key, value) => values.set(key, value) };
window.eval(await readFile(process.argv[2] + '/reader.js', 'utf8'));

const headings = () => window.document.querySelectorAll('#minimap button');
window.showDocument('empty.md', '');
assert.equal(headings().length, 0);
window.showDocument('test.md', '# First\n\n```md\n# Not a heading\n```\n\n## Second');
assert.equal(headings().length, 2);
assert.equal(headings()[1].getAttribute('aria-label'), 'Second');
const map = window.document.querySelector('#minimap');
map.setPointerCapture = () => {};
headings()[0].getBoundingClientRect = () => ({ top: 100, height: 12 });
let navigated = false;
window.document.querySelector('h2').scrollIntoView = () => { navigated = true; };
map.dispatchEvent(new window.PointerEvent('pointerdown', { clientY: 115, pointerId: 1 }));
assert.ok(headings()[1].classList.contains('selected'));
assert.equal(headings()[1].querySelector('.minimap-label').textContent, 'Second');
assert.equal(headings()[1].style.getPropertyValue('--scale'), '1.6');
map.dispatchEvent(new window.PointerEvent('pointerup', { clientY: 115, pointerId: 1 }));
assert.ok(navigated);
window.showDocument('example.py', '# this is code\nprint("ok")');
assert.equal(headings().length, 0);
assert.match(window.document.querySelector('.plain-file').textContent, /# this is code/);
const choices = [...window.document.querySelectorAll('#palette option')];
const paletteCss = await readFile('../../obsidium-app/src/styles/themes/palettes.css', 'utf8');
assert.ok(choices.length > 0);
const color = (id, mode, token) => {
  const match = paletteCss.match(new RegExp(`--q-palette-${id}-${mode}-${token}:\\s*(#[0-9a-f]{6});`, 'i'));
  assert.ok(match, `${id} ${mode} ${token}`);
  return match[1];
};
const luminance = (hex) => {
  const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
};
for (const choice of choices) for (const mode of ['light', 'dark']) {
  const background = luminance(color(choice.value, mode, 'background'));
  const text = luminance(color(choice.value, mode, 'text'));
  color(choice.value, mode, 'accent');
  const contrast = (Math.max(background, text) + .05) / (Math.min(background, text) + .05);
  assert.ok(contrast >= 4.5, `${choice.value} ${mode}: ${contrast}`);
}
const palette = window.document.querySelector('#palette');
palette.value = 'dracula';
palette.dispatchEvent(new window.Event('change'));
assert.equal(values.get('palette'), 'dracula');
assert.match(window.document.documentElement.style.getPropertyValue('--bg'), /dracula/);
window.showDocument('unsafe.md', '<script>alert(1)</script>');
assert.equal(window.document.querySelector('#document script'), null);
window.showError('Ошибка чтения');
assert.equal(window.document.querySelector('#document').textContent, 'Ошибка чтения');
assert.equal(window.document.querySelector('#scroll').disabled, true);
console.log('Reader checks passed');
window.happyDOM.abort();
