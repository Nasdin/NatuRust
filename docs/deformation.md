# From skeleton to satin

[Inspect the reach](https://nasdin.github.io/NatuRust/?motion=satin&view=split&map=1#lab) · [Inspect a run](https://nasdin.github.io/NatuRust/?motion=run&view=split&map=1#lab) · [Compare against the source simulations](validation.md)

The shoulder, the soft surface and the hanging edge can reach their turning points at different times. To see the difference, pause **Satin** near two seconds. Open **Fit** and enable **Motion map**. Drag the background to inspect the same instant from the side. Switch **NeDO** off and on to isolate the learned correction. Then press **Shake** while the pose is held. Release and watch the motion settle.

## Reading the view

The map shows the length of each vertex’s displacement from its fitted resting position in millimetres, before skeletal rotation. Blue is close to rest, cyan is 4 mm, yellow is 12 mm and red is 32 mm or more. The spacing is nonlinear to make the smaller movements on the limbs visible. Facial expression contributes to the map. Camera movement and rigid bone rotation contribute zero. The open grid shows where the clothing sits.

The graph and CSV sample the Rust motion controls and trim before display correction. **Validation** runs the original fitted solver in its own WebAssembly instance. Use that tab when reproducing a source trajectory. A distance on the map is neither stress nor force.

## One frame through the rig

| Stage | What it computes |
| --- | --- |
| [Fit](../film/src/avatar.rs) | NatuPy supplies 19 landmarks on one side of the thorax. The other side is mirrored. The 750 mL preset blends the two adjacent fits at both rest and runtime. It is an animation input. A camera view cannot determine a volume or cup size. |
| [Skeleton](../web/exercise.js) | A single [character](../tools/build_avatar.py) carries the same skin, joint weights and fitted surface through every preset. Exercise changes the bone transforms. During Satin, the [elbow solve](../film/src/reach.rs) uses the wrist targets and the character’s arm lengths. |
| [Body](../web/src/body.rs) | The [host](../web/body.js) samples the bone paths at about 40 Hz in a camera-independent frame, differentiates their positions and rotates gravity into the local frames. Fourteen tetrahedral patches cover the shoulders, upper arms, forearms, abdomen, back, hips, thighs and calves. Each has three anchored vertices and one mobile vertex. A separate field takes live acceleration from dragging, Shake and pose changes. |
| [Contact](../film/src/tissue.rs) | In Satin the moving arms load two damped responses per side. The deeper response leads the surface. A [cage](../film/src/flesh.rs) joins each side’s 19 controls to one interior point with 23 tetrahedra. Four relaxation steps redistribute deformation. The central contact plane can move with the reach. |
| [Fabric](../web/src/panel.rs) | A 15 × 7 panel has 168 triangles and bending constraints on shared edges. The straps and waist constrain the panel while the centre can hang. Stretch, bending and sliding contact use the [elastic energy terms](../film/src/elastic.rs). The 75-point [trim](../web/src/neckline.rs) has its own dynamics. |
| [NeDO](../web/src/refine.rs) | Once per displayed sample, one learned graph pass proposes corrections to 14 body nodes, 38 chest nodes and 21 coarse fabric controls. A local quadratic check discards uphill directions. Step limits are 1.3 mm for the body, 2 mm for the Satin chest, 0.75 mm on other motions and 3 mm for the fabric. The fabric basis preserves the three fixed edges. |
| [Surface](../web/athlete.js) | Interpolation spreads the motion over the dense mesh. Satin samples the [posed arm triangles](../web/contact.js) and [balances the volume swept by each side](../web/pressure.js). The [cowl](../web/satin.js) drapes over the surface. The [hem](../web/hem.js) fits the moving thighs in pelvis coordinates. Fitted cuts have less room to slide. |

The **NeDO** switch affects the learned pass alone. Gravity, the fitted model, the elastic predictors, contact projection and the garment remain active. Keeping the steps separate lets you compare the same sample without advancing time. On a recorded take the live offsets, arm contact, motion, drape, camera and NeDO selection travel with the frame. The map and other inspection overlays stay out of the clean video.

## What comes from NeDO

[Neural Deformable Optimizer](https://github.com/zhojyu/nedo/tree/b857e4536ba1306a8d610349a8e7eb1da46634e9) by Jingyu Zhou, Chenyang Zhou, Junjie Cao, Miles Macklin and Anka He Chen provides the graph optimizer, trained parameters and the reference for the elastic energies. NatuRust runs [Rust inference](../film/src/nedo.rs) with a 96-channel hidden state on CPU or WebAssembly. The browser needs no Python installation, model server or GPU compute runtime. Rendering uses WebGL 2.

The skeleton, contact rules, small basis for the sheet and single bounded iteration are choices for this browser demo. Upstream NeDO can run larger iterative solves. Its human examples use an animated collision body. The soft patches here are an approximation built for this avatar. There is no scan of individual tissue layers and no measured pressure, cloth strain or living-subject validation.

The packed 454,296-byte network is checked in under the [Apache 2.0 license](../film/data/NeDO-LICENSE.txt). To reproduce it, start at the repository root. The packer verifies the checkpoint hash and reads the fixed tensor layout directly from its ZIP container.

```sh
curl -fL https://raw.githubusercontent.com/zhojyu/nedo/b857e4536ba1306a8d610349a8e7eb1da46634e9/checkpoints/2026-12-28.pt -o /tmp/nedo-2026-12-28.pt
python3 tools/pack_nedo.py /tmp/nedo-2026-12-28.pt
git diff --exit-code -- film/data/nedo-f32.bin
```

## Reproduce the checks

```sh
cargo test --workspace --locked
npm ci --ignore-scripts --prefix web
npm run build --prefix web
NATURUST_SWEEP=1 npm test --prefix web
```

The [native tests](../film/src/nedo.rs) check the inference result on a small graph with a pinned vertex and optimizer history. The elastic tests compare force gradients with finite differences. The [browser-module tests](../web/test/deform.test.mjs) cycle through every preset and compare the rig on return. They also test recording, memory growth, the NeDO switch and the raw controls.

Continuous integration runs the long sweep. It checks all 336 Satin display frames at 750 and 984.55 mL with the initial support, softness and damping. It integrates normal motion on the actual skin triangles independently of the pressure algorithm. The tolerance is 0.001 mL of **change** per side in the fitted frame. This says nothing about the absolute anatomical volume. Extreme pointer loads can reach the correction limit. The [registration tests](../web/test/registration.test.mjs) check anchors, wrists, garment seams and sampled arm and hip intersections. These checks cannot rule out clipping at every pose or manual setting.
