import type { RGB } from '../../../domain/palette';

export type Backdrop = RGB | 'unknown' | 'isolated';
export const elevatedSelector = 'dialog,[role=dialog],[popover]';

export function isolated(style: CSSStyleDeclaration, inherited: Backdrop) {
	return (
		inherited === 'isolated' ||
		style.opacity !== '1' ||
		style.mixBlendMode !== 'normal' ||
		style.maskImage !== 'none'
	);
}

// A literal can be read from the author declaration while our marker is still active.
export function plainInline(node: HTMLElement) {
	const style = node.style;
	return (
		!node.matches(elevatedSelector) &&
		(!style.backgroundImage || style.backgroundImage === 'none') &&
		(!style.opacity || style.opacity === '1') &&
		!style.maskImage &&
		!style.mixBlendMode &&
		!style.getPropertyPriority('color') &&
		!style.getPropertyPriority('background-color') &&
		!/var\(|currentcolor|light-dark\(/i.test(style.cssText)
	);
}
