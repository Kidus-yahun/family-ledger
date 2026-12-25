import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  api,
  dateTime,
  describeError,
  duplicateListFromError,
  money,
  shortDate,
  timeOnly,
  todayISO,
} from "../api";
import type { AuditEntry, Deposit } from "../api";
import {
  AlertIcon,
  CalendarIcon,
  CheckIcon,
  CopyIcon,
  FlagIcon,
  PencilIcon,
  XIcon,
} from "../icons";
import { Button, Field, Modal, StatusBadge, useDebounced, useToast } from "../ui";

/* ------------------------------------------------------------ Shared bits */

function DuplicateWarning({
  duplicates,
  onOpen,
}: {
  duplicates: Deposit[];
  onOpen?: (deposit: Deposit) => void;
}) {
  if (duplicates.length === 0) return null;
  return (
    <div className="duplicate-warning" role="alert">
      <div className="duplicate-head">
        <AlertIcon size={17} />
        <strong>Possible duplicate</strong>
      </div>
      <p>These entries already have the same amount and a similar date:</p>
      <ul>
        {duplicates.map((item) => (
          <li key={item.id}>
            <button type="button" className="duplicate-item" onClick={() => onOpen?.(item)} disabled={!onOpen}>
              <span>
                {shortDate(item.date)} · {money(item.amount)}
              </span>
              <span className="duplicate-meta">
                recorded by {item.recorded_by.name} · {item.status_label}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function changeLines(changes: Record<string, unknown>): string[] {
  const labels: Record<string, string> = {
    amount: "Amount",
    date: "Date",
    description: "Notes",
    status: "Status",
    dispute_reason: "Dispute reason",
    reason: "Reason",
    confirmed_by: "Confirmed by",
    duplicate_of: "Duplicate link",
    duplicate_of_new: "Duplicate link",
  };
  return Object.entries(changes)
    .filter(([key]) => key !== "status_new")
    .map(([key, value]) => {
      const label = labels[key] ?? key;
      if (value && typeof value === "object" && "old" in value && "new" in value) {
        const pair = value as { old: unknown; new: unknown };
        return `${label}: ${pair.old ?? "none"} → ${pair.new ?? "none"}`;
      }
      if (value === null || value === undefined) return `${label}: none`;
      return `${label}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`;
    });
}

const ACTION_TONE: Record<string, string> = {
  created: "navy",
  updated: "blue",
  confirmed: "green",
  disputed: "amber",
  duplicate_flagged: "amber",
  duplicate_resolved: "blue",
};

/* ------------------------------------------------------------- Form modal */

export interface FormState {
  open: boolean;
  edit?: Deposit;
}

export function DepositFormModal({
  state,
  onClose,
  onSaved,
}: {
  state: FormState;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = state.edit;
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [duplicates, setDuplicates] = useState<Deposit[]>([]);
  const [anyway, setAnyway] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (state.open) {
      setAmount(editing ? editing.amount : "");
      setDate(editing ? editing.date : todayISO());
      setDescription(editing ? editing.description : "");
      setError(null);
      setDuplicates([]);
      setAnyway(false);
    }
  }, [state.open, editing]);

  const debouncedAmount = useDebounced(amount, 450);
  const debouncedDate = useDebounced(date, 450);

  useEffect(() => {
    if (!state.open) return;
    setAnyway(false);
    const parsed = Number.parseFloat(debouncedAmount);
    if (!Number.isFinite(parsed) || parsed <= 0 || !debouncedDate) {
      setDuplicates([]);
      return;
    }
    let cancelled = false;
    api
      .checkDuplicates(debouncedAmount, debouncedDate, editing?.id)
      .then((result) => {
        if (!cancelled) setDuplicates(result.results);
      })
      .catch(() => {
        /* offline or transient error - the server checks again on submit */
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedAmount, debouncedDate, state.open, editing?.id]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const parsed = Number.parseFloat(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    if (!date) {
      setError("Choose the deposit date.");
      return;
    }
    if (duplicates.length > 0 && !anyway && !editing) {
      setAnyway(true);
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await api.updateDeposit(editing.id, { amount, date, description });
        toast("Deposit updated.");
      } else {
        await api.createDeposit({ amount, date, description, acknowledge_duplicate: anyway });
        toast("Deposit added. It is waiting to be confirmed.");
      }
      onSaved();
      onClose();
    } catch (err) {
      const found = duplicateListFromError(err);
      if (found.length > 0) {
        setDuplicates(found);
        setAnyway(false);
        toast("This looks like a duplicate. Review it below.", "error");
      } else {
        setError(describeError(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const submitLabel = editing
    ? "Save changes"
    : duplicates.length > 0 && anyway
      ? "Add anyway"
      : "Add deposit";

  return (
    <Modal
      open={state.open}
      onClose={onClose}
      title={editing ? "Edit deposit" : "New deposit"}
      subtitle={editing ? "Correct the details while it is not confirmed." : "Record money given for the day."}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <Field label="Amount" htmlFor="deposit-amount">
          <div className="amount-input">
            <input
              id="deposit-amount"
              className="input amount-field"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))}
              autoFocus
              required
            />
            <span className="amount-suffix">ETB</span>
          </div>
        </Field>

        <Field label="Date" htmlFor="deposit-date">
          <div className="input-with-icon">
            <CalendarIcon size={17} />
            <input
              id="deposit-date"
              className="input"
              type="date"
              max={todayISO()}
              value={date}
              onChange={(event) => setDate(event.target.value)}
              required
            />
          </div>
        </Field>

        <Field label="Notes (optional)" htmlFor="deposit-notes" hint="For example: market money, school fees.">
          <textarea
            id="deposit-notes"
            className="input textarea"
            rows={3}
            maxLength={1000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What was this money for?"
          />
        </Field>

        {duplicates.length > 0 && !editing ? <DuplicateWarning duplicates={duplicates} /> : null}

        {error ? (
          <div className="form-error" role="alert">
            <AlertIcon size={16} />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="form-actions">
          <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting} icon={editing ? <CheckIcon size={17} /> : undefined}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ----------------------------------------------------------- Detail modal */

export function DepositDetailModal({
  deposit,
  onClose,
  onChanged,
  onEdit,
}: {
  deposit: Deposit | null;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (deposit: Deposit) => void;
}) {
  const [fresh, setFresh] = useState<Deposit | null>(deposit);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeReason, setDisputeReason] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [candidates, setCandidates] = useState<Deposit[] | null>(null);
  const [candidateId, setCandidateId] = useState<string | null>(null);
  const toast = useToast();

  const depositId = deposit?.id ?? null;

  useEffect(() => {
    setFresh(deposit);
    setDisputeOpen(false);
    setDisputeReason("");
    setPickerOpen(false);
    setCandidates(null);
    setCandidateId(null);
    setAudit(null);
  }, [deposit]);

  const loadAudit = useCallback(async () => {
    if (!depositId) return;
    try {
      const page = await api.audit(depositId);
      setAudit(page.results);
    } catch {
      setAudit([]);
    }
  }, [depositId]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const afterAction = useCallback(
    (updated: Deposit) => {
      setFresh(updated);
      onChanged();
      void loadAudit();
    },
    [loadAudit, onChanged],
  );

  async function runAction(name: string, action: () => Promise<Deposit>, message: string) {
    setBusy(name);
    try {
      const updated = await action();
      afterAction(updated);
      toast(message);
      return true;
    } catch (err) {
      toast(describeError(err), "error");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function confirmDeposit() {
    if (!fresh) return;
    await runAction("confirm", () => api.confirmDeposit(fresh.id), "Deposit confirmed.");
  }

  async function disputeDeposit() {
    if (!fresh) return;
    if (disputeReason.trim().length < 3) {
      toast("Describe the problem first.", "error");
      return;
    }
    const ok = await runAction(
      "dispute",
      () => api.disputeDeposit(fresh.id, disputeReason.trim()),
      "The record was reported as disputed.",
    );
    if (ok) {
      setDisputeOpen(false);
      setDisputeReason("");
    }
  }

  async function openPicker() {
    if (!fresh) return;
    setPickerOpen(true);
    setCandidates(null);
    try {
      const result = await api.checkDuplicates(fresh.amount, fresh.date, fresh.id);
      setCandidates(result.results.slice(0, 6));
    } catch (err) {
      toast(describeError(err), "error");
      setCandidates([]);
    }
  }

  async function linkDuplicate(target: string | null) {
    if (!fresh) return;
    const ok = await runAction(
      "duplicate",
      () => api.flagDuplicate(fresh.id, target),
      target ? "Linked as a duplicate." : "Duplicate link removed.",
    );
    if (ok) {
      setPickerOpen(false);
      setCandidateId(null);
    }
  }

  function copyId() {
    if (!fresh) return;
    void navigator.clipboard?.writeText(fresh.id).then(
      () => toast("Transaction ID copied."),
      () => toast("Could not copy the ID.", "error"),
    );
  }

  const auditItems = useMemo(() => audit ?? [], [audit]);

  if (!fresh) return null;

  return (
    <Modal
      open={deposit !== null}
      onClose={onClose}
      title="Deposit details"
      subtitle={`Transaction ${fresh.id.slice(0, 8)}`}
      size="lg"
    >
      <div className="detail">
        <div className="detail-hero">
          <div>
            <div className="detail-amount">{money(fresh.amount)}</div>
            <div className="detail-date">{shortDate(fresh.date)}</div>
          </div>
          <StatusBadge status={fresh.status} />
        </div>

        {fresh.dispute_reason ? (
          <div className="detail-callout detail-callout-warn">
            <AlertIcon size={16} />
            <div>
              <strong>Dispute note</strong>
              <p>{fresh.dispute_reason}</p>
            </div>
          </div>
        ) : null}

        {fresh.duplicate_of ? (
          <div className="detail-callout detail-callout-info">
            <FlagIcon size={16} />
            <div>
              <strong>Linked as duplicate</strong>
              <p>
                This entry points to transaction {fresh.duplicate_of.slice(0, 8)}.{" "}
                <button type="button" className="link-btn" onClick={() => void linkDuplicate(null)}>
                  Remove the link
                </button>
              </p>
            </div>
          </div>
        ) : null}

        <dl className="detail-grid">
          <div>
            <dt>Recorded by</dt>
            <dd>{fresh.recorded_by.name}</dd>
          </div>
          <div>
            <dt>Recorded at</dt>
            <dd>
              {shortDate(fresh.date)} · {timeOnly(fresh.created_at)}
            </dd>
          </div>
          <div>
            <dt>Confirmed by</dt>
            <dd>{fresh.confirmed_by ? fresh.confirmed_by.name : "Not confirmed yet"}</dd>
          </div>
          <div>
            <dt>Confirmed at</dt>
            <dd>{fresh.confirmed_at ? dateTime(fresh.confirmed_at) : "—"}</dd>
          </div>
          <div className="detail-grid-wide">
            <dt>Notes</dt>
            <dd>{fresh.description || "No notes."}</dd>
          </div>
          <div className="detail-grid-wide">
            <dt>Transaction ID</dt>
            <dd className="detail-id">
              <code>{fresh.id}</code>
              <button type="button" className="icon-btn" onClick={copyId} aria-label="Copy transaction ID">
                <CopyIcon size={15} />
              </button>
            </dd>
          </div>
        </dl>

        <div className="detail-actions">
          {fresh.can_confirm ? (
            <Button variant="success" icon={<CheckIcon size={17} />} loading={busy === "confirm"} onClick={() => void confirmDeposit()}>
              Confirm received
            </Button>
          ) : null}
          {fresh.can_dispute ? (
            <Button variant="secondary" icon={<AlertIcon size={16} />} onClick={() => setDisputeOpen((open) => !open)}>
              Report a problem
            </Button>
          ) : null}
          {fresh.can_edit ? (
            <Button variant="ghost" icon={<PencilIcon size={16} />} onClick={() => onEdit(fresh)}>
              Edit
            </Button>
          ) : null}
          {fresh.status !== "confirmed" && !fresh.duplicate_of ? (
            <Button variant="ghost" icon={<FlagIcon size={16} />} onClick={() => void openPicker()}>
              It is a duplicate
            </Button>
          ) : null}
        </div>

        {disputeOpen ? (
          <div className="inline-panel">
            <Field label="What is wrong?" htmlFor="dispute-reason">
              <textarea
                id="dispute-reason"
                className="input textarea"
                rows={3}
                maxLength={500}
                value={disputeReason}
                onChange={(event) => setDisputeReason(event.target.value)}
                placeholder="For example: I received 200 ETB, not 250 ETB."
                autoFocus
              />
            </Field>
            <div className="inline-actions">
              <Button variant="ghost" size="sm" onClick={() => setDisputeOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={busy === "dispute"}
                onClick={() => void disputeDeposit()}
              >
                Report problem
              </Button>
            </div>
          </div>
        ) : null}

        {pickerOpen ? (
          <div className="inline-panel">
            <div className="inline-head">
              <strong>Which entry is the original?</strong>
              <button type="button" className="icon-btn" onClick={() => setPickerOpen(false)} aria-label="Close">
                <XIcon size={16} />
              </button>
            </div>
            {candidates === null ? (
              <p className="muted">Looking for entries with the same amount…</p>
            ) : candidates.length === 0 ? (
              <p className="muted">No other entry with the same amount was found nearby.</p>
            ) : (
              <div className="candidate-list">
                {candidates.map((candidate) => (
                  <label key={candidate.id} className={`candidate ${candidateId === candidate.id ? "is-selected" : ""}`}>
                    <input
                      type="radio"
                      name="duplicate-candidate"
                      checked={candidateId === candidate.id}
                      onChange={() => setCandidateId(candidate.id)}
                    />
                    <span>
                      <strong>
                        {shortDate(candidate.date)} · {money(candidate.amount)}
                      </strong>
                      <small>
                        {candidate.status_label} · recorded by {candidate.recorded_by.name}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
            )}
            <div className="inline-actions">
              <Button variant="ghost" size="sm" onClick={() => setPickerOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!candidateId}
                loading={busy === "duplicate"}
                onClick={() => void linkDuplicate(candidateId)}
              >
                Link as duplicate
              </Button>
            </div>
          </div>
        ) : null}

        <section className="audit">
          <h3>History</h3>
          {audit === null ? (
            <p className="muted">Loading history…</p>
          ) : auditItems.length === 0 ? (
            <p className="muted">No history recorded.</p>
          ) : (
            <ol className="audit-list">
              {auditItems.map((entry) => (
                <li key={entry.id} className="audit-item">
                  <span className={`audit-dot audit-dot-${ACTION_TONE[entry.action] ?? "navy"}`} />
                  <div className="audit-body">
                    <div className="audit-head">
                      <strong>{entry.action_label}</strong>
                      <span>{dateTime(entry.created_at)}</span>
                    </div>
                    <p className="audit-actor">by {entry.actor.name}</p>
                    {changeLines(entry.changes).length > 0 ? (
                      <ul className="audit-changes">
                        {changeLines(entry.changes).map((line, index) => (
                          <li key={index}>{line}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Modal>
  );
}
