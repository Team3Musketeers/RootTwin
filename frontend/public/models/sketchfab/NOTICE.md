# Sketchfab models (CC BY 4.0)

The models are licensed under Creative Commons Attribution 4.0 International
(https://creativecommons.org/licenses/by/4.0/). The files were renamed, compressed and simplified (see Optimisation); at
runtime RootTwin scales and places them and overlays its own internal parts (the spindle) for diagnosis.

Only the CNC is shown in the twin today. The press and the cabinet files are kept here but no longer loaded (25/12).

- `cnc/cnc.glb`: "CNC Machine" (https://skfb.ly/af387e70d78a4ba4886af58dd7aec96b) by Khushbushah
  (https://sketchfab.com/Khushbushah), licensed under CC BY 4.0.
- `press/press.glb`: "Press Machine System" (https://sketchfab.com/3d-models/press-machine-system-3356ec2ec7934cc29cbc72a9b96f694d)
  by oreshker (https://sketchfab.com/oreshker), licensed under CC BY 4.0. The author states it was generated with Meshy
  (AI); it is a single mesh, so it faded and X-rayed but did not explode into parts. **Not used any more**: the press is
  now `../press.glb`, a CAD model made for this project (see "CAD press" in the README), not a Sketchfab model.

- `cabinet/cabinet.glb`: "Electrical Distribution Cabinet" (https://sketchfab.com/3d-models/electrical-distribution-cabinet-5dd2ce8a5baf4efca7179ed821084a21)
  by Arsen Ismailov (https://sketchfab.com/fdgasd7), licensed under CC BY 4.0. **Not used any more**: some labels in
  its texture do not fit a presentation. The cabinets are built in code again (`frontend/src/twin/machines/logistics.ts`).

## Optimisation

Both files were compressed with glTF-Transform (meshopt geometry compression, 35 % / 25 % vertex simplification,
WebP textures at max 1024 px), keeping every separate mesh of the CNC:

    npx @gltf-transform/cli@4 optimize in.glb out.glb --join false --flatten false --instance false --palette false \
      --simplify true --simplify-ratio 0.35 --simplify-error 0.001 --compress meshopt --texture-compress webp --texture-size 1024

CNC 28.1 MB -> 2.6 MB, press 24.8 MB -> 2.2 MB, cabinet 9.5 MB -> 0.75 MB (press: --simplify-ratio 0.25 --simplify-error 0.002).

The CNC was simplified again on 25/12 with `scripts/slim_model.mjs` (meshoptimizer, corners kept):

    node scripts/slim_model.mjs cnc.glb out.glb --longest 3.2 --error 1 --crease 50

340,554 -> 123,276 triangles, 2.5 MB -> 1.6 MB, with a mean error of 1 mm on the 3.2 m machine. Every mesh keeps its name
and its place, so the exploded view is unchanged.

(The robot-cell guarding now uses a procedural panel: the scanned "Wire Mesh Panels" model was 33 k triangles per
panel and its locked wire topology could not be decimated.)
The twin loads them with useGLTF(url, false, true): the meshopt decoder is bundled, no CDN needed.
