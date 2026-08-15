export function round2(value: number): number {
	return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Format an amount for display, e.g. formatMoney(8500, 'USD') -> 'USD 8,500.00'. */
export function formatMoney(amount: number, currency: string): string {
	const fixed = round2(amount).toFixed(2);
	const [whole, frac] = fixed.split('.');
	const withSep = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
	return `${currency} ${withSep}.${frac}`;
}

/**
 * A change in committed spend, with its direction made explicit: formatDelta(500, 'USD') -> '+USD 500.00'.
 *
 * An approver is deciding on the direction of spend, not just its size, so a bare 'USD 500.00' is
 * ambiguous. `formatMoney` already emits a leading '-' for a decrease, so only an increase needs a sign
 * adding; zero stays unsigned.
 */
export function formatDelta(amount: number, currency: string): string {
	const formatted = formatMoney(amount, currency);
	return amount > 0 ? `+${formatted}` : formatted;
}
