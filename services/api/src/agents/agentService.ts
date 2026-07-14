import type { DatabaseClient } from "../database/client";
import type { JSONValue } from "postgres";
import { withOrganizationPermission } from "../organizations/organizationAccess";
import type { AnalyticsService } from "../analytics/analyticsService";
import { agentInputSha256, compileAgentReport, type ReportSeed } from "./reportCompiler";
import type { AgentReportInput, AgentType } from "./schemas";

interface AgentRunRow {
  readonly id: string;
  readonly agent_type: AgentType;
  readonly contract_version: string;
  readonly prompt_version: string;
  readonly prompt_sha256: string;
  readonly input_sha256: string;
  readonly request: AgentReportInput;
  readonly report: ReturnType<typeof compileAgentReport>;
  readonly created_at: Date;
}

export class AgentService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly analytics: AnalyticsService,
  ) {}

  async run(organizationId: string, subject: string, input: AgentReportInput) {
    const seed = await this.buildSeed(organizationId, subject, input);
    const report = compileAgentReport(input.agent, seed);
    const inputSha256 = agentInputSha256(input);
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      const rows = await transaction<AgentRunRow[]>`
        with inserted as (
          insert into app.agent_runs (
            organization_id, actor_subject, agent_type, contract_version, prompt_version,
            prompt_sha256, input_sha256, request, report
          ) values (
            ${organizationId}, ${subject}, ${input.agent}, ${report.contractVersion},
            ${report.promptVersion}, ${report.promptSha256}, ${inputSha256},
            ${transaction.json(input)}, ${transaction.json(report as unknown as JSONValue)}
          ) on conflict (organization_id, agent_type, prompt_version, input_sha256)
          do nothing
          returning id, agent_type, contract_version, prompt_version, prompt_sha256,
            input_sha256, request, report, created_at
        )
        select * from inserted
        union all
        select id, agent_type, contract_version, prompt_version, prompt_sha256,
          input_sha256, request, report, created_at
        from app.agent_runs
        where organization_id = ${organizationId} and agent_type = ${input.agent}
          and prompt_version = ${report.promptVersion} and input_sha256 = ${inputSha256}
        limit 1
      `;
      const run = rows[0]!;
      await transaction`
        insert into app.audit_events (organization_id, actor_subject, action, entity_type, entity_id, metadata)
        values (${organizationId}, ${subject}, 'agent_report.generated', 'agent_run', ${run.id},
          ${transaction.json({ agent: input.agent, promptVersion: report.promptVersion, inputSha256 })})
      `;
      return mapRun(run);
    });
  }

  list(organizationId: string, subject: string, agent: AgentType | undefined, limit: number) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      const rows = await transaction<AgentRunRow[]>`
        select id, agent_type, contract_version, prompt_version, prompt_sha256,
          input_sha256, request, report, created_at
        from app.agent_runs
        where organization_id = ${organizationId}
          and (${agent ?? null}::text is null or agent_type = ${agent ?? null})
        order by created_at desc, id desc
        limit ${limit}
      `;
      return { items: rows.map(mapRun) };
    });
  }

  private async buildSeed(organizationId: string, subject: string, input: AgentReportInput): Promise<ReportSeed> {
    if (input.agent === "meta") {
      const result = await this.analytics.listChampionBaseline(organizationId, subject, input.patch, input.role, 5);
      const leader = result.items[0];
      return {
        recommendation: leader ? `Center the first review on champion ${leader.championId}; preserve alternatives until role and opponent context are applied.` : "Do not form a patch priority without eligible observations.",
        confidence: sampleConfidence(result.run.sourceMatchCount),
        facts: [`Baseline ${result.run.algorithmVersion} contains ${result.run.sourceMatchCount} matches for patch ${input.patch}.`, ...result.items.slice(0, 3).map((metric, index) => `Observed priority rank ${index + 1}: champion ${metric.championId}, posterior win rate ${formatPercent(metric.posteriorWinRate)}.`)],
        inferences: leader ? [`Champion ${leader.championId} is the strongest review candidate in this baseline, not an automatic pick.`] : [],
        assumptions: ["The requested patch and role reflect the competition context."],
        risks: ["Global priority can differ from team comfort, opponent strategy and side constraints."],
        alternatives: result.items.slice(1, 4).map((metric) => `Review champion ${metric.championId} as an alternative.`),
        evidence: [{ source: "champion_baseline", locator: `/analytics/champions?patch=${input.patch}`, observedAt: result.run.createdAt, modelVersion: result.run.algorithmVersion, freshness: "historical", payload: result }],
      };
    }
    if (input.agent === "scout") {
      const result = await this.analytics.getTeamStyle(organizationId, subject, input.teamId, input.patch);
      const metric = result.metric;
      return {
        recommendation: metric ? "Prepare draft branches that test the opponent outside its concentrated champion core." : "Collect more authorized opponent observations before asserting a draft pattern.",
        confidence: metric ? sampleConfidence(metric.sample.playerGameObservations) : 0.1,
        facts: metric ? [`The style run contains ${metric.sample.playerGameObservations} player-game observations.`, `The observed pool contains ${metric.distinctChampions} champions and ${metric.flexChampions} flex champions.`, `Observed pick concentration is ${formatPercent(metric.pickConcentration)}.`] : ["No eligible team-style metric exists for this team and patch."],
        inferences: metric ? [metric.pickConcentration >= 0.5 ? "The observed draft pool is concentrated enough to test targeted denial branches." : "The observed pool is broad; narrow target-ban claims are weak."] : [],
        hypotheses: metric ? ["Recent private preparation may differ from the historical aggregate."] : [],
        assumptions: ["All linked accounts were added with authorization and belong to the intended player profiles."],
        risks: ["Account incompleteness and scrim-only preparation can invalidate opponent-pattern inference."],
        alternatives: ["Use broad role pressure instead of naming a pocket pick when evidence is sparse."],
        evidence: [{ source: "team_style_baseline", locator: `/analytics/teams/${input.teamId}/style?patch=${input.patch}`, observedAt: result.run.createdAt, modelVersion: result.run.algorithmVersion, freshness: "historical", payload: result }],
      };
    }
    if (input.agent === "draft") {
      const result = await this.analytics.searchDraftPlans(organizationId, subject, input.draftSessionId, { beamWidth: 256, candidateLimit: 8, topK: 3 });
      const plan = result.search.plans[0];
      return {
        recommendation: plan ? `Use plan 1 as the primary branch at ${formatPercent(plan.winProbability)} expected win probability, while retaining the listed alternatives.` : "No legal complete draft plan was retained.",
        confidence: plan?.confidence ?? 0,
        facts: plan ? [`The search evaluated ${result.search.evaluatedLeaves} complete leaves.`, `Plan 1 expected win probability is ${formatPercent(plan.winProbability)} and worst-case probability is ${formatPercent(plan.worstCaseWinProbability)}.`, `Retained scenario mass is ${formatPercent(result.search.retainedScenarioMass)}.`] : [],
        inferences: plan ? ["Plan 1 has the best model-backed expected value among the explored legal branches."] : [],
        assumptions: ["The promoted outcome model remains calibrated for this patch and roster context."],
        risks: ["Beam search is bounded and cannot prove global optimality; opponent preparation may be out of distribution."],
        alternatives: result.search.plans.slice(1).map((candidate) => `Plan ${candidate.rank}: ${formatPercent(candidate.winProbability)} expected, ${formatPercent(candidate.worstCaseWinProbability)} worst case.`),
        evidence: [{ source: "draft_plan_search", locator: `/draft-sessions/${input.draftSessionId}/plans`, observedAt: new Date().toISOString(), modelVersion: result.search.algorithmVersion, freshness: "current", payload: result }],
      };
    }
    const result = await this.analytics.getContextualGameplan(organizationId, subject, input.draftSessionId, 3);
    const covered = result.champions.filter((champion) => champion.recommendations.length > 0);
    return {
      recommendation: covered.length > 0 ? `Review contextual final inventories for ${covered.length} of 5 active champions and define in-game purchase triggers with the coaching staff.` : "Do not publish a contextual build claim without aggregated similar games.",
      confidence: covered.length / Math.max(result.champions.length, 1),
      facts: [`The gameplan baseline contains ${result.provenance.sourceMatchCount} source matches.`, `${covered.length} active champions have at least one recommendation meeting the ${result.minimumAggregatedGames}-game threshold.`, "The stored target is an unordered final inventory; purchase order is unavailable."],
      inferences: covered.length > 0 ? ["The available inventories are evidence-backed comparison points, not mandatory build scripts."] : [],
      assumptions: ["The completed draft and explicit role assignments match the intended game."],
      risks: ["Final inventories contain survivorship and game-duration effects; they do not encode purchase timing."],
      alternatives: ["Use threat-based manual adaptation when no similar-game item set meets the sample threshold."],
      evidence: [{ source: "contextual_item_baseline", locator: `/draft-sessions/${input.draftSessionId}/gameplan`, observedAt: result.provenance.createdAt, modelVersion: result.provenance.algorithmVersion, freshness: "historical", payload: result }],
    };
  }
}

function mapRun(row: AgentRunRow) {
  return { id: row.id, agent: row.agent_type, contractVersion: row.contract_version, promptVersion: row.prompt_version, promptSha256: row.prompt_sha256, inputSha256: row.input_sha256, request: row.request, report: row.report, createdAt: row.created_at.toISOString() };
}
function sampleConfidence(sample: number): number { return Math.min(0.95, Math.max(0.1, sample / (sample + 100))); }
function formatPercent(value: number): string { return `${(value * 100).toFixed(1)}%`; }
