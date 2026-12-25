# SeriesForge Fearless Draft Rules (Initial)

This engine uses wholly synthetic pools and state. It does not read GRID files or other external data.

## Viability rules

- A series contains five games and both teams' picks and bans are recorded separately for each game.
- A champion picked in any earlier game is unavailable to both teams for the remainder of the series. A champion picked earlier in the current game is also unavailable to any other role or team in that game.
- Bans apply only to the game in which they are recorded. Earlier-game bans do not remove a champion from a later game's pool.
- A role can use only champions in that team's configured player pool that are legal for the game. A viable five-role plan must assign five distinct champions; overlapping pools do not allow one champion to fill two roles.
- Viability explanations report the first blocked role in Top, Jungle, Mid, Bot, Support order, or the first distinct-assignment conflict when every role has options but they cannot be assigned uniquely.
- Pick confidence is editable per plan. Its derived pick score is confidence multiplied by 100; changing it does not rewrite picks or branch history.

## Branch comparison

Plan A and Plan B each receive a deep copy of the input series before their selected pick is applied. Later pick or pool edits in one plan do not mutate the other plan or the source series.

## Demo question

If the engage jungler **Aegis Warden** is spent in Game 1, how does that Fearless lock change Northstar's Game 4 viability compared with saving it until Game 4? Compare the available Jungle options and check whether all five roles can still receive distinct legal champions; repeat the viability check for Game 5.