# Your own garages

Players can buy garages of their own, build them where they like beside a road, and make them theirs inside. The
garages the editors place on the maps (`data/world/garages.json`, world content of kind `garage`) stay as they are:
everyone's, plain, not decorated.

## How many, and when

`data/homes.json` `slots`: the player level that opens each garage and its price. At most `max` (3), the third at the
top player level (50). Selling one gives back `sellBack` of everything paid for it (the garage and its upgrades); its
decorations go back to the box. A garage can't be sold while its car spaces are needed.

## Where one can stand (garage/homeSite.js)

The rules make sure a garage is never in the way of playing. Like the map's garages it stands beside the road, never on
it: the road stays clear and the drive-through is off it. The checks follow `tools/place-garages.mjs`:

- an ordinary road on the ground (`placement.classes`): no motorway, trunk road, slip road, bridge or tunnel, at least
  `minWidth` wide;
- not within `junction` m of a junction (three or more roads meeting), and not on a bend (`bend` m off straight over
  the length of its driveways);
- its footprint (`play/garageBuilding.js FOOTPRINT`) clear of other roads (`roadClear`), buildings and trees (the tiles'
  roofs and trees), and water;
- ground level enough to fit it (`play/garageFit.js`, limits in `placement.fit`);
- `fromGarage` m from the map's garages, `fromOwn` from your other garages, `fromMarker` from quests and race venues,
  `fromSpawn` from the region's start.

On a one-way street it goes on the right. **Find a spot** looks along the roads within 900 m (the loaded map) and routes
you to the nearest place that fits. Dense city centres have fewer places; every baked region has some within about 800 m
of its start.

Your garages are private: they're drawn and solid only in your own game, so they never get in another player's way.

## Levels (data/homes.json levels)

| Level | Player level | Room | Spots | Car spaces | New perks |
|---|---|---|---|---|---|
| 1 | — | small (14 m) | 8 | 1 | your name over the door |
| 2 | 8 | small | 12 | 1 | neon in your colour |
| 3 | 15 | medium (19 m) | 18 | 2 | tows bring you here |
| 4 | 25 | medium | 24 | 2 | Go there (My garages), trophy shelf (your gold medals) |
| 5 | 35 | large (24 m) | 32 | 3 | showroom turntable, gold sign |

The car spaces are added to the garage's (`garage/shop.js capacity`).

## Inside (garage/homeDecor.js, garage/homeUi.js)

Driving through your garage opens the garage scene dressed as yours. The room is sized by level, with your floor, walls
and neon (`themes`: bought once for all your garages), your garage's name on the back wall, and each decoration on its
spot (`garage/homes.js spotsOf`: half on the floor along the walls, half on the walls). The middle stays clear for the
lift, the ROADBOOK and the way out. Decorations are bought into your box and placed on a spot; taking one down puts it
back in the box. The **Your garage** button in the garage's top bar opens the panel: Decorate, Style, Level up, Rename,
Sell.

## The save

`profile.homes` (a list) and `profile.decor` (`box`, `themes`) are optional fields: no migration.
`garage/homes.js cleanHomes` repairs them on load. The methods are buyHome, upgradeHome, sellHome, renameHome,
buyTheme, setHomeTheme, buyDecor and placeDecor (`garage/player/service.js`). The game's server (off for now) doesn't
have them yet. When it comes back, they need adding to its player actions (`server/src/economy/service.ts`), with the
placement checked there too.

## Tests

`tests/unit/homes.test.mjs`: the settings, every level's spots, buying, levelling, decorations and themes, selling, a save
put right, and the placement rules on the Munich map.
