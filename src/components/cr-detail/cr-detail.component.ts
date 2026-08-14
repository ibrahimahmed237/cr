import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AbstractControl, FormControl, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { CrApiService } from '../../api/cr-api.service';
import { SessionService } from '../../session/session.service';
import { CrDetail, TimelineEntry } from '../../models/cr.models';
import { idle, loading, ViewState } from '../../common/view-state';
import { computeDiff, DiffRow } from '../diff.util';
import { formatMoney } from '../../common/money.util';
import { canApprovePolicy } from '../../common/permissions';

/**
 * `Validators.required` treats a string of spaces as present, but '   ' is not a rejection reason — it
 * lands on a permanent audit entry that someone has to read later to understand why this was refused.
 */
function notBlank(control: AbstractControl): ValidationErrors | null {
	return String(control.value ?? '').trim().length ? null : { notBlank: true };
}

/**
 * Change Request DETAIL page: loads a CR and renders the diff/preview, the approval timeline, and
 * permission-aware Approve/Reject actions. `load`, the diff binding, and the template skeleton are
 * provided; the timeline ordering, permission gating, actions, and reject validation are yours.
 */
@Component({
	selector: 'app-cr-detail',
	standalone: true,
	imports: [CommonModule, ReactiveFormsModule],
	templateUrl: './cr-detail.component.html',
})
export class CrDetailComponent implements OnInit, OnChanges {
	@Input() id!: string;

	/**
	 * Emitted with the server's CR after a successful approve/reject. The list is a sibling component
	 * with no shared store, so the shell listens for this and refreshes the list — otherwise the row
	 * would still read PENDING_APPROVAL next to a detail pane reading REJECTED.
	 */
	@Output() actioned = new EventEmitter<CrDetail>();

	state: ViewState<CrDetail> = idle();
	/** True only while an approve/reject call is in flight. Guards against a second, duplicate action. */
	submitting = false;
	/** A failed action's message. Kept separate from `state` so a failure never rewrites the CR. */
	actionError?: string;
	rejectControl = new FormControl('', { nonNullable: true, validators: [Validators.required, notBlank] });

	constructor(private readonly api: CrApiService, private readonly session: SessionService) {}

	ngOnInit(): void {
		void this.load();
	}

	/**
	 * The shell points this one pane at whichever CR is selected, so the component instance is reused
	 * and `ngOnInit` runs only once. Without this, picking a different row in the list left the pane
	 * showing the previous change request.
	 *
	 * The first change is skipped because `ngOnChanges` fires before `ngOnInit`, which owns the initial
	 * load — and because a directly-assigned `id` (as the tests do) produces no change record at all.
	 */
	ngOnChanges(changes: SimpleChanges): void {
		if (changes['id'] && !changes['id'].firstChange) {
			// A half-typed reason belongs to the CR it was typed for, not to this one.
			this.rejectControl.reset();
			void this.load();
		}
	}

	async load(): Promise<void> {
		const requested = this.id;
		this.state = loading();
		this.actionError = undefined;
		try {
			const detail = await this.api.getChangeRequest(this.session.user, requested);
			if (this.isStale(requested)) return;
			this.state = { status: 'loaded', data: detail };
		} catch (err) {
			if (this.isStale(requested)) return;
			this.state = { status: 'error', data: null, error: (err as Error).message };
		}
	}

	/**
	 * True when the pane moved to a different CR while a request was in flight. A slow response for the
	 * CR you just navigated away from must not overwrite the one you are now looking at.
	 */
	private isStale(requestedId: string): boolean {
		return this.id !== requestedId;
	}

	get detail(): CrDetail | null {
		return this.state.data;
	}

	get diff(): DiffRow[] {
		return this.detail ? computeDiff(this.detail.baselineLineItems, this.detail.proposedLineItems) : [];
	}

	/** Approval timeline, oldest-first. */
	get timeline(): TimelineEntry[] {
		// `getChangeRequest` returns `{ ...cr }` — a shallow copy — so `audit` is still the array the
		// service holds. Sorting it in place would permanently reorder the stored audit trail, which is
		// append-only by nature. Copy first, then sort the copy.
		return [...(this.detail?.audit ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
	}

	/** Whether the current user may approve the loaded CR: the status must allow it AND the user must be permitted. */
	get canApprove(): boolean {
		return this.detail?.status === 'PENDING_APPROVAL' && canApprovePolicy(this.session.user);
	}

	/**
	 * Rejecting is an exercise of the same approval authority, so it is gated on the same policy.
	 * The contract defines no dedicated reject policy — see IMPLEMENTATION_NOTES.md.
	 */
	get canReject(): boolean {
		return this.detail?.status === 'PENDING_APPROVAL' && canApprovePolicy(this.session.user);
	}

	fmt(amount: number): string {
		return this.detail ? formatMoney(amount, this.detail.currency) : String(amount);
	}

	/**
	 * The delta with an explicit sign. An approver is deciding on the direction of spend, not just its
	 * size, so a bare `USD 500.00` is ambiguous. `formatMoney` already emits a leading '-' for negatives,
	 * so only an increase needs a sign added. `delta` is taken from the API rather than recomputed from
	 * the totals — see IMPLEMENTATION_NOTES.md.
	 */
	get deltaLabel(): string {
		const delta = this.detail?.delta ?? 0;
		return delta > 0 ? `+${this.fmt(delta)}` : this.fmt(delta);
	}

	async approve(): Promise<void> {
		// Re-checked here, not only in the template's [disabled]: an approval is a financial and audit
		// event, so the guard belongs where the call is actually made.
		if (!this.canApprove || this.submitting) return;
		await this.runAction(() => this.api.approve(this.session.user, this.id, new Date().toISOString()));
	}

	async reject(): Promise<void> {
		this.rejectControl.markAsTouched(); // surfaces the validation message if the reason is missing
		if (!this.canReject || this.submitting || this.rejectControl.invalid) return;
		const reason = this.rejectControl.value.trim();
		await this.runAction(() => this.api.reject(this.session.user, this.id, new Date().toISOString(), reason));
	}

	/**
	 * Runs one approve/reject call and folds the outcome back into the view.
	 *
	 * On success the view takes the `CrDetail` the API returned rather than a locally patched copy, so
	 * the rendered status and audit trail are the server's, not a guess. On failure `state` is left
	 * exactly as it was — the CR keeps its real status and the user sees an error instead of a screen
	 * that claims a decision was recorded when it was not.
	 */
	private async runAction(call: () => Promise<CrDetail>): Promise<void> {
		const actedOn = this.id;
		this.submitting = true;
		this.actionError = undefined;
		try {
			const updated = await call();
			if (this.isStale(actedOn)) return; // the decision still stands; this pane just moved on
			this.state = { status: 'loaded', data: updated };
			this.actioned.emit(updated);
		} catch (err) {
			if (this.isStale(actedOn)) return;
			this.actionError = (err as Error).message;
		} finally {
			this.submitting = false;
		}
	}
}
