import useSWR from "swr";
import { Link } from "react-router";

import { fetchEsportsTeamScoutingContext, type EsportsScoutingContext } from "../../api/club";
import type { DraftSession } from "../../api/draftSessions";
import type { ReferenceSession } from "../../api/reference";

interface DraftMatchupContextProps {
  readonly draft: DraftSession;
  readonly session: ReferenceSession;
}

export function DraftMatchupContext({ draft, session }: DraftMatchupContextProps) {
  const blue = useTeamContext(session, draft.blueTeam.esportsTeamId, draft.patch);
  const red = useTeamContext(session, draft.redTeam.esportsTeamId, draft.patch);
  if (!draft.blueTeam.esportsTeamId && !draft.redTeam.esportsTeamId) return null;

  return (
    <section className="draft-matchup" aria-label="Matchup rosters and patch context">
      <TeamContext side="blue" fallbackName={draft.blueTeam.name} context={blue.data} loading={blue.isLoading} />
      <div className="draft-matchup__center"><span>PATCH</span><strong>{draft.patch}</strong><small>professional context</small></div>
      <TeamContext side="red" fallbackName={draft.redTeam.name} context={red.data} loading={red.isLoading} />
    </section>
  );
}

function useTeamContext(session: ReferenceSession, esportsTeamId: string | null | undefined, patch: string) {
  return useSWR(
    esportsTeamId ? ["draft-team-context", session.organizationId, esportsTeamId, patch] : null,
    () => fetchEsportsTeamScoutingContext(session, esportsTeamId!, patch),
    { revalidateOnFocus: false },
  );
}

function TeamContext({ side, fallbackName, context, loading }: {
  readonly side: "blue" | "red";
  readonly fallbackName: string;
  readonly context: EsportsScoutingContext | undefined;
  readonly loading: boolean;
}) {
  return (
    <div className={`draft-matchup__team draft-matchup__team--${side}`}>
      <header>
        {context?.team.imageUrl ? <img src={context.team.imageUrl} alt="" /> : <i aria-hidden="true">{fallbackName.slice(0, 2).toUpperCase()}</i>}
        <span><strong>{context?.team.name ?? fallbackName}</strong><small>{loading ? "Synchronizing roster" : historyLabel(context)}</small></span>
      </header>
      <ol>
        {(context?.roster ?? []).filter((player) => player.role !== "COACH").slice(0, 5).map((player) => (
          <li key={player.id}>
            {player.imageUrl ? <img src={player.imageUrl} alt="" /> : <i aria-hidden="true">{player.handle.slice(0, 1).toUpperCase()}</i>}
            <span><small>{player.role ?? "SUB"}</small>{player.playerId ? <Link to={`/data?playerId=${encodeURIComponent(player.playerId)}`} title={`Open ${player.handle} SoloQ matches`}>{player.handle}</Link> : <strong>{player.handle}</strong>}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function historyLabel(context: EsportsScoutingContext | undefined): string {
  if (!context) return "No catalog link";
  const linkedAccounts = context.roster.filter((player) => player.accountCount > 0).length;
  const soloqCoverage = `${linkedAccounts}/${context.roster.length} SoloQ linked`;
  if (context.history.games === 0) return `No pro game indexed · ${soloqCoverage}`;
  const winRate = context.history.winRate === null ? "-" : `${Math.round(context.history.winRate * 100)}% WR`;
  return `${context.history.games} pro games · ${winRate} · ${soloqCoverage}`;
}
