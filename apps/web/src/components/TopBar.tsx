import { Bell, Database, Download, FileText, LogIn, LogOut, Settings2, ShieldAlert } from "lucide-react";

import type { DraftContext } from "@lol/domain";
import type { ApiReadiness } from "../api/useApiReadiness";
import type { AuthStatus } from "../auth/authContext";

interface TopBarProps {
  readonly context: DraftContext;
  readonly apiReadiness: ApiReadiness;
  readonly authStatus: AuthStatus;
  readonly onSignIn: () => void;
  readonly onSignOut: () => void;
}

function ContextField({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="context-field">
      <span className="context-field__label">{label}</span>
      <span className="context-field__value">{value}</span>
    </div>
  );
}

export function TopBar({ context, apiReadiness, authStatus, onSignIn, onSignOut }: TopBarProps) {
  const readinessLabel = apiReadiness === "online"
    ? "Data service ready"
    : apiReadiness === "offline"
      ? "Data service unavailable"
      : "Checking data service";

  return (
    <header className="topbar">
      <div className="topbar__context">
        <ContextField label="Organization" value={context.organization} />
        <ContextField label="Opponent" value={context.opponent} />
        <ContextField label="Patch" value={context.patch} />
        <ContextField label="Format" value={`${context.format} - Game ${context.gameNumber}`} />
      </div>
      <div className="topbar__actions">
        <span
          className={`icon-button service-status service-status--${apiReadiness}`}
          title={readinessLabel}
          aria-label={readinessLabel}
          role="status"
        >
          <Database aria-hidden="true" />
          <span className="service-status__dot" aria-hidden="true" />
        </span>
        {authStatus === "authenticated" ? (
          <button className="icon-button" type="button" title="Sign out" onClick={onSignOut}><LogOut aria-hidden="true" /></button>
        ) : authStatus === "unconfigured" ? (
          <span className="icon-button auth-status auth-status--unconfigured" title="Identity service not configured" aria-label="Identity service not configured"><ShieldAlert aria-hidden="true" /></span>
        ) : (
          <button className="icon-button" type="button" title="Sign in" onClick={onSignIn} disabled={authStatus === "loading"}><LogIn aria-hidden="true" /></button>
        )}
        <button className="icon-text-button" type="button"><FileText aria-hidden="true" />Notes</button>
        <button className="icon-text-button" type="button"><Download aria-hidden="true" />Export</button>
        <button className="icon-button" type="button" title="Notifications"><Bell aria-hidden="true" /></button>
        <button className="icon-button" type="button" title="Workspace settings"><Settings2 aria-hidden="true" /></button>
      </div>
    </header>
  );
}
