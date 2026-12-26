import assert from "node:assert/strict";
import { preset, readMemo, status, chain } from "./src/scenarios.ts";

const api = `${(process.env.API_BASE_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "")}/api/`;
const sample = await (await fetch(api + "sample")).json();
async function post(path, data) {
  const response = await fetch(api + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  assert.ok(response.ok);
  return response.json();
}
const team = sample.teams[0];
const champion = sample.pools[team].Support.champions.find(c => c.style === "engage").champion;
for (const mode of ["engage", "ban", "reset", "flex"]) {
  const plans = preset(sample, mode);
  assert.deepEqual(readMemo(JSON.stringify({ version: 1, ...plans }), sample), plans);
  const result = await post("evaluate", plans);
  if (mode === "flex") {
    assert.equal(plans.plan_a.games[0].picks[team].Top, "Ironbark");
    assert.equal(plans.plan_a.games[0].picks[team].Jungle, "Mossrunner");
    assert.deepEqual(plans.plan_a.games[3].bans[team], ["Cloudstep", "Glasswing"]);
    assert.deepEqual(plans.plan_b.games[3].bans[team], ["Cloudstep"]);
    for (const key of ["plan_a", "plan_b"]) {
      const series = plans[key];
      for (const [role, name] of Object.entries(series.games[0].picks[team])) {
        const check = await post("validate-pick", { series, game_number: 1, team, role, champion: name });
        assert.equal(check.allowed, true);
      }
    }
    const conflict = result.plan_a.games["4"].teams[team];
    assert.equal(status(result.plan_a.games["4"]), "conflict");
    assert.equal(status(result.plan_b.games["4"]), "legal");
    assert.equal(conflict.options.Top[0], "Aegis Warden");
    assert.deepEqual(conflict.options.Top, ["Aegis Warden"]);
    assert.deepEqual(conflict.options.Jungle, ["Aegis Warden"]);
    assert.match(conflict.role_conflict, /Top, Jungle need 2 distinct champions, but only 1 champion remains/);
    assert.deepEqual(conflict.assignments, {});
    assert.match(chain(plans.plan_a, result.plan_a).join(" "), /Game 1 pick: Ironbark.*Game 1 pick: Mossrunner.*Game 4 ban: Cloudstep.*Game 4 ban: Glasswing.*Role conflict/);
    assert.equal(status(result.plan_a.games["5"]), "legal");
    assert.equal(status(result.plan_b.games["5"]), "legal");
    const oldSample = structuredClone(sample);
    oldSample.pools[team].Top.champions = oldSample.pools[team].Top.champions.filter(c => c.champion !== "Aegis Warden");
    const oldMemo = { version: 1, ...preset(oldSample, "reset") };
    const restored = readMemo(JSON.stringify(oldMemo), sample);
    assert.ok(restored.plan_a.pools[team].Top.champions.some(c => c.champion === "Aegis Warden"));
    console.log(mode, "passed");
    continue;
  }
  for (const key of ["plan_a", "plan_b"]) {
    const series = plans[key];
    const check = async (game_number, name = champion) => (await post("validate-pick", {
      series, game_number, team, role: "Support", champion: name,
    })).allowed;
    const blocked = mode === "engage" && key === "plan_a";
    for (const n of [4, 5]) {
      assert.equal(status(result[key].games[n]), blocked ? "blocked" : "legal");
      if (mode === "engage") assert.equal(await check(n), !blocked);
    }
    if (blocked) assert.match(chain(series, result[key]).join(" "), /Game 1 pick: Tidecaller.*Support exhausted.*Game 4/);
    if (mode === "engage") assert.ok(await check(1, series.games[0].picks[team].Support));
    if (mode === "reset") assert.deepEqual(series, sample);
    if (mode === "ban") assert.equal(series.games[1].picks[team].Support, champion);
    assert.equal(await check(1), !(mode === "ban" && key === "plan_a"));
    assert.equal(await check(2), !blocked);
  }
  console.log(mode, "passed");
}
assert.throws(() => readMemo('{"version":1}', sample));