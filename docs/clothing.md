# Why the blouse moves more than the waist

[Run the study](https://nasdin.github.io/NatuRust-Nedo/?outfit=blouse&motion=pulse&view=solid&light=window&lightDirection=-50&elevation=32&volume=859.93&softness=1&damping=0.6&support=none&tab=fit#lab) · [Watch the 15 s turntable](https://nasdin.github.io/NatuRust-Nedo/layered-cloth.mp4) · [Download all 360 samples](../assets/demos/layered-cloth.csv)

The neckline gathers, the sleeves swing with the arms and the corset stays close to the ribs. Watch the seam directly above the laces while the avatar moves. During the clay pass, the colour and weave disappear so you can inspect the geometry.

[![Window lighting on the gathered blouse, two puff sleeves and laced waist](../assets/demos/layered-cloth-still.webp)](https://nasdin.github.io/NatuRust-Nedo/layered-cloth.mp4)

## Run the experiment

1. Open the [Pulse preset](https://nasdin.github.io/NatuRust-Nedo/?outfit=blouse&motion=pulse&view=solid&light=window&lightDirection=-50&elevation=32&volume=859.93&softness=1&damping=0.6&support=none&tab=fit#lab). The study uses **859.93 mL per side**, **None**, softness **1.00**, damping **0.60** and **Blouse & corset** at **0.88** drape. The site’s normal opening pose and fit are different.
2. Use **Split** and drag the background to see the outline from the side. Pause and switch back to **Solid**. Look at the gathers under the neckline and the pinned waist.
3. Try the low satin cowl in [Counter](https://nasdin.github.io/NatuRust-Nedo/?motion=counter&outfit=dress&view=solid&light=window#lab) or the blouse in [Dance](https://nasdin.github.io/NatuRust-Nedo/?motion=dance&outfit=blouse&view=solid&frame=full#lab). The same rig drives both garments. Changing the motion within the lab keeps your selected outfit. **Support** selects the underlying NatuPy fit. **Outfit** selects the garment geometry and its starting drape.

### What travels with the chest?

The driver is vertical, `y(t) = 26 sin(4πt) mm`. There are two cycles each second, nine seconds of warm-up and 30 recorded cycles. The driver runs at 120 Hz. Each of the 360 frames samples the response five solver steps apart.

| Signal | Peak-to-peak travel | Lag at 2 Hz |
| --- | ---: | ---: |
| Chest drive | 52.00 mm | 0.0 ms |
| Left N3 | 39.65 mm | 57.3 ms |
| Right N3 | 39.54 mm | 57.3 ms |
| Blouse front | 35.63 mm | 54.8 ms |
| Corset seam | 4.80 mm | 25.3 ms |
| Left sleeve | 5.74 mm | 8.7 ms |
| Right sleeve | 4.74 mm | 6.6 ms |

All rows after the driver use the chest as the coordinate frame. N3 is a NatuPy control point on each side. The blouse measurement averages the same 250 posed vertices every frame. The corset row follows their 25 columns at the join. Each sleeve reading averages its middle ring without the duplicate seam. The CSV also records the front-to-back motion of the blouse, which spans **9.20 mm**.

[The measurement code](../tools/blouse-study.mjs) subtracts stage and chest movement by transforming each material point back into chest coordinates. Travel is the largest sample minus the smallest. Lag is the phase of the fundamental relative to the driver, converted to milliseconds. It can resolve a fraction of a display frame because it fits a periodic signal over many cycles. These are measurements of this simulation. There is no corresponding recording of human tissue or fabric.

## Reproduce the numbers

Use the repository’s Rust toolchain and Node 24. From the project root, run the following commands.

```sh
(cd web && npm ci --ignore-scripts && npm run build)
node tools/measure-blouse.mjs --summary
node tools/measure-blouse.mjs --check > my-study.csv
(cd web && NATURUST_SWEEP=1 node --test test/blouse.test.mjs)
```

The test compares the posed rig with the checked-in CSV to within 0.001 mm. It also holds the skin and pose fixed, changes only the solved fabric fields, and requires the bodice and both sleeves to move. The waist must stay attached. Other tests check the [knit bridge](../web/test/cloth.test.mjs), [glass](../web/test/glass.test.mjs), arm motion, camera changes, paused redraws and take playback.

## Follow the satin cowl through three wipes

Open [Counter in satin](https://nasdin.github.io/NatuRust-Nedo/?motion=counter&outfit=dress&view=solid&light=window#lab) and watch the low fold between the straps. The shoulders tip forward and the fold swings out from the chest. The [226-frame guide](../assets/demos/counter-guide.mp4) uses the default 750 mL fit, no support, softness 1.50 and damping 1.00. Its [frame data](../assets/demos/counter.csv) comes from the same pose and camera code as **Full cycle**.

| What the simulation tracks | Vertical range | Front-to-back range |
| --- | ---: | ---: |
| Left N3 | 12.32 mm | 2.79 mm |
| Right N3 | 11.03 mm | 9.78 mm |
| Centre of the satin neckline | 1.32 mm | 28.40 mm |

N3 records each control point’s displacement. The neckline follows the mean position of five fixed vertices on the free edge, columns 35 through 39. Both use chest coordinates. The towel columns use screen pixels from the upper left of the 608 × 896 guide, projected from a point on top of the folded towel. It reaches the right end of each sweep on frames **35, 112 and 192** counting from zero. Use those reversals to check the timing of a [video model’s output](../comfyui/counter.md). Only the original simulation provides 3D measurements.

After the web build, run `node tools/measure-counter.mjs --check --summary` to replay the export, check the CSV and test the skin against the bodice and straps at 24 fps. Run it without flags to print the CSV. The [triangle test](../web/test/cloth-contact.mjs) checks for crossings at the sampled poses. It excludes stitched joins, coplanar faces, full containment and motion between frames.

### What the camera sees

The fold can hide its own edge. The last two columns of the [CSV](../assets/demos/counter.csv) project the five-vertex centre onto the 608 × 896 image, even when another part of the dress lies in front of it. The [video check](../tools/compare_counter.py) independently finds the bottom of the visible opening by colour. At frame 35 the projected centre is 683 pixels down the frame and the visible opening ends at about 669 pixels.

Run `python3 tools/compare_counter.py --satin` to repeat the image measurement. In the browser recording the opening moves between 68.0% and 76.6% of the image height, measured from the top. This includes the lean of the whole torso and the camera perspective. Only the chest-relative columns in millimetres isolate movement relative to the body.

## How the layers work

| Layer | What moves it |
| --- | --- |
| Body and front panel | The [Rust solver](../web/src/refine.rs) starts with 14 soft body patches, 38 breast landmarks and a 15 × 7 panel. The [NeDO optimizer](deformation.md#what-comes-from-nedo) refines all 157 nodes together. The blouse has its own [pattern](../web/src/panel.rs). When enabled, panel contact feeds a bounded reaction back to the tissue. |
| Sleeves | [Two closed 8 × 5 grids](../web/src/sleeve.rs) use the same optimizer with separate upper-arm motion, elastic triangles, pinned openings and contact against the moving arm. Inertial substeps are at most 1/240 s. [Underarm inserts](../web/sleeves.js) connect the dense sleeve meshes to the torso. Sleeve reactions do not drive the skeleton. |
| Waist and trim | [The fitted corset](../web/corset.js) follows the lower panel. The stays, piping, eyelets and crossed laces are geometry. Strap anchors follow the posed body. |
| Folds and weave | [The blouse](../web/blouse.js) uses panel strain and contact to shape the gathers. [The knit](../web/jersey.js) bridges hollows along and across the fitted surface. [Yarn direction and relief](../web/textile.js) use the resting pattern so the weave follows the fabric and fades into its average colour at a distance. |

### What the test covers

The [triangle check](../web/test/cloth-contact.mjs) found no transverse crossings in the tested pairs across all 360 Pulse frames. It checks the posed skin against the bodice, sleeves, underarm inserts, corset and straps. It also checks different garment layers, apart from stitched straps. It skips same-part folds, coplanar overlap, complete containment, the skirt, decorative trim and the intervals between frames. Hard bends and user-driven contact can still produce clipping. This is one bounded study of the rendered mesh.

### Credit and comparison

The [symplect3d clothing notes](https://github.com/tuzuminami/symplect3d/blob/965b58fdc5f9a11b504c71fb19c48c7b47b3b346/prompts/dressed-softbody-tips.ja.md) and [layered cloth implementation](https://github.com/tuzuminami/symplect3d/blob/965b58fdc5f9a11b504c71fb19c48c7b47b3b346/src/cloth/layered.rs) informed the cut, test signal, turntable and contact checks. NatuRust uses its own rig, WebAssembly solver and WebGL renderer. With feedback off and before display refinement, the left N3 range is **39.937 mm**, consistent with the reference’s rounded **39.94 mm**. Our table includes feedback and refinement. The two projects use different fabric meshes and measurement regions, so their garment travel values are not directly interchangeable.
