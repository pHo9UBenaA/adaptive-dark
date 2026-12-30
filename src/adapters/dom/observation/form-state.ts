import type { Guard } from '../rollback';

// Setting checked or selected in script need not emit a mutation or change event.
export function formState(doc: Document, guard: Guard) {
	const checks = new Set<() => void>();
	const poll = guard(() => {
		for (const check of checks) check();
	});
	let timer = 0;
	function visibility() {
		clearInterval(timer);
		if (!doc.hidden) timer = window.setInterval(poll, 400);
	}
	return (scope: Document | ShadowRoot, schedule: () => void) => {
		let checked = scope.querySelectorAll(':checked');
		function check() {
			const next = scope.querySelectorAll(':checked');
			if (
				next.length !== checked.length ||
				Array.from(next).some((node, i) => node !== checked[i])
			)
				schedule();
			checked = next;
		}
		if (!checks.size) {
			doc.addEventListener('visibilitychange', visibility);
			visibility();
		}
		checks.add(check);
		return () => {
			checks.delete(check);
			if (checks.size) return;
			clearInterval(timer);
			doc.removeEventListener('visibilitychange', visibility);
		};
	};
}
