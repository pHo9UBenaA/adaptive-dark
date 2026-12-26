import { afterEach, expect, it, vi } from 'vitest';
import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);

it('leaves native transparent colors and image descendants alone and releases detached trees', async () => {
  expect(page.dark()).toBe(false);
  const container = document.createElement('section');
  container.style.cssText = 'color:transparent;border:1px solid transparent';
  const photo = document.createElement('div');
  photo.style.backgroundImage = 'linear-gradient(white,red)';
  photo.append(document.createElement('span'));
  container.append(photo);
  document.body.append(container);
  page.apply(defaults);
  expect(getComputedStyle(container).color).toBe('rgba(0, 0, 0, 0)');
  expect(photo.firstElementChild?.getAttributeNames()).toEqual([]);
  const style = document.createElement('style');
  document.body.append(style);
  style.textContent = 'section{padding:1em}';
  container.remove();
  await vi.waitFor(() => expect(container.getAttributeNames()).toEqual(['style']));
});

it('rolls back failed stylesheet updates', () => {
  vi.spyOn(CSSStyleSheet.prototype, 'insertRule').mockImplementationOnce(() => {
    throw new Error('blocked');
  });
  expect(() => page.apply(defaults)).toThrow('blocked');
});
afterEach(() => {
  page.restore();
  document.body.replaceChildren();
  document.body.removeAttribute('style');
});
it('uses a removable sheet and respects edits made while active', async () => {
  document.body.style.background = 'white';
  const card = document.createElement('article');
  card.style.cssText = 'background:white;color:#112233;border:1px solid silver';
  const img = document.createElement('img');
  card.append(img);
  document.body.append(card);
  expect(page.dark()).toBe(false);
  page.apply(defaults);
  const initial = getComputedStyle(card).backgroundColor;
  expect(initial).not.toBe('rgb(255, 255, 255)');
  expect(getComputedStyle(img).filter).toBe('none');
  expect(getComputedStyle(card).borderTopColor).not.toBe('rgb(192, 192, 192)');
  const added = document.createElement('p');
  added.style.color = 'black';
  card.append(added);
  await vi.waitFor(() => expect(getComputedStyle(added).color).not.toBe('rgb(0, 0, 0)'));
  card.style.backgroundColor = 'orange';
  await vi.waitFor(() => expect(getComputedStyle(card).backgroundColor).not.toBe(initial));
  page.restore();
  expect(getComputedStyle(card).backgroundColor).toBe('rgb(255, 165, 0)');
  expect(getComputedStyle(added).color).toBe('rgb(0, 0, 0)');
  expect(card.getAttributeNames()).toEqual(['style']);
});
it('detects native dark surfaces and preserves background photos', () => {
  document.body.style.backgroundColor = 'black';
  expect(page.dark()).toBe(true);
  const photo = document.createElement('div');
  photo.style.backgroundImage = 'url("data:,")';
  document.body.append(photo);
  page.apply({ ...defaults, oled: true });
  expect(getComputedStyle(photo).backgroundImage).toContain('data:');
  expect(getComputedStyle(document.documentElement).backgroundColor).toBe('rgb(0, 0, 0)');
});
