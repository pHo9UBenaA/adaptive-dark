import { it, expect, afterEach, vi } from 'vitest';
import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';
const page = createPage(document);
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

it('batches interaction feedback per frame and releases listeners and queued work', async () => {
  const button = document.createElement('button');
  document.body.append(button);
  page.apply(defaults);
  const schedule = vi.spyOn(window, 'requestAnimationFrame');
  for (const type of [
    'focusin',
    'focusout',
    'pointerover',
    'pointerout',
    'pointerdown',
    'pointerup',
    'change',
  ]) {
    schedule.mockClear();
    button.dispatchEvent(new Event(type));
    button.dispatchEvent(new Event(type));
    expect(schedule, type).toHaveBeenCalledOnce();
    await nextFrame();
  }
  button.dispatchEvent(new Event('pointerdown'));
  page.restore();
  schedule.mockClear();
  button.dispatchEvent(new Event('change'));
  button.disabled = true;
  await Promise.resolve();
  expect(schedule).not.toHaveBeenCalled();
  await nextFrame();
  expect(button.getAttributeNames()).toEqual(['disabled']);
});
it('resamples selected and pressed buttons even without a focus change', async () => {
  const button = document.createElement('button');
  const style = document.createElement('style');
  style.textContent =
    'button{background:white} button[aria-selected]{background:blue} button[aria-pressed]{background:red}';
  document.body.append(style, button);
  page.apply(defaults);
  for (const key of ['aria-selected', 'aria-pressed']) {
    const before = getComputedStyle(button).backgroundColor;
    button.setAttribute(key, 'true');
    await vi.waitFor(() => expect(getComputedStyle(button).backgroundColor).not.toBe(before));
  }
});
it('stops pending theme checks when access is removed', async () => {
  const refresh = vi.fn();
  const root = document.documentElement;
  const style = document.createElement('style');
  style.textContent = 'body {color:green}';
  document.head.append(style);
  try {
    page.watchTheme(refresh);
    for (const attribute of ['class', 'data-theme', 'data-color-mode']) {
      refresh.mockClear();
      root.setAttribute(attribute, 'active');
      await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    }
    refresh.mockClear();
    style.firstChild?.replaceWith('body {color:red}');
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    refresh.mockClear();
    const text = style.firstChild;
    if (text) text.nodeValue = 'body {color:blue}';
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    refresh.mockClear();
    root.className = 'pending';
    await Promise.resolve();
    page.restore();
    root.className = 'inactive';
    await nextFrame();
    await nextFrame();
    expect(refresh).not.toHaveBeenCalled();
  } finally {
    style.remove();
    for (const key of ['class', 'data-theme', 'data-color-mode']) root.removeAttribute(key);
  }
});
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
