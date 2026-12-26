import { luminance, recolor, type RGB, type Tuning } from '../../domain/palette';
import type { Page } from '../../ports/page';
import { blend } from '../../domain/theme';
import { colorReader, inferAccent, type ColorReader } from './colors';

const white: RGB = [255, 255, 255];
const black: RGB = [0, 0, 0];
const media = 'img,video,canvas,svg,iframe,object,embed,picture,script,style,link,meta,head';

function describe(
  element: Element,
  style: CSSStyleDeclaration,
  inherited: RGB,
  tuning: Tuning,
  read: ColorReader,
  accent: RGB | undefined
) {
  const root = element === element.ownerDocument.documentElement;
  const page = root || element === element.ownerDocument.body;
  const source = read(style.backgroundColor) ?? (root ? { color: white, alpha: 1 } : undefined);
  const declarations: string[] = [];
  const set = (property: string, color: RGB, alpha = 1) =>
    declarations.push(`${property}:rgb(${color.join(' ')} / ${alpha})!important`);
  let background = inherited;
  if (source) {
    const { color, alpha } = source;
    let surface = recolor(color, page ? 'page' : 'surface', inherited, tuning);
    if (element.matches('dialog,[role=dialog],[popover]')) surface = blend(white, surface, 0.06);
    if (accent && !(page && tuning.oled) && Math.max(...color) - Math.min(...color) < 12)
      surface = blend(accent, surface, (0.03 * tuning.saturation) / 100);
    set('background-color', surface, alpha);
    background = blend(surface, inherited, alpha);
  }
  const foreground = read(style.color);
  if (foreground)
    set('color', recolor(foreground.color, 'text', background, tuning), foreground.alpha);
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const border = `border-${side}`;
    if (style.getPropertyValue(`${border}-style`) === 'none') continue;
    const paint = read(style.getPropertyValue(`${border}-color`));
    if (paint)
      set(`${border}-color`, recolor(paint.color, 'border', background, tuning), paint.alpha);
  }
  if (root) declarations.push('color-scheme:dark');
  return { background, rule: declarations.join(';') };
}

export function createPage(doc: Document): Page {
  const attribute = `data-ad-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`;
  const sheet = new CSSStyleSheet({ media: 'screen' });
  const painted = new Map<Element, RGB>();
  const tokens = new Map<string, string>();
  let frame = 0;
  let observer: MutationObserver | undefined;
  function restore() {
    observer?.disconnect();
    cancelAnimationFrame(frame);
    frame = 0;
    doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((item) => item !== sheet);
    for (const node of painted.keys()) node.removeAttribute(attribute);
    painted.clear();
    tokens.clear();
    sheet.replaceSync('');
  }
  function apply(tuning: Tuning) {
    restore();
    const pending = new Set<Element>();
    let accent: RGB | undefined;
    function paint(root: Element) {
      const read = colorReader();
      if (root === doc.documentElement) accent = inferAccent(doc, read);
      const elements = [root, ...root.querySelectorAll('*')];
      const changes = [];
      for (const element of elements) {
        if (element.closest(media)) continue;
        const parent = element.parentElement;
        if (parent && !painted.has(parent)) continue;
        const style = getComputedStyle(element);
        if (style.backgroundImage !== 'none') continue;
        const inherited = parent ? (painted.get(parent) ?? black) : black;
        const { background, rule } = describe(element, style, inherited, tuning, read, accent);
        painted.set(element, background);
        changes.push({ element, rule });
      }
      for (const { element, rule } of changes) {
        let token = tokens.get(rule);
        if (!token) {
          token = String(tokens.size + 1);
          sheet.insertRule(`[${attribute}="${token}"]{${rule}}`, sheet.cssRules.length);
          tokens.set(rule, token);
        }
        element.setAttribute(attribute, token);
      }
    }
    function clear(root: Element) {
      for (const node of [root, ...root.querySelectorAll(`[${attribute}]`)]) {
        node.removeAttribute(attribute);
        painted.delete(node);
      }
    }
    function flush() {
      frame = 0;
      // Never sample our transformed colors as the next input palette.
      sheet.disabled = true;
      try {
        for (const root of pending) {
          clear(root);
          if (root.isConnected) paint(root);
        }
        pending.clear();
        sheet.disabled = false;
      } catch (error) {
        restore();
        throw error;
      }
    }
    observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.target instanceof HTMLStyleElement) pending.add(doc.documentElement);
        else if (record.type === 'attributes' && record.target instanceof Element)
          pending.add(record.target);
        for (const node of [...record.addedNodes, ...record.removedNodes]) {
          if (node instanceof Element)
            pending.add(node.matches('style,link') ? doc.documentElement : node);
        }
      }
      if (!frame && pending.size) frame = requestAnimationFrame(flush);
    });
    pending.add(doc.documentElement);
    flush();
    doc.adoptedStyleSheets.push(sheet);
    observer.observe(doc, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme', 'hidden'],
    });
  }
  return {
    restore,
    apply,
    dark() {
      const read = colorReader();
      const root = getComputedStyle(doc.documentElement);
      const canvas = root.colorScheme === 'dark' ? black : white;
      const base = read(root.backgroundColor);
      const backdrop = base ? blend(base.color, canvas, base.alpha) : canvas;
      const body = read(getComputedStyle(doc.body).backgroundColor);
      return luminance(body ? blend(body.color, backdrop, body.alpha) : backdrop) < 0.18;
    },
  };
}
