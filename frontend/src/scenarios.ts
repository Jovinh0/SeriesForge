import type { BranchEvaluation, BranchKey, EvaluateResponse, Role, SeriesState, ViabilityGameResult } from "./types";

export type Plans = Record<BranchKey, SeriesState>;

export function preset(sample: SeriesState, mode: "engage" | "ban" | "reset" | "flex"): Plans {
  const plan_a = structuredClone(sample);
  const plan_b = structuredClone(sample);
  const [team] = sample.teams;
  const pool = sample.pools[team].Support!.champions;
  const engage = pool.find(option => option.style === "engage")!.champion;
  const backup = pool.find(option => option.champion !== engage)!.champion;
  if (mode === "engage") {
    plan_a.games[0].picks[team] = { Support: engage };
    plan_b.games[0].picks[team] = { Support: backup };
    for (const plan of [plan_a, plan_b]) {
      for (const game of plan.games.slice(3)) game.bans[team] = [backup];
    }
  } else if (mode === "ban") {
    plan_a.games[0].bans[team] = [engage];
    for (const plan of [plan_a, plan_b]) plan.games[1].picks[team] = { Support: engage };
  } else if (mode === "flex") {
    for (const plan of [plan_a, plan_b]) {
      plan.games[0].picks[team] = { Top: "Ironbark", Jungle: "Mossrunner" };
      plan.games[3].bans[team] = ["Cloudstep"];
    }
    plan_a.games[3].bans[team].push("Glasswing");
  }
  return { plan_a, plan_b };
}

export function status(game: ViabilityGameResult) {
  const teams = Object.values(game.teams);
  if (teams.some(team => team.role_conflict)) return "conflict";
  return teams.every(team => team.viable) ? "legal" : "blocked";
}

export function verdict(result: EvaluateResponse) {
  return (["4", "5"] as const).map(game => {
    const a = status(result.plan_a.games[game]);
    const b = status(result.plan_b.games[game]);
    const describe = (value: string) => value === "conflict" ? "has a role conflict" : `is ${value}`;
    return `Game ${game} ${a === b ? `${describe(a)} in both plans` : `${describe(a)} in Plan A but ${describe(b)} in Plan B`}`;
  }).join(", and ") + ".";
}

export function chain(plan: SeriesState, result: BranchEvaluation) {
  const first = result.first_blocking_location;
  if (!first) return [];
  const { game, team, reason } = first;
  const record = result.games[game === 4 ? "4" : "5"];
  const teamResult = record.teams[team];
  const options = teamResult.options;
  const empty = (Object.keys(options) as Role[]).filter(role => !options[role].length);
  const overlapping = teamResult.role_conflict
    ? (Object.keys(options) as Role[]).filter(role =>
      (Object.keys(options) as Role[]).some(other => other !== role && options[role].some(name => options[other].includes(name))))
    : [];
  const affectedRoles = empty.length ? empty : overlapping;
  const affected = affectedRoles.flatMap(role => plan.pools[team][role]?.champions.map(c => c.champion) ?? []);
  const locks = record.fearless_blocks.filter(lock => affected.includes(lock.champion));
  const bans = (plan.games[game - 1].bans[team] ?? []).filter(name => affected.includes(name));
  return [
    [...locks.map(lock => `Game ${lock.picked_in_game} pick: ${lock.champion}`),
      ...bans.map(name => `Game ${game} ban: ${name}`)].join(" · ") || "Current draft",
    `${team}: ${empty.length ? `${empty.join(", ")} exhausted` : "roles compete for champions"}`,
    `Game ${game} first blocker: ${reason}`,
  ];
}

export function readMemo(text: string, sample: SeriesState): Plans {
  const data = JSON.parse(text);
  const invalid = (): never => { throw new Error("Invalid or incompatible SeriesForge memo."); };
  if (data.version !== 1) invalid();
  function restore(input: SeriesState) {
    const plan = structuredClone(sample);
    if (JSON.stringify(input.teams) !== JSON.stringify(sample.teams) || !Array.isArray(input.games) || input.games.length !== 5) invalid();
    for (const team of sample.teams) {
      for (const [role, pool] of Object.entries(plan.pools[team])) {
        const saved = input.pools[team][role as Role]!.champions;
        for (const option of pool.champions) {
          const value = saved.find(item => item.champion === option.champion);
          if (value) {
            if (!Number.isFinite(value.confidence) || value.confidence < 0 || value.confidence > 1 || typeof value.style !== "string") invalid();
            option.confidence = value.confidence;
            option.style = value.style;
          } else if (team !== sample.teams[0] || role !== "Top" || option.champion !== "Aegis Warden") {
            invalid();
          }
        }
      }
    }
    for (const game of input.games) {
      for (const group of [game.picks, game.bans]) {
        if (typeof group !== "object" || Array.isArray(group) || Object.keys(group).some(team => !sample.teams.includes(team))) invalid();
      }
      for (const [team, picks] of Object.entries(game.picks)) {
        if (typeof picks !== "object" || Array.isArray(picks)) invalid();
        for (const [role, name] of Object.entries(picks)) {
          if (!plan.pools[team][role as Role]?.champions.some(c => c.champion === name)) invalid();
        }
      }
      for (const [team, bans] of Object.entries(game.bans)) {
        const names = Object.values(plan.pools[team]).flatMap(pool => pool.champions.map(c => c.champion));
        if (!Array.isArray(bans) || bans.some(name => !names.includes(name))) invalid();
      }
    }
    plan.games = input.games;
    return plan;
  }
  return { plan_a: restore(data.plan_a), plan_b: restore(data.plan_b) };
}

export function download(extension: "md" | "json", content: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type: extension === "md" ? "text/markdown" : "application/json" }));
  link.download = `seriesforge-memo.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}