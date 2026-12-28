# Component authoring checklist

How to add a component to the library so that it looks and behaves like the twenty that are there. Work through it from top
to bottom. The points marked **(test)** are checked by [models.test.ts](../frontend/src/ops/scene/models.test.ts):

```powershell
cd frontend; npx vitest run src/ops/scene/models.test.ts src/scene3d/parts.test.ts src/ops/bench.test.ts
```

| Where | What |
|---|---|
| [scene3d/parts.ts](../frontend/src/scene3d/parts.ts) | Shapes of standard parts, made from numbers: rings, extrusions, rotors, belts, threads |
| [ops/scene/models.ts](../frontend/src/ops/scene/models.ts) | One function per component: its pieces, where they stand, where they go when it is taken apart |
| [ops/scene/damage.ts](../frontend/src/ops/scene/damage.ts) | What wear looks like, and where the camera stands to see it |
| [ops/library.ts](../frontend/src/ops/library.ts) | What the agents know: failure modes, signals, checks, repair steps |

## 1. Before drawing

- [ ] It is a **standard component**: at least two different kinds of machine have it. Otherwise it belongs into one plant, not
      into the library.
- [ ] A sectional drawing or a maker's catalogue is at hand. Dimensions come from a standard where there is one (ISO 15 for bearings,
      module and teeth for gears), and the source is noted in the code.
- [ ] The parameters are chosen: what is on the **type plate** (designation, teeth, bore, vanes). Two to four are enough.

## 2. Naming

- [ ] `id`: one short English word, letters only, unique within the component: `outer`, `shaft`, `hubA`. **(test)**
- [ ] `name`: what a technician would say, in sentence case, with the size when it matters: "Outer ring (6310)". **(test)**
- [ ] The type is one lower-case word (`bearing`) in the library, the schema and the adapter. **(test: library = schema)**
- [ ] Failure codes: three letters, a dash, one word: `BRG-SPALL`. **(test)**

## 3. Axes, pivots, size

- [ ] Metres, Y up. The drive shaft lies on the **X axis**: it comes in at `x = 0` and leaves at `x = len`, moved by `out`.
- [ ] The part stands on the plate at `y = −AXIS` (0.27 m below the shaft). Nothing goes through the plate. **(test)**
- [ ] Turning pieces are modelled around the axis they turn on, so their pivot is right without a helper. **(test)**
- [ ] `spin` is the ratio to the input shaft, with its sign. Check that gears mesh and belts run the right way.
- [ ] `slide` is the travel along X for what moves back and forth. `run` lays the points of a piece anew with every turn: the chain.
- [ ] `push()` turns an outline over: a point (z, y) ends up at −z. It does not matter for a round part. It does for a casing or a jaw.
- [ ] What stands beside the shaft and not on it is in the list `BESIDE` in `models.ts`.
- [ ] All components share the scale: a shaft of 60 mm. A pump and a motor must look right side by side.

## 4. Geometry

- [ ] Made by a generator in `parts.ts`, not by a pile of boxes. If a shape is new, write a generator and add it to `parts.test.ts`:
      closed, faces outward, clean normals. **(test)**
- [ ] **Broken edges.** Every machined edge has a chamfer or a radius of 0.5 to 3 mm. Without it nothing catches the light, and the
      part looks like plastic.
- [ ] Normals: smooth on round faces, sharp at edges (`crease` with 30 to 60°). No normal of length zero. **(test)**
- [ ] Round parts have 40 to 60 segments, small ones 16 to 28, screws 6 flats.
- [ ] Real details that a technician looks for: circlip, grease nipple, key, screws, sight glass. One or two, not ten.
- [ ] A cut window or an open side, if the inside is what matters.

## 5. Level of detail and budget

- [ ] At most **30,000 triangles** for the whole component, also at the ends of its type plate. **(test)** The twenty in the library have
      between 3,500 and 28,000. A plant pack may bring any number: draw what fits on the table, write the real one into the name.
- [ ] Pieces that nobody sees while it is closed have `inside: true`. The overview of the line skips them, and merges the rest
      into one mesh per movement (`lite` in `line.ts`): the line of five stations needs 70 draw calls and 270,000 triangles.
- [ ] No textures of its own. Finishes come from the presets in `scene3d/paint.ts` and are stored in the vertices, so all parts share
      one material and one shader.

## 6. Materials

- [ ] Each piece names a preset: `steel`, `chrome`, `castIron`, `paintBlue`, `brass`, `rubber`...
- [ ] One accent per component at most (the orange spider, the brass cage). Safety guards are `safetyYellow`, housings `paintBlue`.
- [ ] Pieces that hide the inside have `housing: true`: they turn to glass in the see-through view.

## 7. Taken apart

- [ ] `away` is the way out in the **real order of disassembly**: covers up, rings along the shaft, small parts to the side.
- [ ] Neighbours do not touch any more, nothing ends under the table. **(test)**
- [ ] The camera frame (`focus`, `span`) shows everything, closed and apart. `dir` is for a part whose face looks along the shaft (fan, brake).

## 8. Failure states

For every failure mode:

- [ ] One entry in the library: cause in one sentence, hours, which signals change and by how much, when a person would notice and **how**,
      the quick check that proves it, repair steps, skill, minutes. State in the pull request which numbers are assumptions.
- [ ] Shares of all modes add up to 1. **(test)**
- [ ] One effect in `damage.ts` that grows from 0 to 1 and **leaves nothing behind** when it is removed. **(test)**
      - `Pits`: pits and cracks in a surface. They are drawn in the shader of the piece ([worn.ts](../frontend/src/ops/scene/worn.ts)), follow
        any curve, up to 48 per piece
      - `Leak`: drops and a puddle, `tint`: heat colours, soot, glow, `Bits`: crumbs, `bend` and `hesitate`: wobble and slow strokes
- [ ] The amber edge means damage, everywhere. Nothing healthy is amber.
- [ ] A camera spot in `SPOT`, and a `close` one if the damage is small. It has to be readable on a projector from the last row.
- [ ] Schematic is fine: bigger than in reality. The page says so.

## 9. Look at it

- [ ] Page `?ops=lab`: closed, see-through, apart, at 0, 50 and 100 % wear, in Eco and in Showcase.
- [ ] Page `?ops`: the component stands on the line next to others, turns, and can be clicked.
- [ ] Try the extremes of every parameter.
- [ ] No message in the browser console.

## 10. Make it known

- [ ] Words for it in the adapter (`PARTS` in `adapters.ts`), in English, French and German, and its place along the drive (`ORDER`).
      Only words that leave no doubt: "flexible" is also a coupling, "cooler" also a machine. **(test: a list of names per language)**
- [ ] What its quick check shows, healthy and worn, in `reading.ts`. **(test)** Two failures of one part need two different tools.
- [ ] The type in `config/schema/plant.schema.json` (stations and spares), a price in `adapters.ts`.
- [ ] A sample size in `Lab.tsx`.
- [ ] Lead times measured again: `npx vite-node scripts/ops_leadtimes.ts 101 5` writes `lead.json`, which the lab shows. A part that none
      of the example plants has is measured on a test bench: `... ops_leadtimes.ts 101 20 bench` (16 seconds). **(test: every failure)**
- [ ] All tests green: `npm test` and `python -m pytest`.
