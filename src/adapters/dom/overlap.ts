function simpleLayer(style: CSSStyleDeclaration) {
	return (
		style.zIndex === 'auto' &&
		style.opacity === '1' &&
		style.transform === 'none' &&
		style.translate === 'none' &&
		style.rotate === 'none' &&
		style.scale === 'none' &&
		style.clipPath === 'none' &&
		style.maskImage === 'none' &&
		style.filter === 'none' &&
		style.mixBlendMode === 'normal' &&
		style.backgroundImage === 'none'
	);
}

// Pointer-transparent decorations still paint. Hit testing would miss them.
export function layers(group: Element, measure = false) {
	if (group.childElementCount !== 2) return;
	const backing = group.firstElementChild;
	const label = group.lastElementChild;
	if (
		!backing ||
		!label ||
		backing.firstChild ||
		!backing.matches('div,span,i') ||
		!label.textContent
	)
		return;
	const parent = getComputedStyle(group);
	if (parent.isolation !== 'isolate' || parent.position !== 'relative') return;
	const surface = getComputedStyle(backing);
	const text = getComputedStyle(label);
	if (
		surface.position !== 'absolute' ||
		text.position !== 'absolute' ||
		text.backgroundColor !== 'rgba(0, 0, 0, 0)'
	)
		return;
	const covers = () => {
		if (
			!simpleLayer(surface) ||
			!simpleLayer(text) ||
			!surface.backgroundColor.startsWith('rgb(') ||
			surface.borderRadius !== '0px' ||
			surface.borderStyle !== 'none' ||
			surface.visibility !== 'visible'
		)
			return false;
		const box = backing.getBoundingClientRect();
		const target = label.getBoundingClientRect();
		return (
			target.width > 0 &&
			target.height > 0 &&
			box.left <= target.left &&
			box.top <= target.top &&
			box.right >= target.right &&
			box.bottom >= target.bottom
		);
	};
	return { backing, label, covered: measure && covers() };
}
