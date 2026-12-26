import { afterEach, expect, it, vi } from 'vitest';
import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);

it('isolates screen rules, deduplicates siblings and preserves foreign sheets', async () => {
  const other = new CSSStyleSheet();
  document.adoptedStyleSheets.push(other);
  try {
    const card = document.createElement('div');
    card.style.cssText = 'background:white;border:1px solid silver';
    const twin = card.cloneNode();
    const span = document.createElement('span');
    const video = document.createElement('video');
    document.body.style.backgroundColor = 'white';
    document.body.append(card, twin, span, video);
    page.apply(defaults);
    const first = document.adoptedStyleSheets.at(-1);
    expect(first?.media.mediaText).toBe('screen');
    expect(getComputedStyle(document.documentElement).colorScheme).toBe('dark');
    expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(15, 15, 15)');
    expect(getComputedStyle(card).backgroundColor).toBe('rgb(29, 29, 29)');
    expect(getComputedStyle(span).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(video.getAttributeNames()).toEqual([]);
    expect(card.isEqualNode(twin)).toBe(true);
    for (const side of ['top', 'left', 'right', 'bottom'])
      expect(getComputedStyle(card).getPropertyValue(`border-${side}-color`)).not.toBe(
        'rgb(192, 192, 192)'
      );
    const ruleCount = first?.cssRules.length;
    page.apply(defaults);
    expect(first?.cssRules.length).toBe(ruleCount);
    expect(document.adoptedStyleSheets.filter((sheet) => sheet === first)).toHaveLength(1);
    page.restore();
    expect(document.adoptedStyleSheets).toContain(other);
    expect(document.adoptedStyleSheets).not.toContain(first);
    expect(first?.cssRules.length).toBe(0);
    card.className = 'changed';
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(card.getAttributeNames().sort()).toEqual(['class', 'style']);
  } finally {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== other);
  }
});

it('resamples theme selectors, CSS text and newly added styles', async () => {
  const box = document.createElement('div');
  document.body.append(box);
  page.apply(defaults);
  const style = document.createElement('style');
  style.textContent = 'body>div{background:white}';
  document.body.append(style);
  const color = () => getComputedStyle(box).backgroundColor;
  await vi.waitFor(() => expect(color()).toBe('rgb(29, 29, 29)'));
  style.textContent =
    'body>div{background:blue} body>div.hot{background:red} body>div[data-theme]{background:green} body>div[hidden]{background:white}';
  await vi.waitFor(() => expect(color()).not.toBe('rgb(29, 29, 29)'));
  for (const [key, value] of [
    ['class', 'hot'],
    ['data-theme', 'mint'],
    ['hidden', ''],
  ] as const) {
    const previous = color();
    box.setAttribute(key, value);
    await vi.waitFor(() => expect(color()).not.toBe(previous));
  }
  expect(color()).toBe('rgb(29, 29, 29)');
});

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
