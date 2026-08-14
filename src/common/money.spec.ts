import { formatDelta, formatMoney } from './money.util';

describe('formatMoney', () => {
	it('groups thousands and keeps two decimals', () => {
		expect(formatMoney(8500, 'USD')).toBe('USD 8,500.00');
	});

	it('keeps the minus in front of the figure, not the currency', () => {
		expect(formatMoney(-8500, 'USD')).toBe('USD -8,500.00');
	});
});

describe('formatDelta', () => {
	it('marks an increase in spend with an explicit plus', () => {
		expect(formatDelta(500, 'USD')).toBe('+USD 500.00');
	});

	it('leaves a decrease to the minus formatMoney already emits', () => {
		expect(formatDelta(-500, 'USD')).toBe('USD -500.00');
	});

	it('leaves a zero delta unsigned', () => {
		expect(formatDelta(0, 'USD')).toBe('USD 0.00');
	});
});
