import { useState } from "react";
import { CheckCircle2, Trash2 } from "lucide-react";

import { DraftApiError, type DraftSession } from "../../api/draftSessions";

interface DraftLifecycleControlsProps {
  readonly session: DraftSession;
  readonly onStatusChange: (expectedRevision: number, status: "completed" | "archived") => Promise<unknown>;
}

export function DraftLifecycleControls({ session, onStatusChange }: DraftLifecycleControlsProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const canComplete = session.status === "in_progress" && session.actions.length === 20;
  const canDelete = session.status !== "archived";

  if (!canComplete && !canDelete) return null;

  const changeStatus = async (status: "completed" | "archived") => {
    setBusy(true);
    setError(null);
    try {
      await onStatusChange(session.revision, status);
    } catch (cause) {
      setError(statusError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="draft-lifecycle" aria-label="Draft session lifecycle">
      <div><span>{lifecycleLabel(session)}</span><strong>{canComplete ? "Ready for validation" : "Stored with audit history"}</strong></div>
      {canComplete ? <button className="primary-button" type="button" disabled={busy} onClick={() => void changeStatus("completed")}><CheckCircle2 aria-hidden="true" />Complete draft</button> : null}
      {canDelete && !confirmingDelete ? <button className="secondary-button" type="button" disabled={busy} onClick={() => setConfirmingDelete(true)}><Trash2 aria-hidden="true" />Delete draft</button> : null}
      {canDelete && confirmingDelete ? (
        <div className="draft-lifecycle__confirmation">
          <span>Delete this draft from the workspace? Its audit history is retained.</span>
          <button className="secondary-button" type="button" disabled={busy} onClick={() => setConfirmingDelete(false)}>Cancel</button>
          <button className="primary-button" type="button" disabled={busy} onClick={() => void changeStatus("archived")}>Confirm delete</button>
        </div>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}

function lifecycleLabel(session: DraftSession): string {
  if (session.status === "completed") return "Draft completed";
  if (session.status === "in_progress") return `${session.actions.length} of 20 turns recorded`;
  return "Draft setup";
}

function statusError(cause: unknown): string {
  if (cause instanceof DraftApiError && cause.payload && typeof cause.payload === "object" && "code" in cause.payload) {
    if (cause.payload.code === "STALE_DRAFT_REVISION") return "The session changed. Latest data has been loaded.";
    if (cause.payload.code === "DRAFT_INCOMPLETE") return "Twenty active actions are required before completion.";
  }
  return cause instanceof Error ? cause.message : "The status change failed";
}
