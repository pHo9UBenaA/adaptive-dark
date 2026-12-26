import { luminance, recolor, type RGB, type Tuning } from '../../domain/palette';
import type { Page } from '../../ports/page';

const white: RGB = [255, 255, 255];
const black: RGB = [0, 0, 0];
const media = 'img,video,canvas,svg,iframe,object,embed,picture,script,style,link,meta,head';

function opaque(value: string): RGB | undefined {
  const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value);
  if (!match) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function surface(element: Element) {
  return opaque(getComputedStyle(element).backgroundColor);
}

function describe(element: Element, inherited: RGB, tuning: Tuning) {
  const style = getComputedStyle(element);
  const root = element === element.ownerDocument.documentElement;
  const page = root || element === element.ownerDocument.body;
  const source = opaque(style.backgroundColor) ?? (root ? white : undefined);
  const background = source
    ? recolor(source, page ? 'page' : 'surface', inherited, tuning)
    : inherited;
  const declarations: string[] = [];
  const set = (property: string, color: RGB) =>
    declarations.push(`${property}:rgb(${color.join(' ')})!important`);
  if (source) set('background-color', background);
  const foreground = opaque(style.color);
  if (foreground) set('color', recolor(foreground, 'text', background, tuning));
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const border = `border-${side}`;
    if (style.getPropertyValue(`${border}-style`) === 'none') continue;
    const color = opaque(style.getPropertyValue(`${border}-color`));
    if (color) set(`${border}-color`, recolor(color, 'border', background, tuning));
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
    function paint(root: Element) {
      const elements = [root, ...root.querySelectorAll('*')];
      const changes = [];
      for (const element of elements) {
        if (element.closest(media)) continue;
        const parent = element.parentElement;
        if (parent && !painted.has(parent)) continue;
        if (getComputedStyle(element).backgroundImage !== 'none') continue;
        const inherited = parent ? (painted.get(parent) ?? black) : black;
        const { background, rule } = describe(element, inherited, tuning);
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
      const color = surface(doc.body) ?? surface(doc.documentElement);
      return color
        ? luminance(color) < 0.18
        : getComputedStyle(doc.documentElement).colorScheme === 'dark';
    },
  };
}
