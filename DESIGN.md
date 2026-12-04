# ECU Simulator — design

An unofficial, walkable, 1:1 stylised model of East Carolina University's main campus in Greenville, NC, plus
The Grid neighbourhood up to the Tar River. Built with the `campus-simulator` skill (`.claude/skills/`).

## The user's answers (step 0)

1. **Campus:** "Main campus"
2. **Most important places (in order):** "wright building and fountain, the cupola, dowdy ficklen stadium, the grid"
3. **Look and feel (verbatim):** "I want it to look and feel warm and happy, like a college party town."
4. **What the player does:** "The player should be able to walk around the campus and explore the campus."
5. **Tradition:** first answer declined (inhalant use). Replacement given: "drinking beer. That is a classic ECU
   tradition."
6. **Phones:** "Yes phones."
7. **Host:** GitHub Pages from `mjseetoo/Campus` (public repo), optional custom domain. Name: **ECU Simulator**.
   Submit to the world map at stanfordsimulator.com/world once live (user fills in their own name/handle).

## Reading of the art direction

"Warm and happy, college party town" →
- **Light:** the day leans long and golden. The clock starts at late afternoon; golden hour and a warm,
  lamp-and-string-light night get the widest keyframe spans. Shade is warm-violet-blue, never grey.
- **Mood:** busy and festive: purple-and-gold banners on campus paths, tailgate tents and coolers around the
  stadium and on the Mall, porch string lights and couches in The Grid.
- **Palette (sRGB hex):**

| Use | Hex |
|---|---|
| Campus brick (base / top) | `#a9503a` / `#c86b4d` |
| Trim, columns, cornices | `#f4e8d0` |
| Campus roof (warm slate) | `#5b4b4a` |
| Grid house sidings | `#f2e3c6` `#e9c79a` `#cfe3d4` `#f2cdb6` `#dcd3ef` `#f7f0e0` |
| House roofs | `#6d5046` `#51494f` `#7a5a3c` |
| Lawn | `#86b04a` (shade keeps it green) |
| Walks / plazas | `#e5d4b2` |
| Asphalt | `#6f6762` |
| Parking | `#8b827b` |
| Tar River | `#5f8d80` |
| Oak foliage / pine | `#5e9038` / `#3f6c3c` |
| Accent (banners, shirts, coolers) | ECU purple `#592a8a`, gold `#fdc82f` |
| Sky golden hour top / mid / horizon / toward sun | `#3e60aa` `#93b5df` `#ffd9a6` `#ffb36b` |
| Night windows and string lights | `#ffc27a` |

- **UI:** rounded type (system rounded stack), one cream text colour `#fff4e2` with hierarchy by opacity only,
  one panel style: deep purple glass with a thin gold edge. Not Stanford Simulator's font, colours or layout.

## Bounds and origin

- Origin (0,0,0): the Mall, beside the Cupola. `LAT0 = 35.6074, LON0 = -77.3665`. +x east, +z south.
- Map bbox (S, W, N, E): `35.5925, -77.3770, 35.6230, -77.3540` — main campus, Dowdy-Ficklen Stadium to the
  south, The Grid to the north up to the Tar River.
- Terrain: Greenville is flat (a few metres of relief across the map); version 1 is flat at y = 0, as the skill
  allows. Add USGS 3DEP later if wanted.

## Landmarks (most important first)

| Landmark | OSM | Position (approx. local m) |
|---|---|---|
| Wright Auditorium + Wright Fountain | way 253124610, fountain node 2589916673 | (171, 44) / (121, 10) |
| The Cupola | way 267463522 | (-55, -24) |
| Dowdy-Ficklen Stadium | way 170965116 | (101, 1207) |
| The Grid | not in OSM: neighbourhood north of E 5th St to the Tar River | north of campus |

The Mall (way 364547020) is the spawn lawn.

## Signature mechanic: tailgate cheers and the shotgun

Purple-and-gold coolers sit at tailgates around the stadium, on the Mall and on Grid porches. Walk up and:
- press **E** (or tap 🥤) to crack a cold one;
- **hold Q** (or hold 🍺) to **shotgun** one: a needle sweeps across a meter and you release it in the gold zone.
  A clean release is a SHOTGUN with a time (personal best saved on the device) and the tailgate cheers; a miss is a
  foamy fumble.

A **Buzz** meter fills (shotgun more than a sip): the camera gets a gentle sway and the walk a little drift. The
Wright Fountain and blue water coolers bring it down ("hydrate"). Max it out and your friends walk you home to a
porch in The Grid; the meter resets and the clock jumps ahead. Light-hearted, never graphic; the title screen
carries a "21+ · drink responsibly" note.

## Devices

Desktop (mouse + keyboard) and phones (touch stick, drag to look, buttons), portrait FOV widened.

## Credits

© OpenStreetMap contributors (ODbL). Unofficial fan project; not affiliated with or endorsed by East Carolina
University. No official seal or logos.

## Reference photos (Wikimedia Commons, viewed for modelling; not shipped)

| Photo | What it changed |
|---|---|
| ECU Student Center.jpg | Tan cast-stone panel walls over a glass ground floor, red brick piers, long white canopy with wood soffit on angled white struts, cream "ECU" letters out front |
| Joyner Library.jpg, Joyner-Library-Clock-Tower.jpg | Red brick with cream horizontal bands; striped clock tower with glass slot, round clock face and glass pyramid lantern; round brick plaza with fountain jets |
| Jarvis Hall at ECU.png | Historic core style: red brick, red clay-tile hip roofs, cream stone sills/lintels and water table, white 6-over-6 sash windows |
| ECU (3694218247).jpg | The Cupola rebuilt: light grey cast stone on the ground, eight round arches on pilastered piers, heavy cornice, ribbed lead-grey dome, pointed finial |
| ECU - Science Building (Howell) | Mid-century style: brick with concrete floor bands and ribbon windows |
| ECU College Hill Dorm.jpg | College Hill style: brick lower floors, cream top floor, grey hipped metal roof pavilions |
| East Carolina University - Quad, East Carolina University (3694202087) | Red brick sidewalks and Mall walks, double yellow centre lines, white crosswalks, black lamp posts |

Not photographed in this pass (era-based styles, to verify): the dining halls (Todd, West End), Mendenhall,
Christenbury, Minges, Bate, Brewster, the residence towers, and Wright Auditorium's portico details.
| (user feedback) | The colonnade between Joyner Library and Joyner East (the communications building) linking the Student Center lawn to the Mall: an arcade of white columns with end arches along the brick walk from Sonic Plaza. Placed from the OSM gap and Sonic Plaza (way 253127029); no photo available, proportions estimated. Student Center's ECU letters face its lawn toward the library. Library courtyard restored; clock tower at OSM way 253127039. |
| College View Historic District.JPG (Chancellor's Residence, 605 E. 5th St) + the district's National Register listing | The Grid is largely the College View Historic District (Holly, Eastern, 1st and 5th Sts; c. 1909-1940s; Craftsman bungalows, Colonial Revival, Tudor Revival). Houses rebuilt as those archetypes: lap siding or brick, shutters, 3-over-1 / 6-over-6 / casement windows, chimneys, street-facing porches (brick piers and posts on bungalows, porticos on Colonials), front walks. |
| 2011 Dowdy-Ficklen Stadium (VT at ECU), UAB at ECU 2009, DowdyFicklenStadium2/3, 2011 Murphy Center | Stadium rebuilt: bowl aligned to OSM Bagwell Field (the stadium outline's own axis was ~90° off), horseshoe open toward the Murphy Center end zone, video board on legs at the closed east end, big south upper deck (concrete frame, brick stair towers with cream bands, slanted canopy, gold pipe), older white press box on the north stands, lattice light towers, aluminium benches with purple/gold sections, brick field wall with white rail, EAST CAROLINA end zones; Murphy Center and Ward Sports Medicine in white panels and glass |
| ECU Joyner Library (3695029056).jpg | The colonnade is fluted cast-stone columns under a flat stone entablature carved JOYNER (not arches): rebuilt that way, with JOYNER LIBRARY on the frieze and brick paving. Library facade: deep cream band at each floor, thin band mid-floor, paired windows between brick piers, cream stone base |
| ECU building histories (web search) | Joyner East is two stories (was modelled too tall); Speight is yellow brick, three stories; Brewster has an exit to an exterior walkway on every floor (modelled as walkway bands); Rivers (1967-68) mid-century brick. Jenkins Fine Arts and Messick given blank 1970s brick walls (no photo; inferred) |
| Grady-White Boats Athletic Campus (ECU's name for the athletics complex since the 2020 gift) | Every OSM grandstand built as raked seating from its real outline, facing its field, topped out at the LiDAR-measured height (Dowdy-Ficklen 33.8 m, Johnson 12 m, Clark-LeClair 10.9 m); Dowdy-Ficklen is the mapped 194 x 193 m horseshoe around Bagwell Field, open toward the Murphy Center; the west-side tower is the OSM stadium building at its LiDAR height (~39 m); ~7,900 game-day fans on the real seating |
| (user photo) Joyner colonnade | Rebuilt as the real freestanding gateway at the lawn end of the walk between Joyner Library and Joyner East: two rows of four tall fluted cast-stone columns (three bays, ~9 m to the capitals, level with the two-story roofline) on square plinths with plain square capitals, under an open beam frame with no roof and no lettering on the walk faces |
| (user photo) Joyner East and Joyner Library at the colonnade | Joyner East given its own two-story facade (wide cream band at each floor, big cream-framed windows with mullions) and the rounded brick drum at its lawn-end corner (OSM corner jog) with curved glass on both floors and a cream cornice; Joyner Library's floor height set to 4.5 m so its 13.6 m LiDAR height reads as three stories, not four |
