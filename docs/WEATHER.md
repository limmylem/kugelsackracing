# Weather

The open world's weather changes on its own every 7–16 minutes. It changes the sky, the fog, the road and, above all,
how much grip every car's tyres have.

- Data: `data/weather.json`
- Physics: `physics/weather.js`
- Game: `play/weather.js`, hooked in from `testtrack/test-scene.js`
- Tests: `tests/unit/weather.test.mjs`

Generated tracks keep their own conditions. Their themes, and an event's set weather, work as before
(`data/tracks.json` conditions; docs/TRACKS.md). Test worlds have no weather.

## Kinds and how they change

The kinds are clear, cloudy, overcast, drizzle, rain, thunderstorm, fog, windy, snow, blizzard and black ice (`frost`).

Each kind has:

- its sky: cloud, and fog thickness
- what falls: rain in mm an hour, snow in cm an hour
- its wind and gusts
- a temperature range
- the kinds likely to come next (`next`)

**A chain of spells.** The weather runs as a chain of spells. Each spell leads to a kind that really follows it:
overcast leads to drizzle or rain, and rain to a storm or back to drizzle. A change blends over 90 seconds.

**The same for every player.** The spells are worked out from the clock and the region, in six-hour blocks, each one
following on from the block before. Nothing is random, so every player in a region sees the same weather at the same
moment, with no server. Multiplayer will get this for free when the server's back.

**Three modes, in Settings → Weather:**

| Mode | What it does |
| --- | --- |
| **Changing: every kind** (the default) | Every kind comes round, snow and ice included, whatever the season. |
| **Changing: the city's real seasons** | Each city's own climate (`climates`) for today's real date and the hour you drive at. A summer's Adelaide is mostly fine, with an occasional storm. A winter's Stelvio has snow. |
| **Always clear** | Always dry and fine. |

**Temperature.** Hills are colder than the city below them: 6.5 °C for every kilometre up. Below about freezing,
rain falls as snow, and in the Adelaide Hills that can happen when it's raining in the city.

## The road

The road follows the weather with a lag, so a road is still wet after the rain has stopped.

- **Water.** Water builds up toward a depth set by how hard it's raining: about 0.1 mm in drizzle, 1 mm in rain and
  3 mm in a storm. After the rain it drains in minutes, then dries. It dries faster when it's warm, sunny or windy:
  a storm-soaked road on a sunny day is dry in about 10–15 minutes.
- **Snow.** Snow settles below 0.5 °C and melts above freezing. The melt adds water to the road.
- **Ice.** Water left on the road freezes below 0 °C, and a black-ice spell lays patches of ice. Ice thaws above
  0.5 °C.
- **Puddles.** Water depth varies along the road: some patches are shallow, others more than twice the average. Each
  wheel can be in a different patch, so one wheel can aquaplane while the others grip, and the car pulls toward the
  puddle.
- **Ice patches.** Ice lies in patches too. The more ice there is, the more of the road it covers.
- **Starting on a road that's already wet.** When you arrive, the last hour of weather is worked through first, so
  the road is already as it should be.

## Grip

Every tyre's grip is multiplied by the weather where that tyre is. This is set with `sim.setWeather`, and the vehicle
calls it for each wheel. The figures follow published tyre-road friction measurements:

| Road | Grip, × the dry grip | How it behaves |
| --- | --- | --- |
| Damp | about 0.9 | |
| Wet tarmac | about 0.7 | Falls a further ~14% at 140 km/h. Kerbs and cobbles are worse; wet grass is very slippery. |
| Standing water | aquaplaning: up to 85% of grip lost | Starts at about 80 km/h in 3 mm of water on a road tyre. It starts sooner in deeper water, on wider tyres, and on slicks or semi-slicks (no tread). |
| Snow | about 0.3 | All-terrain, mud and rally tyres are about 40% better. Rolling through snow takes more effort. |
| Ice | about 0.11 | |

- **Tyre compounds.** The fitted tyre's compound and width now carry into the car's spec (`spec.tyre.compound`,
  `spec.tyre.width`). A track slick loses more than twice a road tyre's grip in the wet. Touring tyres lose a little
  less.
- **Cold.** Performance compounds lose up to 12% of their grip below 10 °C.
- **Wind.** The wind blows on every car through the aero model. It gusts over a few seconds, and storms and
  blizzards blow at 8–19 m/s.
- **NPC racers.** The NPC racers plan their speeds on the grip the weather leaves (`sim.weatherGrip`).

## What you see and hear

- **Sky.** Cloud greys the sky and dims the sun. Fog closes in to about 150 m in thick fog or a blizzard.
- **Falling rain and snow.** Rain falls as streaks slanted by the wind. Snow falls as flakes that sway and blow.
- **The ground.** Wet roads go darker with a cool sheen. Snow whitens grass and roofs first, then the road.
- **Storms.** A storm has lightning, with thunder after it: the nearer the strike, the sooner and louder.
- **Sound.** Rain and wind have their own sound, which grows with the weather.
- **Headlights.** Headlights come on in fog and under heavy cloud.
- **The panel.** A small panel on the right, under the minimap and the place name (clear of the turn directions at the
  top), shows:
  - the weather and the temperature (in °F where the player uses imperial units)
  - the road: damp, wet, standing water, snow or ice
  - "Aquaplaning!" while you are
  - what's coming next and in how many minutes

## For testing

Type these in the browser console, or use the address:

| Command | What it does |
| --- | --- |
| `kr.weather('snow')` | Forces that weather now, with the road as it would be after 20 minutes of it. |
| `kr.weather(null)` | Goes back to the forecast. |
| `kr.weatherNow()` | Shows the weather, the road and the mode. |
| `?weather=snow` in the address | Starts in that weather (any kind), or in a mode: `?weather=clear`, `seasons` or `mixed`. |
| `__map3.weather.outlook(3)` | Lists the next three hours. |

A browser driven by the automated tests (Playwright) gets clear weather unless the address asks for another, so their races and timings stay as they were.
