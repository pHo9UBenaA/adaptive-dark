import { it, expect, afterEach, vi } from 'vitest';
import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';
const page = createPage(document);
afterEach(() => {
  page.restore();
  document.body.replaceChildren();
});
it('follows open shadow trees and removes only its own sheet on detach', async () => {
  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'open' });
  const other = new CSSStyleSheet();
  shadow.adoptedStyleSheets.push(other);
  const button = document.createElement('button');
  button.style.backgroundColor = 'white';
  shadow.append(button);
  document.body.append(host);
  page.apply(defaults);
  expect(getComputedStyle(button).backgroundColor).toBe('rgb(29, 29, 29)');
  const nested = document.createElement('div');
  nested.style.backgroundColor = 'white';
  shadow.append(nested);
  await vi.waitFor(() => expect(getComputedStyle(nested).backgroundColor).toBe('rgb(29, 29, 29)'));
  host.remove();
  await vi.waitFor(() => expect(shadow.adoptedStyleSheets).toHaveLength(1));
  expect(shadow.adoptedStyleSheets[0]).toBe(other);
  expect(button.getAttributeNames()).toEqual(['style']);
  document.body.append(host);
  await vi.waitFor(() => expect(getComputedStyle(button).backgroundColor).toBe('rgb(29, 29, 29)'));
  page.restore();
  expect(getComputedStyle(button).backgroundColor).toBe('rgb(255, 255, 255)');
});
it('tracks keyboard focus and disabled control colors', async () => {
  const style = document.createElement('style');
  style.textContent =
    'button{background:white} button:focus{background:blue} button:disabled{background:red}';
  const button = document.createElement('button');
  document.body.append(style, button);
  page.apply(defaults);
  const color = () => getComputedStyle(button).backgroundColor;
  const initial = color();
  button.focus();
  await vi.waitFor(() => expect(color()).not.toBe(initial));
  const focused = color();
  button.disabled = true;
  await vi.waitFor(() => expect(color()).not.toBe(focused));
  page.restore();
  expect(color()).toBe('rgb(255, 0, 0)');
});
