import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrDetailComponent } from './cr-detail.component';
import { SessionService } from '../../session/session.service';
import { CrApiService } from '../../api/cr-api.service';
import { users } from '../../api/fixtures';
import { CrDetail, ReqUser } from '../../models/cr.models';

const flush = () => new Promise((r) => setTimeout(r, 0));

/** Builds the component without triggering `ngOnInit`, so a test can arm the API first. */
async function setup(user: ReqUser, id: string): Promise<{ fixture: ComponentFixture<CrDetailComponent>; api: CrApiService }> {
	TestBed.configureTestingModule({
		imports: [CrDetailComponent],
		providers: [{ provide: SessionService, useValue: { user } }],
	});
	await TestBed.compileComponents();
	const fixture = TestBed.createComponent(CrDetailComponent);
	fixture.componentInstance.id = id;
	return { fixture, api: TestBed.inject(CrApiService) };
}

async function render(user: ReqUser, id: string): Promise<ComponentFixture<CrDetailComponent>> {
	const { fixture } = await setup(user, id);
	fixture.detectChanges(); // ngOnInit -> load()
	await flush(); // let the mock API resolve
	fixture.detectChanges(); // render the loaded state
	return fixture;
}

const textOf = (fixture: ComponentFixture<CrDetailComponent>, selector: string): string =>
	fixture.nativeElement.querySelector(selector).textContent.trim();

const textsOf = (fixture: ComponentFixture<CrDetailComponent>, selector: string): string[] =>
	Array.from(fixture.nativeElement.querySelectorAll(selector) as NodeListOf<HTMLElement>).map((el) => (el.textContent ?? '').trim());

/** The loaded CR held by the component. Throws rather than asserting non-null, so a failure reads clearly. */
function loadedCr(fixture: ComponentFixture<CrDetailComponent>): CrDetail {
	const detail = fixture.componentInstance.detail;
	if (!detail) throw new Error('expected the component to hold a loaded change request');
	return detail;
}

/** Maps each rendered diff row's SKU (its first cell) to the `data-kind` the template stamped on it. */
const kindBySku = (fixture: ComponentFixture<CrDetailComponent>): Record<string, string | null> => {
	const rows = Array.from(fixture.nativeElement.querySelectorAll('.cr-diff__row') as NodeListOf<HTMLElement>);
	return Object.fromEntries(rows.map((row) => [(row.querySelector('td')?.textContent ?? '').trim(), row.getAttribute('data-kind')]));
};

const approveBtn = (fixture: ComponentFixture<CrDetailComponent>): HTMLButtonElement =>
	fixture.nativeElement.querySelector('.cr-actions__approve');
const rejectBtn = (fixture: ComponentFixture<CrDetailComponent>): HTMLButtonElement =>
	fixture.nativeElement.querySelector('.cr-actions__reject-btn');

/** Type into the reason box the way a user would, so the reactive control picks the value up. */
function typeReason(fixture: ComponentFixture<CrDetailComponent>, value: string): void {
	const textarea: HTMLTextAreaElement = fixture.nativeElement.querySelector('.cr-actions__reason');
	textarea.value = value;
	textarea.dispatchEvent(new Event('input'));
	fixture.detectChanges();
}

describe('CrDetailComponent', () => {
	it('loads and renders the change request title', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(fixture.nativeElement.querySelector('.cr-detail__header h2').textContent).toContain('Add 1 unit of SKU-A');
	});

	it('disables Approve for a read-only viewer on a pending CR', async () => {
		const fixture = await render(users.viewer, 'CR-1'); // viewer: cr_r_o only; CR-1 is PENDING_APPROVAL
		expect(approveBtn(fixture).disabled).toBe(true);
	});

	it('does not offer the Reject block to a read-only viewer', async () => {
		const fixture = await render(users.viewer, 'CR-1');
		expect(fixture.nativeElement.querySelector('.cr-actions__reject')).toBeNull();
	});

	it('renders an error state for a CR in another org', async () => {
		const fixture = await render(users.otherOrg, 'CR-1'); // bob is org-beta; the API answers 'Not found'
		expect(fixture.nativeElement.querySelector('.cr-detail__error')).not.toBeNull();
		expect(fixture.nativeElement.querySelector('.cr-detail__header')).toBeNull();
	});

	it('marks each diff row with its kind', async () => {
		const fixture = await render(users.approver, 'CR-1'); // SKU-A: 10 -> 11 units; SKU-B untouched
		expect(kindBySku(fixture)).toEqual({ 'SKU-A': 'changed', 'SKU-B': 'unchanged' });
	});

	it('renders a description-only change as changed', async () => {
		const fixture = await render(users.approver, 'CR-2'); // supplier swap: same quantity and price
		expect(kindBySku(fixture)).toEqual({ 'SKU-B': 'changed' });
	});

	it('renders the timeline oldest-first', async () => {
		const fixture = await render(users.approver, 'CR-1'); // CR-1's fixture audit is stored newest-first
		expect(textsOf(fixture, '.cr-timeline__action')).toEqual(['CREATE', 'SUBMIT', 'SEND_FOR_APPROVAL']);
	});

	it('does not reorder the audit array it was given', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(fixture.componentInstance.timeline.map((e) => e.action)).toEqual(['CREATE', 'SUBMIT', 'SEND_FOR_APPROVAL']);
		// The API hands back a shallow copy, so `audit` is the service's own array: it must be untouched.
		expect(loadedCr(fixture).audit.map((e) => e.action)).toEqual(['SEND_FOR_APPROVAL', 'SUBMIT', 'CREATE']);
	});

	it('renders the totals and a signed delta', async () => {
		const fixture = await render(users.approver, 'CR-1'); // 8000 -> 8500, delta +500
		const totals = textOf(fixture, '.cr-detail__totals');
		expect(totals).toContain('USD 8,000.00');
		expect(totals).toContain('USD 8,500.00');
		expect(textOf(fixture, '.cr-detail__delta')).toBe('(Δ +USD 500.00)');
	});

	it('leaves a zero delta unsigned', async () => {
		const fixture = await render(users.approver, 'CR-2');
		expect(textOf(fixture, '.cr-detail__delta')).toBe('(Δ USD 0.00)');
	});

	it('offers no usable action on a CR that is not pending approval', async () => {
		const fixture = await render(users.approver, 'CR-2'); // APPLIED — approval authority is irrelevant
		expect(approveBtn(fixture).disabled).toBe(true);
		expect(fixture.nativeElement.querySelector('.cr-actions__reject')).toBeNull();
	});

	describe('approve', () => {
		it('renders the status the server returned and stops offering the actions', async () => {
			const fixture = await render(users.approver, 'CR-1');
			approveBtn(fixture).click();
			await flush();
			fixture.detectChanges();
			expect(textOf(fixture, '.cr-status')).toBe('APPROVED');
			expect(approveBtn(fixture).disabled).toBe(true);
			expect(fixture.nativeElement.querySelector('.cr-actions__reject')).toBeNull();
		});

		it('leaves the change request untouched and re-enables the action when the call fails', async () => {
			const fixture = await render(users.approver, 'CR-1');
			TestBed.inject(CrApiService).failNext = true;
			approveBtn(fixture).click();
			await flush();
			fixture.detectChanges();
			expect(textOf(fixture, '.cr-actions__error')).toContain('Network error');
			expect(textOf(fixture, '.cr-status')).toBe('PENDING_APPROVAL'); // no optimistic status change
			expect(approveBtn(fixture).disabled).toBe(false); // the user can retry
		});

		it('disables both actions while the call is in flight', async () => {
			const fixture = await render(users.approver, 'CR-1');
			TestBed.inject(CrApiService).latencyMs = 50;
			typeReason(fixture, 'so Reject would otherwise be enabled');

			const pending = fixture.componentInstance.approve(); // deliberately not awaited
			fixture.detectChanges();
			expect(approveBtn(fixture).disabled).toBe(true);
			expect(rejectBtn(fixture).disabled).toBe(true);

			await pending;
			fixture.detectChanges();
			expect(textOf(fixture, '.cr-status')).toBe('APPROVED');
		});

		it('sends a single API call when Approve is triggered twice on a slow network', async () => {
			const fixture = await render(users.approver, 'CR-1');
			const api = TestBed.inject(CrApiService);
			api.latencyMs = 50;
			const spy = jest.spyOn(api, 'approve');

			// The double-click: the second call lands while the first is still in flight.
			await Promise.all([fixture.componentInstance.approve(), fixture.componentInstance.approve()]);

			expect(spy).toHaveBeenCalledTimes(1);
			fixture.detectChanges();
			expect(loadedCr(fixture).audit.filter((e) => e.action === 'APPROVE').length).toBe(1);
		});

		it('does not call the API for a user without approval authority', async () => {
			const fixture = await render(users.viewer, 'CR-1');
			const spy = jest.spyOn(TestBed.inject(CrApiService), 'approve');
			await fixture.componentInstance.approve(); // as if the disabled button were bypassed
			expect(spy).not.toHaveBeenCalled();
		});
	});

	describe('reject', () => {
		it('stays blocked until a reason is entered', async () => {
			const fixture = await render(users.approver, 'CR-1');
			expect(rejectBtn(fixture).disabled).toBe(true);
			typeReason(fixture, 'Increase not covered by the approved Q2 budget');
			expect(rejectBtn(fixture).disabled).toBe(false);
		});

		it('stays blocked for a whitespace-only reason', async () => {
			const fixture = await render(users.approver, 'CR-1');
			typeReason(fixture, '   ');
			expect(rejectBtn(fixture).disabled).toBe(true);
			expect(fixture.componentInstance.rejectControl.hasError('notBlank')).toBe(true);
		});

		it('does not call the API when reject is invoked without a reason', async () => {
			const fixture = await render(users.approver, 'CR-1');
			const spy = jest.spyOn(TestBed.inject(CrApiService), 'reject');
			await fixture.componentInstance.reject(); // as if the disabled button were bypassed
			fixture.detectChanges();
			expect(spy).not.toHaveBeenCalled();
			expect(fixture.nativeElement.querySelector('.cr-actions__reason-error')).not.toBeNull();
		});

		it('sends the trimmed reason and shows it on the timeline', async () => {
			const fixture = await render(users.approver, 'CR-1');
			const spy = jest.spyOn(TestBed.inject(CrApiService), 'reject');
			typeReason(fixture, '  Increase not covered by the approved Q2 budget  ');
			rejectBtn(fixture).click();
			await flush();
			fixture.detectChanges();

			expect(spy).toHaveBeenCalledWith(users.approver, 'CR-1', expect.any(String), 'Increase not covered by the approved Q2 budget');
			expect(textOf(fixture, '.cr-status')).toBe('REJECTED');
			expect(textOf(fixture, '.cr-timeline__note')).toBe('Increase not covered by the approved Q2 budget');
		});

		it('keeps the typed reason when the call fails, so it does not have to be retyped', async () => {
			const fixture = await render(users.approver, 'CR-1');
			TestBed.inject(CrApiService).failNext = true;
			typeReason(fixture, 'Increase not covered by the approved Q2 budget');
			rejectBtn(fixture).click();
			await flush();
			fixture.detectChanges();

			expect(textOf(fixture, '.cr-actions__error')).toContain('Network error');
			expect(textOf(fixture, '.cr-status')).toBe('PENDING_APPROVAL');
			expect(fixture.componentInstance.rejectControl.value).toBe('Increase not covered by the approved Q2 budget');
		});
	});
});
