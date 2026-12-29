# Fantasy Report

The language of one ESPN fantasy basketball league, scored head-to-head in 9 categories, and of the members-only website that reports on it. The data update, the website and the login service all share these terms.

## Language

### League and people

**League**:
The group of **Fantasy Teams** that play each other for one season.

**Fantasy Team**:
A competitor in the **League**, identified by its name on ESPN. Say plain "team" only where an **NBA Team** can't be meant.
_Avoid_: Owner, username

**NBA Team**:
A real basketball club, whose games give a **Player** the chance to add stats.
_Avoid_: Pro team

**Player**:
An NBA athlete, either on a **Fantasy Team**'s **Roster** or a **Free Agent**. Never a person in the **League**.

**Member**:
A person who logs in to the website as a **Fantasy Team**.
_Avoid_: User, viewer, visitor, owner

**Commissioner**:
The **Member** who runs the **League** and hands out the **League Password**.

### Time

**Fantasy Week**:
The numbered span of days over which one round of **Matchups** is played. Usually Monday to Sunday, but it can cover several **Calendar Weeks**.
_Avoid_: Matchup period, matchup week, scoring week

**Calendar Week**:
One Monday-to-Sunday stretch of the NBA season; the first starts on opening day. One or more make up a **Fantasy Week**.
_Avoid_: Week (on its own)

**League Day**:
One date in New York time, the unit in which games and **Daily Lineups** are counted.
_Avoid_: Period, scoring period

**Live Week**:
The **Fantasy Week** being played now. There is at most one.
_Avoid_: Current week, week in progress

**Finished Week**:
A **Fantasy Week** whose days are all over.
_Avoid_: Final week (which reads as the last week of the season), completed week

**Regular Season**:
The **Fantasy Weeks** before the **Playoffs**.

**Playoffs**:
The **Fantasy Weeks** after the **Regular Season**, in which qualifying **Fantasy Teams** play for the championship.

### Matchups and results

**Matchup**:
A head-to-head contest between two **Fantasy Teams** over one **Fantasy Week**. Two **NBA Teams** play an **NBA Game**, not a matchup.

**NBA Game**:
One real game between two **NBA Teams**.
_Avoid_: Matchup, performance

**Category**:
One of the 9 stats a **Matchup** is scored on: FG%, FT%, 3PM, REB, AST, STL, BLK, TO and PTS. Fewer is better only for TO.

**Counting Category**:
A **Category** that adds up from game to game: all of them except FG% and FT%.

**Category Score**:
One **Fantasy Team**'s **Category** wins, losses and ties in a single **Matchup**.
_Avoid_: Category record (that is the season's)

**Matchup Result**:
How a **Matchup** ended for one side: win, loss or tie. Until ESPN settles it, the matchup is live and has no result.

**Matchup Tiebreaker**:
The **League** rule that picks a winner when a **Matchup**'s **Category Score** is level.
_Avoid_: Tiebreaker (on its own)

**Week Bye**:
A **Fantasy Week** in which a **Fantasy Team** has no **Matchup**.
_Avoid_: Bye (on its own)

### Standings and ranks

**Record**:
A **Fantasy Team**'s **Matchup Results** added up over **Finished Weeks**.
_Avoid_: Matchup record

**Category Record**:
A **Fantasy Team**'s **Category Scores** added up over the season.

**Standings**:
ESPN's order of the **Fantasy Teams**, by **Record** and then the **Standings Tiebreaker**.

**Standings Tiebreaker**:
The **League** rule that orders **Fantasy Teams** with equal **Records**, starting with their head-to-head results.
_Avoid_: Tiebreaker (on its own)

**Place**:
A **Fantasy Team**'s position in the **Standings**.
_Avoid_: Rank, seed, standing

**Category Rank**:
A **Fantasy Team**'s position in one **Category** among the whole **League**, for a week or the season. Tied teams share the better rank.
_Avoid_: Place, league rank

**Average Rank**:
The mean of a **Fantasy Team**'s 9 **Category Ranks**.

**Overall Rank**:
A **Fantasy Team**'s position in one **Fantasy Week** when teams are ordered by **Average Rank**. It is separate from its **Place** and its **Matchup Result**.
_Avoid_: Week rank, overall

**Draft Order**:
The order in which **Fantasy Teams** picked in the first round of the draft.

### Rosters and lineups

**Roster**:
All **Players** a **Fantasy Team** holds now, whatever their **Lineup Slot**.

**Lineup Slot**:
The spot a **Player** fills for a **Fantasy Team** on one **League Day**: a **Starting Slot**, Bench or IR.

**Starting Slot**:
A **Lineup Slot** whose **Player**'s stats count for the **Fantasy Team**: every slot except Bench and IR.
_Avoid_: Active slot

**Starter**:
A **Player** in a **Starting Slot** on a given **League Day**.
_Avoid_: Active player

**IR Slot**:
The **Lineup Slot** that keeps an injured **Player** without using a regular roster spot. ESPN also uses "IR" as an **Injury Status**, and a player can have either without the other.

**Injury Status**:
ESPN's label for a **Player** who may miss games: day-to-day, out, injured reserve or suspended. A healthy player has none.

**Daily Lineup**:
A **Fantasy Team**'s **Starters** for one **League Day**, as saved on ESPN.
_Avoid_: Active lineup

**Starter Day**:
One **League Day** together with the **Daily Lineup** each **Fantasy Team** had on it.

**Starter Game**:
An **NBA Game** on the schedule of a **Starter**'s **NBA Team** that day. It counts even if the starter ends up not playing.

**Used Starter Game**:
A **Starter Game** that has tipped off, whether or not the **Starter** plays in it.
_Avoid_: Played game, GP

**Game Played**:
An **NBA Game** in which a **Player** actually appeared.
_Avoid_: Used game

### Player stats

**Credited Stats**:
The stats a **Player** added to a **Fantasy Team** as its **Starter**. They stay with that team after the player leaves it.

**Stat Leader**:
The **Player** with the highest total of **Credited Stats** in a **Counting Category**, for a week or the season. In TO this is the most turnovers, not the best result.

**Best Performance**:
The highest **Credited Stats** in a **Counting Category** from a single **NBA Game**, for a week or the season. In TO this is the most turnovers.
_Avoid_: Record

### Forecasts

**Projection**:
A **Fantasy Team**'s expected final **Category** values for the **Live Week**: what it has so far plus an estimate of the games left.
_Avoid_: Forecast

**Win Chance**:
The probability that a **Fantasy Team** wins its **Matchup** in the **Live Week**, with a level **Category Score** counted as half a win.
_Avoid_: Win %, win likelihood, forecast

**Category Win Chance**:
The probability that a **Fantasy Team** wins one **Category** of its **Matchup** in the **Live Week**.

**Playoff Chance**:
The probability that a **Fantasy Team** finishes the **Regular Season** in a **Place** that qualifies for the **Playoffs**.
_Avoid_: Playoff likelihood, playoff odds, playoff share

**First-Round Bye**:
A pass straight to the second round of the **Playoffs**, earned by the top two **Seeds**.
_Avoid_: Bye (on its own)

**Average Finish**:
The mean **Place** in which a **Fantasy Team** ends the **Regular Season** across the simulated seasons.

**Seed**:
A **Fantasy Team**'s position in the **Playoffs** bracket.
_Avoid_: Place

**Projected Seed**:
The **Seed** a **Fantasy Team** would get if the **Regular Season** ended in order of **Average Finish**.

### Roster moves

**Free Agent**:
A **Player** on no **Fantasy Team**'s **Roster**.
_Avoid_: Waiver player

**Add/Drop**:
Taking on a **Free Agent** and releasing a **Player** from the **Roster** to make room.
_Avoid_: Waiver, waiver move

**Trade**:
An exchange of **Players** between two **Fantasy Teams**.

**Matchup Need**:
A **Category** in which better numbers would most help a **Fantasy Team** in its **Matchup** in the **Live Week**.

**Season Need**:
A **Category** in which a **Fantasy Team** has a poor season **Category Rank**.

**Player Rank**:
A **Player**'s position among all rostered players by overall value, combining category value, playing time and production.
_Avoid_: Overall rank, contextual rank

**Roster Percentage**:
The share of all ESPN leagues in which a **Player** is on a roster.
_Avoid_: Ownership, roster rate

**Team Tenure**:
How many weeks a **Player** has been with a **Fantasy Team**.

### Team identity

**Team Theme**:
The color that stands for a **Fantasy Team** across the website. No two teams share one.
_Avoid_: Team color

**Theme Pick**:
A **Team Theme** that a **Member** chose. A team without one has a **Default Theme**.
_Avoid_: Pick (on its own, which can mean a draft pick)

**Default Theme**:
The **Team Theme** a **Fantasy Team** has until its **Member** chooses one.

**Team Password**:
A password that logs in to one **Fantasy Team** only.

**League Password**:
The shared password that logs in to any **Fantasy Team** without a **Team Password**.

### Keeping the report current

**Update**:
One pass that reads the **League** from ESPN and publishes it if something changed.
_Avoid_: Sync, run, refresh

**Full Refresh**:
The first **Update** of a **League Day**, which reads the whole season again so that **Stat Corrections** come through.
_Avoid_: Refresh (for an ordinary update)

**Stat Correction**:
A change ESPN makes to stats after the **NBA Game** they came from.
