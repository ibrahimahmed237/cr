import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrDetailComponent } from './cr-detail.component';
import { SessionService } from '../../session/session.service';
import { CrApiService } from '../../api/cr-api.service';
import { users } from '../../api/fixtures';
import { ReqUser } from '../../models/cr.models';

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

const kindBySku = (fixture: ComponentFixture<CrDetailComponent>): Record<string, string | null> => {
	const rows: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.cr-diff__row'));
	return Object.fromEntries(rows.map((row) => [row.querySelector('td')!.textContent!.trim(), row.getAttribute('data-kind')]));
};

describe('CrDetailComponent', () => {
	it('loads and renders the change request title', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(fixture.nativeElement.querySelector('.cr-detail__header h2').textContent).toContain('Add 1 unit of SKU-A');
	});

	it('disables Approve for a read-only viewer on a pending CR', async () => {
		const fixture = await render(users.viewer, 'CR-1'); // viewer: cr_r_o only; CR-1 is PENDING_APPROVAL
		const approveBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.cr-actions__approve');
		expect(approveBtn.disabled).toBe(true);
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
		const actions = Array.from(fixture.nativeElement.querySelectorAll('.cr-timeline__action')).map((el) =>
			(el as HTMLElement).textContent!.trim(),
		);
		expect(actions).toEqual(['CREATE', 'SUBMIT', 'SEND_FOR_APPROVAL']);
	});

	it('does not reorder the audit array it was given', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const component = fixture.componentInstance;
		expect(component.timeline.map((e) => e.action)).toEqual(['CREATE', 'SUBMIT', 'SEND_FOR_APPROVAL']);
		// The API hands back a shallow copy, so `audit` is the service's own array: it must be untouched.
		expect(component.detail!.audit.map((e) => e.action)).toEqual(['SEND_FOR_APPROVAL', 'SUBMIT', 'CREATE']);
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
		const approveBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.cr-actions__approve');
		expect(approveBtn.disabled).toBe(true);
		expect(fixture.nativeElement.querySelector('.cr-actions__reject')).toBeNull();
	});
});
