/** Build the six-team bracket from projected average regular-season finishes. */
export class ProjectedPlayoffBracket {
  static seeds(standings, chances = {}) {
    const currentOrder = new Map(standings.map((team, index) => [team, index]));
    return standings
      .filter(team => chances[team]?.place != null && Number.isFinite(Number(chances[team].place)))
      .sort((a, b) => Number(chances[a].place) - Number(chances[b].place)
        || currentOrder.get(a) - currentOrder.get(b))
      .map((team, index) => ({
        seed: index + 1,
        team,
        place: Number(chances[team].place),
      }));
  }

  static build(standings, chances = {}) {
    const seeds = this.seeds(standings, chances);
    if (standings.length !== 6 || seeds.length !== 6) return null;
    const seed = number => seeds[number - 1];
    return {
      seeds,
      firstRound: [
        { teams: [seed(4), seed(5)], advancesTo: 1 },
        { teams: [seed(3), seed(6)], advancesTo: 2 },
      ],
      semifinals: [
        { team: seed(1), opponent: "Winner of #4 vs #5" },
        { team: seed(2), opponent: "Winner of #3 vs #6" },
      ],
    };
  }
}
