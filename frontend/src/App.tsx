import {
  Activity,
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  CircleDot,
  Copy,
  GitCompareArrows,
  History,
  LoaderCircle,
  RefreshCw,
  ServerOff,
  Shield,
  Sparkles,
  Swords,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { evaluatePlans, getSample, validatePick } from "./api";
import type {
  BranchEvaluation,
  BranchKey,
  ChampionOption,
  EvaluateResponse,
  HistoryItem,
  PickNotice,
  Role,
  SeriesState,
  ViabilityTeamResult,
} from "./types";
import { ROLES } from "./types";
import { chain, download, preset, readMemo, status, verdict } from "./scenarios";

type PlanState = Record<BranchKey, SeriesState>;
type HistoryState = Record<BranchKey, HistoryItem[]>;

const BRANCH_LABELS: Record<BranchKey, string> = {
  plan_a: "Plan A",
  plan_b: "Plan B",
};

const BRANCH_SUBTITLES: Record<BranchKey, string> = {
  plan_a: "Reference branch",
  plan_b: "What-if branch",
};

function cloneSeries(series: SeriesState): SeriesState {
  return JSON.parse(JSON.stringify(series)) as SeriesState;
}

function historyId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function makeHistory(title: string, detail: string): HistoryItem {
  return { id: historyId(), title, detail };
}

function readPick(series: SeriesState, gameIndex: number, team: string, role: Role): string {
  return series.games[gameIndex]?.picks?.[team]?.[role] ?? "";
}

function readBans(series: SeriesState, gameIndex: number, team: string): string[] {
  return series.games[gameIndex]?.bans?.[team] ?? [];
}

function allChampionsForTeam(series: SeriesState, team: string): string[] {
  const champions = new Set<string>();
  ROLES.forEach((role) => {
    series.pools[team]?.[role]?.champions.forEach((option) => champions.add(option.champion));
  });
  return [...champions];
}

function formatScore(score: number): string {
  return Number.isInteger(score) ? `${score}` : score.toFixed(2);
}

function formatConfidence(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}

function getBranchEvaluation(
  evaluation: EvaluateResponse | null,
  branch: BranchKey,
): BranchEvaluation | null {
  return evaluation?.[branch] ?? null;
}

interface Difference {
  label: string;
  planA: string;
  planB: string;
}

function collectDifferences(planA: SeriesState, planB: SeriesState): Difference[] {
  const differences: Difference[] = [];

  for (let gameIndex = 0; gameIndex < 5; gameIndex += 1) {
    for (const team of planA.teams) {
      for (const role of ROLES) {
        const pickA = readPick(planA, gameIndex, team, role);
        const pickB = readPick(planB, gameIndex, team, role);
        if (pickA !== pickB) {
          differences.push({
            label: `Game ${gameIndex + 1} · ${team} ${role}`,
            planA: pickA || "Unassigned",
            planB: pickB || "Unassigned",
          });
        }
      }

      const bansA = readBans(planA, gameIndex, team).join(", ");
      const bansB = readBans(planB, gameIndex, team).join(", ");
      if (bansA !== bansB) {
        differences.push({
          label: `Game ${gameIndex + 1} · ${team} bans`,
          planA: bansA || "No bans",
          planB: bansB || "No bans",
        });
      }
    }
  }

  for (const team of planA.teams) {
    for (const role of ROLES) {
      const poolA = planA.pools[team]?.[role];
      const poolB = planB.pools[team]?.[role];
      const championNames = new Set([
        ...(poolA?.champions.map((option) => option.champion) ?? []),
        ...(poolB?.champions.map((option) => option.champion) ?? []),
      ]);

      championNames.forEach((champion) => {
        const optionA = poolA?.champions.find((option) => option.champion === champion);
        const optionB = poolB?.champions.find((option) => option.champion === champion);
        const valueA = optionA ? `${formatConfidence(optionA.confidence)} · ${optionA.style}` : "Not in pool";
        const valueB = optionB ? `${formatConfidence(optionB.confidence)} · ${optionB.style}` : "Not in pool";
        if (valueA !== valueB) {
          differences.push({
            label: `${team} ${role} · ${champion}`,
            planA: valueA,
            planB: valueB,
          });
        }
      });
    }
  }

  return differences;
}

function StatusPill({ viable, label }: { viable: boolean | null; label?: string }) {
  if (viable === null) {
    return <span className="status-pill pending"><CircleDot size={13} /> Pending</span>;
  }
  return (
    <span className={`status-pill ${viable ? "good" : "bad"}`}>
      {viable ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
      {label ?? (viable ? "Viable" : "Blocked")}
    </span>
  );
}

function SectionHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-header">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

function BranchComparison({
  plans,
  evaluation,
  histories,
  differences,
  onDuplicate,
}: {
  plans: PlanState;
  evaluation: EvaluateResponse | null;
  histories: HistoryState;
  differences: Difference[];
  onDuplicate: () => void;
}) {
  return (
    <section className="panel comparison-panel">
      <SectionHeader
        eyebrow="Branch comparison"
        title="Make the branch choice visible"
        description="Change a pick or pool setting, then explain the Game 4 or Game 5 outcome in one sentence."
        action={
          <button className="button primary" type="button" onClick={onDuplicate}>
            <Copy size={16} /> Duplicate Plan A to Plan B
          </button>
        }
      />

      <div className="verdict" role="status"><strong>Verdict · </strong>{evaluation ? verdict(evaluation) : "Awaiting rules engine results…"}</div>
      <div className="branch-grid">
        {(["plan_a", "plan_b"] as BranchKey[]).map((branch) => {
          const branchEvaluation = getBranchEvaluation(evaluation, branch);
          return (
            <article className={`branch-card ${branch}`} key={branch}>
              <div className="branch-card-header">
                <div className="branch-title-row">
                  <span className={`plan-mark ${branch}`}>{branch === "plan_a" ? "A" : "B"}</span>
                  <div>
                    <h3>{BRANCH_LABELS[branch]}</h3>
                    <span>{BRANCH_SUBTITLES[branch]}</span>
                  </div>
                </div>
                <GitCompareArrows size={18} className="muted-icon" />
              </div>

              <div className="branch-outcomes">
                {(["4", "5"] as const).map((game) => {
                  const gameResult = branchEvaluation?.games[game];
                  const viable = gameResult
                    ? Object.values(gameResult.teams).every((teamResult) => teamResult.viable)
                    : null;
                  return (
                    <div className="outcome-chip" key={game}>
                      <span>Game {game}</span>
                      <StatusPill viable={viable} />
                    </div>
                  );
                })}
              </div>

              {branchEvaluation?.first_blocking_location && <div className="chain">
                <strong>Blocker chain</strong>
                {chain(plans[branch], branchEvaluation).map((step, i) => <span key={i}>{i > 0 && " → "}{step}</span>)}
              </div>}
              <div className="history-strip">
                <div className="history-strip-label"><History size={14} /> Branch history</div>
                {histories[branch].length === 0 ? (
                  <span className="muted-copy">No edits yet</span>
                ) : (
                  <div className="history-items">
                    {histories[branch].slice(-2).map((item) => (
                      <div className="history-item" key={item.id}>
                        <strong>{item.title}</strong>
                        <span>{item.detail}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <div className="difference-section">
        <div className="difference-heading">
          <div>
            <div className="eyebrow">Changed inputs</div>
            <h3>{differences.length === 0 ? "Branches are identical" : `${differences.length} branch difference${differences.length === 1 ? "" : "s"}`}</h3>
          </div>
          {differences.length > 0 && <span className="diff-legend"><span /> Both values are highlighted</span>}
        </div>
        {differences.length === 0 ? (
          <div className="empty-diff"><Swords size={16} /> Duplicate Plan A, then edit a pick or pool field to create a what-if branch.</div>
        ) : (
          <div className="diff-list">
            {differences.slice(0, 12).map((difference) => (
              <div className="diff-row" key={`${difference.label}-${difference.planA}-${difference.planB}`}>
                <span className="diff-label">{difference.label}</span>
                <span className="diff-value plan-a-value"><b>A</b>{difference.planA}</span>
                <span className="diff-arrow">→</span>
                <span className="diff-value plan-b-value"><b>B</b>{difference.planB}</span>
              </div>
            ))}
            {differences.length > 12 && <div className="more-diffs">+ {differences.length - 12} more differences below in the editors</div>}
          </div>
        )}
      </div>
    </section>
  );
}

function ViabilityTeam({
  team,
  result,
}: {
  team: string;
  result: ViabilityTeamResult;
}) {
  const exhaustedPools = ROLES.filter((role) => (result.options[role] ?? []).length === 0);
  const assignments = ROLES.map((role) => result.assignments[role] ? `${role}: ${result.assignments[role]}` : null).filter(Boolean);

  return (
    <div className={`viability-team ${result.viable ? "viable" : "blocked"}`}>
      <div className="viability-team-topline">
        <div>
          <span className="team-label">{team}</span>
          <h4>{result.viable ? "Five distinct legal options remain" : "Needs a draft adjustment"}</h4>
        </div>
        <StatusPill viable={result.viable} />
      </div>

      {!result.viable && result.first_blocking_reason && !result.role_conflict && (
        <p className="blocking-reason"><AlertTriangle size={14} /> {result.first_blocking_reason}</p>
      )}
      {result.role_conflict && (
        <p className="role-conflict"><Swords size={14} /> {result.role_conflict}</p>
      )}
      {exhaustedPools.length > 0 && (
        <p className="exhausted-pools"><Ban size={14} /> Exhausted pools: {exhaustedPools.join(", ")}</p>
      )}
      {result.viable && assignments.length > 0 && (
        <div className="assignment-list">
          {assignments.map((assignment) => <span key={assignment}>{assignment}</span>)}
        </div>
      )}
      {!result.viable && exhaustedPools.length === 0 && !result.role_conflict && (
        <p className="muted-copy">The first blocker above came directly from the rules engine.</p>
      )}
    </div>
  );
}

function ViabilityPanel({
  branch,
  series,
  evaluation,
}: {
  branch: BranchKey;
  series: SeriesState;
  evaluation: BranchEvaluation | null;
}) {
  return (
    <section className={`panel viability-panel ${branch}`}>
      <div className="viability-panel-heading">
        <div>
          <div className="eyebrow">{BRANCH_LABELS[branch]} · derived by FastAPI</div>
          <h3>Game 4 &amp; Game 5 viability</h3>
          <p>First blockers, role conflicts, and exhausted pools are surfaced in plain English.</p>
        </div>
        {evaluation?.first_blocking_location && (
          <div className="first-blocker">
            <span>First blocking point</span>
            <strong>Game {evaluation.first_blocking_location.game} · {evaluation.first_blocking_location.team}</strong>
            <small>{evaluation.first_blocking_location.reason?.startsWith("Role conflict:") ? "Role conflict details are shown below." : evaluation.first_blocking_location.reason}</small>
          </div>
        )}
      </div>

      <div className="viability-games">
        {(["4", "5"] as const).map((game) => {
          const gameResult = evaluation?.games[game];
          return (
            <article className="viability-game" key={game}>
              <div className="viability-game-header">
                <div>
                  <span className="game-kicker">GAME {game}</span>
                  <h4>{gameResult ? "Can both teams still draft five roles?" : "Waiting for evaluation"}</h4>
                </div>
                {gameResult && (
                  <span className="fearless-count"><Shield size={14} /> {gameResult.fearless_blocks.length} Fearless lock{gameResult.fearless_blocks.length === 1 ? "" : "s"}</span>
                )}
              </div>
              <div className="viability-teams">
                {series.teams.map((team) => {
                  const teamResult = gameResult?.teams[team];
                  return teamResult ? (
                    <ViabilityTeam key={team} team={team} result={teamResult} />
                  ) : (
                    <div className="viability-team pending-team" key={team}><LoaderCircle className="spin" size={16} /> Waiting for server evaluation…</div>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function DraftBoard({
  focus, setFocus, evaluation,
  branch,
  series,
  notices,
  onPickChange,
  onAddBan,
  onRemoveBan,
}: {
  focus: number;
  setFocus: (game: number) => void;
  evaluation: BranchEvaluation | null;
  branch: BranchKey;
  series: SeriesState;
  notices: Record<string, PickNotice>;
  onPickChange: (gameNumber: number, team: string, role: Role, champion: string) => void;
  onAddBan: (gameNumber: number, team: string, champion: string) => void;
  onRemoveBan: (gameNumber: number, team: string, champion: string) => void;
}) {
  const [banSelections, setBanSelections] = useState<Record<string, string>>({});

  return (
    <>
    <div className="tools">
      <strong>Focus Compare: Game 1{focus !== 1 && ` ↔ Game ${focus}`}</strong>
      {series.games.map((_, index) => {
        const n = index + 1;
        const late = n === 4 || n === 5 ? evaluation?.games[n] : null;
        const messages = Object.entries(notices).filter(([key]) => key.startsWith(`${branch}-${n}-`));
        const state = !evaluation || messages.some(([, item]) => item.tone === "error") ? "pending"
          : late ? status(late) : messages.some(([, item]) => item.tone === "blocked") ? "blocked" : "legal";
        return <button className="button game-pill" key={n} aria-pressed={focus === n} onClick={() => setFocus(n)}>
          <span className={`dot ${state}`} />Game {n} · {state}
        </button>;
      })}
    </div>
    <p className="game-rule-note">Bans reset each game · picks lock Fearless-wide</p>
    <div className="draft-board">
      {series.games.slice(0, 5).map((game, gameIndex) => {
        const gameNumber = gameIndex + 1;
        if (gameNumber !== 1 && gameNumber !== focus) return null;
        return (
          <article className="game-card" key={gameNumber}>
            <div className="game-card-heading">
              <h3>Game {gameNumber}</h3>
            </div>

            <div className="draft-table" role="table" aria-label={`Game ${gameNumber} draft picks`}>
              <div className="draft-table-row draft-table-head" role="row">
                <span role="columnheader">Role</span>
                {series.teams.map((team) => <span role="columnheader" key={team}>{team}</span>)}
              </div>
              {ROLES.map((role) => (
                <div className="draft-table-row" role="row" key={role}>
                  <span className="role-cell" role="rowheader">{role}</span>
                  {series.teams.map((team) => {
                    const noticeKey = `${branch}-${gameNumber}-${team}-${role}`;
                    const notice = notices[noticeKey];
                    const pool = series.pools[team]?.[role];
                    const currentPick = readPick(series, gameIndex, team, role);
                    return (
                      <div className="pick-cell" key={team} data-team={team}>
                        <select
                          value={currentPick}
                          aria-label={`${BRANCH_LABELS[branch]} Game ${gameNumber} ${team} ${role} pick`}
                          onChange={(event) => onPickChange(gameNumber, team, role, event.target.value)}
                        >
                          <option value="">Select champion...</option>
                          {pool?.champions.map((option) => (
                            <option value={option.champion} key={option.champion}>{option.champion}</option>
                          ))}
                        </select>
                        {notice && (
                          <span className={`pick-notice ${notice.tone}`}>
                            {notice.tone === "allowed" ? <Check size={12} /> : <AlertTriangle size={12} />}
                            {notice.message}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="ban-editor">
              <div className="ban-editor-heading"><Ban size={15} /> Bans in Game {gameNumber}</div>
              <div className="ban-groups">
                {series.teams.map((team) => {
                  const key = `${gameNumber}-${team}`;
                  const bans = readBans(series, gameIndex, team);
                  const championOptions = allChampionsForTeam(series, team).filter((champion) => !bans.includes(champion));
                  return (
                    <div className="ban-group" key={team}>
                      <div className="ban-group-label"><span>{team}</span><small>{bans.length} ban{bans.length === 1 ? "" : "s"} active</small></div>
                      <div className="ban-chips">
                        {bans.map((champion) => (
                          <button className="ban-chip" type="button" key={champion} onClick={() => onRemoveBan(gameNumber, team, champion)} title={`Remove ${champion} ban`}>
                            {champion}<X size={12} />
                          </button>
                        ))}
                        <select
                          className="ban-select"
                          value={banSelections[key] ?? ""}
                          aria-label={`Add ${team} ban for Game ${gameNumber}`}
                          onChange={(event) => {
                            const champion = event.target.value;
                            setBanSelections((current) => ({ ...current, [key]: "" }));
                            onAddBan(gameNumber, team, champion);
                          }}
                        >
                          <option value="">Select champion to ban...</option>
                          {championOptions.map((champion) => <option value={champion} key={champion}>{champion}</option>)}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </article>
        );
      })}
    </div>
    </>
  );
}

function PoolChampionRow({
  branch,
  team,
  role,
  option,
  score,
  onConfidenceChange,
  onConfidenceCommit,
  onStyleChange,
  onStyleCommit,
}: {
  branch: BranchKey;
  team: string;
  role: Role;
  option: ChampionOption;
  score: number | null;
  onConfidenceChange: (value: number) => void;
  onConfidenceCommit: () => void;
  onStyleChange: (value: string) => void;
  onStyleCommit: () => void;
}) {
  return (
    <div className="pool-champion-row">
      <div className="champion-row-topline">
        <span className="champion-name">{option.champion}</span>
        <span className="score-label">{score === null ? "—" : `${formatScore(score)} derived score`}</span>
      </div>
      <div className="pool-control-grid">
        <label>
          <span>Confidence <b>{formatConfidence(option.confidence)}</b></span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={option.confidence}
            aria-label={`${branch} ${team} ${role} ${option.champion} confidence`}
            onChange={(event) => onConfidenceChange(Number(event.target.value))}
            onBlur={onConfidenceCommit}
          />
        </label>
        <label>
          <span>Style tag</span>
          <input
            type="text"
            value={option.style}
            aria-label={`${branch} ${team} ${role} ${option.champion} style tag`}
            onChange={(event) => onStyleChange(event.target.value)}
            onBlur={onStyleCommit}
          />
        </label>
      </div>
      <div className="score-track" aria-hidden="true">
        <span style={{ width: score === null ? "0%" : `${score}%` }} />
      </div>
    </div>
  );
}

function PoolEditor({
  branch,
  series,
  evaluation,
  onConfidenceChange,
  onConfidenceCommit,
  onStyleChange,
  onStyleCommit,
}: {
  branch: BranchKey;
  series: SeriesState;
  evaluation: BranchEvaluation | null;
  onConfidenceChange: (team: string, role: Role, champion: string, value: number) => void;
  onConfidenceCommit: (team: string, role: Role, champion: string) => void;
  onStyleChange: (team: string, role: Role, champion: string, value: string) => void;
  onStyleCommit: (team: string, role: Role, champion: string) => void;
}) {
  const [activeTeam, setActiveTeam] = useState(series.teams[0]);

  return (
    <div className="pool-editor-grid">
      <div className="pool-team-tabs" role="tablist" aria-label="Player pool team">
        {series.teams.map((team) => (
          <button
            id={`pool-tab-${team.toLowerCase()}`}
            key={team}
            type="button"
            role="tab"
            aria-selected={activeTeam === team}
            aria-controls="active-player-pools"
            onClick={() => setActiveTeam(team)}
          >
            {team}
          </button>
        ))}
      </div>
      <article
        className="pool-team-card"
        id="active-player-pools"
        role="tabpanel"
        aria-labelledby={`pool-tab-${activeTeam.toLowerCase()}`}
      >
        <div className="pool-team-heading">
          <div>
            <span className="eyebrow">{activeTeam}</span>
            <h3>Player champion pools</h3>
          </div>
          <Activity size={18} className="muted-icon" />
        </div>
        <div className="role-pool-list">
          {ROLES.map((role) => {
            const pool = series.pools[activeTeam]?.[role];
            const scoreOptions = evaluation?.pool_scores[activeTeam]?.[role] ?? [];
            return (
              <div className="role-pool" key={role}>
                <div className="role-pool-heading">
                  <div><span className="role-dot" /> <strong>{role}</strong></div>
                  <span>{pool?.player ?? "No player configured"}</span>
                </div>
                {pool?.champions.length ? pool.champions.map((option) => (
                  <PoolChampionRow
                    key={option.champion}
                    branch={branch}
                    team={activeTeam}
                    role={role}
                    option={option}
                    score={scoreOptions.find((scoreOption) => scoreOption.champion === option.champion)?.score ?? null}
                    onConfidenceChange={(value) => onConfidenceChange(activeTeam, role, option.champion, value)}
                    onConfidenceCommit={() => onConfidenceCommit(activeTeam, role, option.champion)}
                    onStyleChange={(value) => onStyleChange(activeTeam, role, option.champion, value)}
                    onStyleCommit={() => onStyleCommit(activeTeam, role, option.champion)}
                  />
                )) : (
                  <div className="empty-pool">No champions configured for this role.</div>
                )}
              </div>
            );
          })}
        </div>
      </article>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="state-card loading-state">
      <LoaderCircle className="spin" size={24} />
      <div><h2>Loading synthetic Bo5</h2><p>Fetching the sample series from the FastAPI rules engine…</p></div>
    </div>
  );
}

function OfflineState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="state-card offline-state">
      <ServerOff size={28} />
      <div><h2>SeriesForge API is offline</h2><p>{message}</p></div>
      <button className="button secondary" type="button" onClick={onRetry}><RefreshCw size={15} /> Retry connection</button>
    </div>
  );
}

function App() {
  const [sample, setSample] = useState<SeriesState | null>(null);
  const [plans, setPlans] = useState<PlanState | null>(null);
  const [evaluation, setEvaluation] = useState<EvaluateResponse | null>(null);
  const [histories, setHistories] = useState<HistoryState>({ plan_a: [], plan_b: [] });
  const [activeBranch, setActiveBranch] = useState<BranchKey>("plan_a");
  const [pickNotices, setPickNotices] = useState<Record<string, PickNotice>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [evaluationError, setEvaluationError] = useState<string | null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const evaluationRequest = useRef(0);
  const [focus, setFocus] = useState(4);
  const [memoError, setMemoError] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const generation = useRef(0);

  function replacePlans(next: PlanState, title: string, game = 4) {
    generation.current++;
    setMemoError(false);
    setFocus(game);
    setActiveBranch("plan_a");
    setPickNotices({});
    setPlans(next);
    setHistories({ plan_a: [makeHistory(title, "Plan A")], plan_b: [makeHistory(title, "Plan B")] });
  }

  const runEvaluation = useCallback(async (nextPlans: PlanState) => {
    const requestId = evaluationRequest.current + 1;
    evaluationRequest.current = requestId;
    setIsEvaluating(true);
    setEvaluationError(null);
    try {
      const response = await evaluatePlans(nextPlans.plan_a, nextPlans.plan_b);
      if (evaluationRequest.current === requestId) setEvaluation(response);
    } catch (error) {
      if (evaluationRequest.current === requestId) {
        setEvaluationError(error instanceof Error ? error.message : "Evaluation failed.");
      }
    } finally {
      if (evaluationRequest.current === requestId) setIsEvaluating(false);
    }
  }, []);

  const loadSample = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setEvaluation(null);
    try {
      const loaded = await getSample();
      const nextPlans: PlanState = {
        plan_a: cloneSeries(loaded),
        plan_b: cloneSeries(loaded),
      };
      setSample(loaded);
      setPlans(nextPlans);
      setHistories({
        plan_a: [makeHistory("Sample loaded", "Synthetic Bo5 from /api/sample")],
        plan_b: [makeHistory("Sample loaded", "Synthetic Bo5 from /api/sample")],
      });
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load the sample series.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSample();
  }, [loadSample]);

  useEffect(() => {
    if (!plans || loading) return;
    evaluationRequest.current++;
    setEvaluation(null);
    setEvaluationError(null);
    setIsEvaluating(true);
    const timer = window.setTimeout(() => void runEvaluation(plans), 400);
    return () => window.clearTimeout(timer);
  }, [plans, loading, runEvaluation]);

  useEffect(() => {
    if (!plans) return;
    let cancelled = false;
    const series = plans[activeBranch];
    series.games.forEach((game, index) => {
      for (const [team, picks] of Object.entries(game.picks)) {
        for (const [role, champion] of Object.entries(picks)) {
          const key = `${activeBranch}-${index + 1}-${team}-${role}`;
          validatePick({ series, game_number: index + 1, team, role, champion }).then(result => {
            if (!cancelled) setPickNotices(current => ({ ...current, [key]: { tone: result.allowed ? "allowed" : "blocked", message: result.explanation } }));
          }).catch(error => {
            if (!cancelled) setPickNotices(current => ({ ...current, [key]: { tone: "error", message: error.message } }));
          });
        }
      }
    });
    return () => { cancelled = true; };
  }, [plans, activeBranch]);

  const differences = useMemo(
    () => (plans ? collectDifferences(plans.plan_a, plans.plan_b) : []),
    [plans],
  );

  const appendHistory = useCallback((branch: BranchKey, title: string, detail: string) => {
    setHistories((current) => ({
      ...current,
      [branch]: [...current[branch], makeHistory(title, detail)],
    }));
  }, []);

  const updatePlan = useCallback((branch: BranchKey, update: (next: SeriesState) => void) => {
    setPlans((current) => {
      if (!current) return current;
      const next = cloneSeries(current[branch]);
      update(next);
      return { ...current, [branch]: next };
    });
  }, []);

  const handlePickChange = useCallback(async (gameNumber: number, team: string, role: Role, champion: string) => {
    if (!plans) return;
    const branch = activeBranch;
    const noticeKey = `${branch}-${gameNumber}-${team}-${role}`;
    const request = generation.current;

    if (!champion) {
      updatePlan(branch, (next) => {
        const game = next.games[gameNumber - 1];
        const teamPicks = { ...(game.picks[team] ?? {}) };
        delete teamPicks[role];
        next.games[gameNumber - 1] = { ...game, picks: { ...game.picks, [team]: teamPicks } };
      });
      setPickNotices((current) => ({ ...current, [noticeKey]: { tone: "allowed", message: "Pick cleared." } }));
      appendHistory(branch, "Pick cleared", `Game ${gameNumber} · ${team} ${role}`);
      return;
    }

    setPickNotices((current) => ({ ...current, [noticeKey]: { tone: "error", message: "Checking with rules engine…" } }));
    try {
      const result = await validatePick({
        series: plans[branch],
        game_number: gameNumber,
        team,
        role,
        champion,
      });
      if (request !== generation.current) return;
      setPickNotices((current) => ({
        ...current,
        [noticeKey]: { tone: result.allowed ? "allowed" : "blocked", message: result.explanation },
      }));
      if (result.allowed) {
        updatePlan(branch, (next) => {
          const game = next.games[gameNumber - 1];
          const teamPicks = { ...(game.picks[team] ?? {}), [role]: champion };
          next.games[gameNumber - 1] = { ...game, picks: { ...game.picks, [team]: teamPicks } };
        });
        appendHistory(branch, "Pick changed", `Game ${gameNumber} · ${team} ${role} → ${champion}`);
      }
    } catch (error) {
      if (request !== generation.current) return;
      setPickNotices((current) => ({
        ...current,
        [noticeKey]: { tone: "error", message: error instanceof Error ? error.message : "Validation failed." },
      }));
    }
  }, [activeBranch, appendHistory, plans, updatePlan]);

  const handleAddBan = useCallback((gameNumber: number, team: string, champion: string) => {
    if (!plans || !champion) return;
    if (readBans(plans[activeBranch], gameNumber - 1, team).includes(champion)) return;
    updatePlan(activeBranch, (next) => {
      const game = next.games[gameNumber - 1];
      const bans = [...(game.bans[team] ?? []), champion];
      next.games[gameNumber - 1] = { ...game, bans: { ...game.bans, [team]: bans } };
    });
    appendHistory(activeBranch, "Ban added", `Game ${gameNumber} · ${team} → ${champion}`);
  }, [activeBranch, appendHistory, plans, updatePlan]);

  const handleRemoveBan = useCallback((gameNumber: number, team: string, champion: string) => {
    updatePlan(activeBranch, (next) => {
      const game = next.games[gameNumber - 1];
      const bans = (game.bans[team] ?? []).filter((item) => item !== champion);
      next.games[gameNumber - 1] = { ...game, bans: { ...game.bans, [team]: bans } };
    });
    appendHistory(activeBranch, "Ban removed", `Game ${gameNumber} · ${team} → ${champion}`);
  }, [activeBranch, appendHistory, updatePlan]);

  const handleDuplicate = useCallback(() => {
    if (!plans) return;
    const duplicate = cloneSeries(plans.plan_a);
    generation.current++;
    setPickNotices({});
    setPlans({ plan_a: cloneSeries(plans.plan_a), plan_b: duplicate });
    appendHistory("plan_b", "Plan A duplicated", "Plan B now matches the current Plan A snapshot");
  }, [appendHistory, plans]);

  const handleConfidenceChange = useCallback((team: string, role: Role, champion: string, value: number) => {
    updatePlan(activeBranch, (next) => {
      const option = next.pools[team]?.[role]?.champions.find((item) => item.champion === champion);
      if (option) option.confidence = value;
    });
  }, [activeBranch, updatePlan]);

  const handleStyleChange = useCallback((team: string, role: Role, champion: string, value: string) => {
    updatePlan(activeBranch, (next) => {
      const option = next.pools[team]?.[role]?.champions.find((item) => item.champion === champion);
      if (option) option.style = value;
    });
  }, [activeBranch, updatePlan]);

  const handleConfidenceCommit = useCallback((team: string, role: Role, champion: string) => {
    const option = plans?.[activeBranch].pools[team]?.[role]?.champions.find((item) => item.champion === champion);
    if (option) appendHistory(activeBranch, "Confidence edited", `${team} ${role} · ${champion} → ${formatConfidence(option.confidence)}`);
  }, [activeBranch, appendHistory, plans]);

  const handleStyleCommit = useCallback((team: string, role: Role, champion: string) => {
    const option = plans?.[activeBranch].pools[team]?.[role]?.champions.find((item) => item.champion === champion);
    if (option) appendHistory(activeBranch, "Style tag edited", `${team} ${role} · ${champion} → ${option.style || "blank"}`);
  }, [activeBranch, appendHistory, plans]);

  if (loading) {
    return <AppFrame><LoadingState /></AppFrame>;
  }

  if (loadError || !sample || !plans) {
    return <AppFrame><OfflineState message={loadError ?? "The sample series could not be loaded."} onRetry={() => void loadSample()} /></AppFrame>;
  }

  const activeEvaluation = getBranchEvaluation(evaluation, activeBranch);

  return (
    <AppFrame online={!evaluationError} synthetic={sample.synthetic} isEvaluating={isEvaluating}>
      <div className="dashboard-intro">
        <div>
          <div className="eyebrow"><Sparkles size={14} /> Synthetic Bo5 · no external GRID files</div>
          <h1>Fearless draft lab</h1>
          <p>Test one draft decision at a time. The server validates every pick and explains whether Game 4 or Game 5 still has a legal path.</p>
        </div>
        <div className="intro-fact"><Shield size={20} /><span><b>Fearless-wide locks</b><br />Earlier picks are unavailable to both teams.</span></div>
      </div>

      <div className="tools">
        <button className="button primary" onClick={() => replacePlans(preset(sample, "engage"), "Early Engage Gamble")}>Demo: Early Engage Gamble</button>
        <button className="button" onClick={() => replacePlans(preset(sample, "ban"), "Non-Carrying Ban", 2)}>Demo: Non-Carrying Ban</button>
        <button className="button" onClick={() => replacePlans(preset(sample, "flex"), "Demo: Flex-Pick Conflict")}>Demo: Flex-Pick Conflict</button>
        <button className="button secondary" onClick={() => replacePlans(preset(sample, "reset"), "Sample reset")}>Reset Sample</button>
        <button className="button" onClick={() => download("json", JSON.stringify({ version: 1, ...plans, evaluation }, null, 2))}>Export memo (.json)</button>
        <button className="button" onClick={() => fileInput.current?.click()}>Import memo</button>
        <input hidden type="file" accept=".json" ref={fileInput} onChange={async event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          try { replacePlans(readMemo(await file.text(), sample), "Memo imported"); }
          catch { setMemoError(true); }
        }} />
        <button className="text-button" disabled={!evaluation} onClick={() => evaluation && download("md", [
          "# SeriesForge decision memo", verdict(evaluation),
          ...(["plan_a", "plan_b"] as const).map(key => `## ${BRANCH_LABELS[key]}\n\n${chain(plans[key], evaluation[key]).join(" → ") || "Both games viable."}`),
          "## Changes (A → B)", differences.map(d => `- ${d.label}: ${d.planA} → ${d.planB}`).join("\n") || "No changes.",
        ].join("\n\n"))}>Download summary (.md)</button>
      </div>
      {memoError && <p role="alert" className="inline-alert error">Invalid memo. Choose a SeriesForge JSON export for this sample.</p>}
      <BranchComparison
        plans={plans}
        evaluation={evaluation}
        histories={histories}
        differences={differences}
        onDuplicate={handleDuplicate}
      />

      <div className="viability-grid">
        {(["plan_a", "plan_b"] as BranchKey[]).map((branch) => (
          <ViabilityPanel key={branch} branch={branch} series={plans[branch]} evaluation={getBranchEvaluation(evaluation, branch)} />
        ))}
      </div>

      {evaluationError && (
        <div className="inline-alert error"><AlertTriangle size={17} /><span><b>Evaluation unavailable.</b> {evaluationError}</span><button type="button" className="text-button" onClick={() => void runEvaluation(plans)}>Retry</button></div>
      )}

      <section className="panel editor-panel">
        <SectionHeader
          eyebrow="Draft editor"
          title="Change a pick and get an immediate explanation"
          description="Choose a branch, assign picks across all five roles, and add game-local bans. Every non-empty pick is checked by POST /api/validate-pick."
          action={
            <div className="branch-toggle" role="tablist" aria-label="Active draft branch">
              {(["plan_a", "plan_b"] as BranchKey[]).map((branch) => (
                <button key={branch} type="button" role="tab" aria-selected={activeBranch === branch} onClick={() => setActiveBranch(branch)}>
                  <span className={`toggle-dot ${branch}`} /> {BRANCH_LABELS[branch]}
                </button>
              ))}
            </div>
          }
        />
        <div className="active-branch-banner">
          <div><span>Editing</span><strong>{BRANCH_LABELS[activeBranch]}</strong><small>{BRANCH_SUBTITLES[activeBranch]} · {histories[activeBranch].length} history event{histories[activeBranch].length === 1 ? "" : "s"} retained</small></div>
          <div className="server-eval-label"><Activity size={15} /> {evaluationError ? "Evaluation unavailable" : isEvaluating ? "Evaluating latest branch state…" : "Scores synced with rules engine"}</div>
        </div>
        <DraftBoard
          focus={focus} setFocus={setFocus} evaluation={activeEvaluation}
          branch={activeBranch}
          series={plans[activeBranch]}
          notices={pickNotices}
          onPickChange={(game, team, role, champion) => void handlePickChange(game, team, role, champion)}
          onAddBan={handleAddBan}
          onRemoveBan={handleRemoveBan}
        />
      </section>

      <section className="panel pool-panel">
        <SectionHeader
          eyebrow="Player pools"
          title={`Tune ${BRANCH_LABELS[activeBranch]} confidence and style`}
          description="Confidence edits trigger POST /api/evaluate. The derived score beside each champion is returned by the backend; pool and draft history stay in this branch."
          action={<span className="backend-badge"><Activity size={14} /> Derived scores · server-owned</span>}
        />
        <PoolEditor
          branch={activeBranch}
          series={plans[activeBranch]}
          evaluation={activeEvaluation}
          onConfidenceChange={handleConfidenceChange}
          onConfidenceCommit={handleConfidenceCommit}
          onStyleChange={handleStyleChange}
          onStyleCommit={handleStyleCommit}
        />
      </section>

      <footer className="app-footer"><span>SeriesForge</span><span>FastAPI rules engine · synthetic sample · five roles · two independent branches</span></footer>
    </AppFrame>
  );
}

function AppFrame({
  children,
  online = false,
  synthetic = false,
  isEvaluating = false,
}: {
  children: ReactNode;
  online?: boolean;
  synthetic?: boolean;
  isEvaluating?: boolean;
}) {
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup"><div className="brand-mark"><Swords size={18} /></div><div><span className="brand-name">SERIESFORGE</span><span className="brand-subtitle">DRAFT OPERATIONS</span></div></div>
        <div className="topbar-status">
          {synthetic && <span className="topbar-tag">SYNTHETIC BO5</span>}
          {isEvaluating && <span className="syncing"><LoaderCircle className="spin" size={13} /> syncing</span>}
          <span className={`api-status ${online ? "online" : "offline"}`}><span /> {online ? "API connected" : "API connection required"}</span>
        </div>
      </header>
      <main className="main-content">{children}</main>
    </div>
  );
}

export default App;
