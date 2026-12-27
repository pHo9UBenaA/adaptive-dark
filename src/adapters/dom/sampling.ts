function signature(node: Element) {
	const style = getComputedStyle(node);
	return `${style.color};${style.backgroundColor};${style.backgroundImage};${style.borderColor}`;
}

// A style read with output enabled sees our own colors, even when the author
// changed an inherited value. Suspend only the sampled paths, never the sheet.
export function createSampler(attribute: string, parentOf: (node: Element) => Element | null) {
	const sources = new Map<Element, string>();
	let cursor = sources.keys();

	function changed() {
		const batch: Element[] = [];
		for (let i = 0; i < 12; i++) {
			const next = cursor.next();
			if (next.done) {
				cursor = sources.keys();
				break;
			}
			const node = next.value;
			const box = node.getBoundingClientRect();
			if (box.bottom > 0 && box.top < innerHeight && box.width > 0) batch.push(node);
		}
		const suspended = new Map<Element, string>();
		try {
			for (const node of batch) {
				let current: Element | null = node;
				while (current && !suspended.has(current)) {
					const token = current.getAttribute(attribute);
					if (token) {
						suspended.set(current, token);
						current.removeAttribute(attribute);
					}
					current = parentOf(current);
				}
			}
			return batch.some((node) => signature(node) !== sources.get(node));
		} finally {
			for (const [node, token] of suspended) node.setAttribute(attribute, token);
		}
	}

	return {
		changed,
		record(node: Element) {
			sources.set(node, signature(node));
		},
		forget(node: Element) {
			sources.delete(node);
		},
	};
}
