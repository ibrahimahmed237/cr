import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrListComponent } from './cr-list.component';
import { SessionService } from '../../session/session.service';
import { CrApiService } from '../../api/cr-api.service';
import { users } from '../../api/fixtures';
import { ReqUser } from '../../models/cr.models';

const flush = () => new Promise((r) => setTimeout(r, 0));

/** Builds the component without triggering `ngOnInit`, so a test can arm the API first. */
async function setup(user: ReqUser): Promise<{ fixture: ComponentFixture<CrListComponent>; api: CrApiService }> {
	TestBed.configureTestingModule({
		imports: [CrListComponent],
		providers: [{ provide: SessionService, useValue: { user } }],
	});
	await TestBed.compileComponents();
	return { fixture: TestBed.createComponent(CrListComponent), api: TestBed.inject(CrApiService) };
}

async function render(user: ReqUser): Promise<ComponentFixture<CrListComponent>> {
	const { fixture } = await setup(user);
	fixture.detectChanges(); // ngOnInit -> load()
	await flush(); // let the mock API resolve
	fixture.detectChanges(); // render the loaded/empty state
	return fixture;
}

/** Drive the status filter through the rendered <select>, so `onFilterChange` is exercised too. */
function selectStatus(fixture: ComponentFixture<CrListComponent>, status: string): void {
	const select: HTMLSelectElement = fixture.nativeElement.querySelector('.cr-list__filter');
	select.value = status;
	select.dispatchEvent(new Event('change'));
	fixture.detectChanges();
}

describe('CrListComponent', () => {
	it('renders a row per change request in the user org', async () => {
		const fixture = await render(users.approver);
		expect(fixture.nativeElement.querySelectorAll('.cr-list__row').length).toBe(3); // org-alpha: CR-1, CR-2, CR-3
	});

	it('shows the empty state when the org has no change requests', async () => {
		const fixture = await render({ id: 'x', orgCode: 'org-empty', policies: ['cr_r_o'] });
		expect(fixture.nativeElement.querySelector('.cr-list__empty')).not.toBeNull();
		expect(fixture.nativeElement.querySelector('.cr-list__table')).toBeNull();
	});

	it('shows the loading state while the request is in flight', async () => {
		const { fixture } = await setup(users.approver);
		fixture.detectChanges(); // ngOnInit -> load(), but the API has not settled yet
		expect(fixture.nativeElement.querySelector('.cr-list__loading')).not.toBeNull();
		expect(fixture.nativeElement.querySelector('.cr-list__table')).toBeNull();
		await flush(); // let the pending promise settle so it does not leak into the next test
	});

	it('shows the error state and no table when the request fails', async () => {
		const { fixture, api } = await setup(users.approver);
		api.failNext = true;
		fixture.detectChanges();
		await flush();
		fixture.detectChanges();
		expect(fixture.nativeElement.querySelector('.cr-list__error')).not.toBeNull();
		expect(fixture.nativeElement.querySelector('.cr-list__table')).toBeNull();
	});

	it('narrows the rendered rows to the selected status', async () => {
		const fixture = await render(users.approver);
		selectStatus(fixture, 'PENDING_APPROVAL'); // org-alpha: only CR-1 is pending
		const rows: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.cr-list__row'));
		expect(rows.length).toBe(1);
		expect(rows[0].textContent).toContain('CR-1');
	});

	it('distinguishes a filtered-empty list from an empty org', async () => {
		const fixture = await render(users.approver); // org-alpha has rows, but none are REJECTED
		selectStatus(fixture, 'REJECTED');
		expect(fixture.nativeElement.querySelector('.cr-list__no-match').textContent).toContain('REJECTED');
		expect(fixture.nativeElement.querySelector('.cr-list__table')).toBeNull();
		expect(fixture.nativeElement.querySelector('.cr-list__empty')).toBeNull(); // the org is not empty
	});

	it('renders the delta as signed money rather than a bare number', async () => {
		const fixture = await render(users.approver);
		const rows: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.cr-list__row'));
		expect(rows[0].textContent).toContain('+USD 500.00'); // CR-1 increases committed spend
		expect(rows[1].textContent).toContain('USD 0.00'); // CR-2 is a supplier swap at the same price
		expect(rows[1].textContent).not.toContain('+USD 0.00');
	});

	it('marks the row the detail pane is showing', async () => {
		const fixture = await render(users.approver);
		fixture.componentInstance.selectedId = 'CR-2';
		fixture.detectChanges();
		const selected: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.cr-list__row--selected'));
		expect(selected.length).toBe(1);
		expect(selected[0].textContent).toContain('CR-2');
	});

	it('restores every row when the filter goes back to ALL', async () => {
		const fixture = await render(users.approver);
		selectStatus(fixture, 'DRAFT');
		expect(fixture.nativeElement.querySelectorAll('.cr-list__row').length).toBe(1);
		selectStatus(fixture, 'ALL');
		expect(fixture.nativeElement.querySelectorAll('.cr-list__row').length).toBe(3);
	});
});
