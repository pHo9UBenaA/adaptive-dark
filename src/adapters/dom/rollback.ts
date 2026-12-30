// Deferred callbacks run outside the activation transaction.
export function rollbackOnError(restore: () => void) {
	return function guard<Args extends unknown[]>(run: (...args: Args) => void) {
		return (...args: Args) => {
			try {
				run(...args);
			} catch (error) {
				restore();
				throw error;
			}
		};
	};
}

export type Guard = ReturnType<typeof rollbackOnError>;
