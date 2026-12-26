import assert from "node:assert/strict";
import { preset, readMemo, status, chain } from "./src/scenarios.ts";

const api = "http://127.0.0.1:8000/api/";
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
for (const mode of ["engage", "ban", "reset"]) {
  const plans = preset(sample, mode);
  assert.deepEqual(readMemo(JSON.stringify({ version: 1, ...plans }), sample), plans);
  const result = await post("evaluate", plans);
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