# Verifying the Rust port

NatuRust uses the coefficients and reference data from [NatuPy 0.1.0](https://github.com/mino-minomushi/NatuPy/tree/1a670c3200bfa291daf37f8d082a164c81fd90ea). The source comparison and the physical model answer different questions. A port can agree exactly with Python while retaining the limits of the original fit.

## Interactive replay

[Open the browser comparison](https://nasdin.github.io/NatuRust-Nedo/#validation). Choose an input, size and support, then select a point on the diagram or use the menu. The orange dots and trace show Rust. The cyan rings and trace show the source simulation. Drag the graph to pause and scrub. The source data download only when this view opens.

The browser runs the WebAssembly solver with unit softness and damping, using [the native example’s protocol](../examples/validate.rs). For a run it ramps from gravity over half a lap and scores lap four. For **NatuPy dance** it scores the 330 samples at or after 0.12 s in the [original input](../validation/dance.csv). Motion Lab uses a separate [14-second choreography](../film/src/dance.rs) for Dance. The scores here apply only to the original input. Travel and zero-lag Pearson correlation follow the selected point and axis. RMSE pools the squared coordinate errors across all 19 left-side points, all three axes and every scored frame before taking the square root. The CSV contains time and 57 paired displacement columns in millimetres. The browser tests recompute all 52 sets of scores against the native table to 0.001 mm.

## What the tests compare

| Check | Input and scope | Pass condition |
| --- | --- | --- |
| Solver parity | 36 fits × 8 time checkpoints × 19 points × 3 axes | All 16,416 displacements within 0.000001 mm of [the golden values](../tests/golden.json) in both native Rust and WebAssembly |
| Command line | 9 volumes × 4 support conditions × 2 sides × 3 clips | All 216 CSV files identical to the Python CLI, including headers, times and six-decimal millimetre outputs |
| Finite element replay | Original validation inputs and finite element data | Rebuild all 52 rows of [results.csv](../validation/results.csv) |
| Tuning | Changes to stiffness and damping on the supplied motions | Rebuild all 288 rows of [tuning.csv](../validation/tuning.csv) |
| Native video filter | Known translations, a stationary texture, changed support and seek order | Recover motion, preserve the background, reject malformed frames and reproduce the same output after seeking |
| Browser | Compiled WebAssembly, workspace links, motion studies and the replay archive | Check the two tabs, local recording controls, archive contents, asset versions and compiled exports |
| Interaction | Independent hand constraints, a tap shorter than one display frame, gravity and drape | Keep contacts local, bound compression, preserve a released point’s return to rest and rotate gravity with the pose |
| Avatar | Skin weights, palm and foot vertices, wrist targets and repeated timestamps | Keep palms and toes on their surfaces, clear the floor on jump and return to the same animation sample |
| Surface registration | (36 fits + 4 interpolations) × 38 anchors, followed through the skeleton | Distance below 0.30 mm at rest and 1.50 mm for the sampled standing, running and wiping poses |
| Satin | Two 120 Hz cycles, wrist and ankle targets, a sliding contact plane and independent ray tests in selected poses | Keep the landmarks in order, the wrist and ankle errors below 0.01 mm, the skirt closed and the garment clear of the arms at the sampled contact points |
| Recording | Stored poses, grips, contact plane, fit changes, camera positions and the animation cycle boundary | Preserve samples independently of mutable WebAssembly memory and export the selected H3 anchor and LTX mask |

## What is on the screen

The [source report](https://github.com/mino-minomushi/NatuPy/blob/1a670c3200bfa291daf37f8d082a164c81fd90ea/paper/NatuPy_paper_en.pdf) identifies 19 points on one side. The release supplies standing coordinates and trajectories. It does not include the original volumetric body mesh. NatuRust mirrors the standing points to fit the other side.

The [mesh builder](../tools/build_avatar.py) removes the old top and the underlying torso region from the CC0 rig. It joins the remaining upper body and waist with 65 rings. The [browser fitter](../web/surface.js) interpolates radius by angle and height through the landmarks. The tip contour is centred on N3. Its profile, the sternum, lower folds, back and transition to the shoulders are modelling choices. The mesh between landmarks has no independent ground truth. The nine source sizes use their fitted models directly. The [750 mL animation preset](../film/src/avatar.rs) steps the 743.54 and 859.93 mL fits independently, then blends both standing positions and displacements by (750 − 743.54) / (859.93 − 743.54). It is excluded from the 52 reference comparisons. The selector controls model input. The [pressure check](deformation.md#reproduce-the-checks) measures the change in swept volume during a reach. It does not measure absolute anatomical volume.

Before the optional display corrections, the [registration test](../web/test/registration.test.mjs) finds the closest point on a triangle at rest, saves its barycentric coordinates and follows that same material point through deformation and bone transforms. This catches slipping that a repeated nearest-point search could hide. For 1,520 attachments on the 36 fits and four blends, the mean rest error was 0.047 mm and the maximum was 0.289 mm. Across 6,080 observations in Rest, Run, Wipe and Dance, RMS was 0.126 mm and the maximum was 0.993 mm. Those distances measure how faithfully the renderer places the supplied points. They cannot establish anatomical accuracy.

## Joint shape and shoulder checks

The [radius test](../web/test/registration.test.mjs) isolates skeletal blending with the fourteen secondary body patches off. It measures 12,586 vertex and pose pairs across the shoulders, elbows, wrists and knees in Satin, Run, Push-up and four Dance poses. Root-mean-square change in distance to the joint centre fell from 5.145 mm under linear blending to 1.301 mm with the bounded correction.

The [shoulder test](../web/test/deform.test.mjs) examines 10,833 triangles across both shoulders and underarms. It follows each triangle from the fitted rest pose through a full cycle after warm-up, with the default 750 mL fit, the dress and NeDO active. A triangle is flagged when its posed area falls below 30% of its rest area or exceeds three times its rest area.

| Motion | Samples | Earlier mean per sample | Current mean | Current peak |
| --- | ---: | ---: | ---: | ---: |
| Satin | 336 | 158.09 | 64.95 | 132 |
| Wipe | 120 | — | 21.56 | 53 |
| Run | 111 | 64.86 | 21.45 | 104 |
| Dance | 336 | — | 20.58 | 143 |

The earlier means were recorded with the [previous skin binding](https://github.com/Nasdin/NatuRust-Nedo/tree/be81c46a20fd393aa965436a919f67404bf71b4d/web) before the new arm trajectories. Current counts include the updated poses and contact and cloth solver. Run and Dance changed, so those rows cannot isolate the effect of skin binding. These thresholds catch large local distortions that a landmark test can miss. They allow some folding at the armpit. They do not detect every intersection or estimate a human tissue property.

## Checks across all 13 presets

- The arm test compares 132,120 coordinates at the shoulders, elbows and wrists in the Rust contact calculation and the posed skeleton. The largest difference was 0.01562 mm. The three stored tracks use steps of 1/32 mm.
- The [contact test](../web/test/deform.test.mjs) samples 7,170 poses. It checks Run for ground penetration and a flight phase, and checks the other twelve motions against their support height or prescribed lift. The largest height error in those twelve was 1.188 mm. Across 37,100 fingertip checks in Wipe, Counter, Satin and Push-up, the greatest distance to the supporting plane was 0.761 mm. The wiping pads stayed at least 16.59 mm inside the towel. The test measures distances. It does not measure contact force.
- The [swept-volume test](../web/test/deform.test.mjs) integrates normal displacement across the dense fitted surface. For 5,490 samples covering all twelve presets besides Satin at 750 mL, the largest residual per side was 0.00002473 mL. For 336 Satin frames at each size, it was 0.00002098 mL at 750 mL and 0.00004320 mL at 984.55 mL. The numerical tolerance is 0.001 mL. These numbers describe a constraint on **changes** in enclosed volume. They give no independent estimate of body size.
- The [attachment test](../web/test/registration.test.mjs) samples 480 strap stitches over six garments. The largest distance to the posed body was 2.5001 mm, including the designed 2.5 mm inset. A separate interior check casts rays from the collar through both straps at multiple phases of all 13 presets. Among 44,623 rays that met shoulder triangles, the smallest radial clearance was 1.33 mm and the median was 3.89 mm. The sample excludes the head and the two end seams.
- The [wardrobe test](../web/test/solver.test.mjs) cycles through eight outfits, four supports and all 13 motions at the default fit. The full sweep also runs the smallest and largest fits at maximum softness and minimum damping for 1,248 combinations across the three fits. It checks that changing the outfit preserves the fitted rig, that equal drape settings give the same underlying motion and that the two covers return zero garment force. Material, face and camera checks run in the [renderer tests](../web/test/lab.test.mjs).
- The [timeline test](../web/test/lab.test.mjs) compares jumps to earlier and later samples with uninterrupted playback. It checks the tissue, arm contact, cloth and graph history. The [skin test](../web/test/skin.test.mjs) checks area under rigid motion, stretch, compression and a texture seam. The area map measures the displayed surface, including joint blending and skin deformation.

## The Satin reach

The [timing reference](https://x.com/YishenBuilds/status/2138623095468589199) contains 384 frames at 24 fps. Its last four seconds play at half speed. We kept the first 288 frames of timing and sampled every other frame of the final 96, giving 336 display intervals over 14 seconds. A periodic spline blends [168 pose controls](../film/src/sweep_keys.rs) at 120 Hz. The controls fit the apparent torso and head motion, eyelid closure and mouth movement. The hands follow authored paths, and the last part blends back to the start. A single camera cannot determine the true depth, body measurements, tissue properties or contact force.

The [arm solver](../film/src/reach.rs) positions each elbow from the measured bone lengths of the included character and the target wrist. In [the secondary motion layer](../film/src/tissue.rs), contact with the upper arm or forearm changes the target for two spring responses on each side. One moves the bulk, the other follows with a delay that varies across the surface. The shared contact boundary can shift laterally. When a take plays back, the mesh receives the recorded displacements and the same boundary. The [browser](../web/contact.js) also samples the bent arm triangles in the moving chest frame to keep cloth and skin clear between anchors. These are reduced animation models. They do not simulate individual anatomical tissue layers.

[NatuRust – NeDO](deformation.md) adds soft patches to the articulated figure and computes a bounded learned correction to the body, 38 chest controls and fabric on each displayed sample. The **Fit** panel lets you compare the same frame with that correction enabled or disabled. Changing the iteration count leaves the mechanical prediction, chart and validation replay unchanged. [Cloth feedback](deformation.md#cloth-feedback) changes the prediction and chart in Motion Lab. The separate validation replay runs the original fit.

The garments use a 15 × 7 elastic grid in Rust. A 75-column front panel interpolates the grid and uses a radial contact envelope over the torso. The trim graph shows the separate 75-sample edge model before contact projection. The [fold model](deformation.md#how-the-fabric-moves) responds to compression and shear in the grid. The sewn waist, fold pattern and fitted garments are display approximations. Neither cloth strain nor body volume is inferred from the video.

### Skin and lighting

The [surface shader](../web/skin.js) uses one skin material from face to feet. Pores, fine lines, roughness and pigment are defined in the rest coordinates of the 3D mesh. The [normals](../web/normals.js) follow the posed triangles across UV seams. Facial controls change the geometry of the lids, mouth and cheeks. The 3D head uses procedural details with no projected portrait. The original atlas supplies the base hair colour and the painted study mode. Fine hair follows the head, while the lashes follow the eyelid pose. Shadows at the hands and feet use the positions of the moving mesh.

The [diffusion pass](../web/diffusion.js) spreads diffuse illumination farther in red than in green or blue. Samples are weighted by distance to the local tangent plane and their actual separation in view space. The key light uses a shadow map for transmission through thin tissue. [Skeleton occlusion](../web/occlusion.js) approximates the effect of shapes outside the camera view. These are screen-space and geometric approximations. The material constants are artistic choices and have no role in the reference error scores.

The [skin tests](../web/test/skin.test.mjs) check continuity at tile boundaries, filtering of fine surface variation and conservation of a uniform light field. The [lighting tests](../web/test/lighting.test.mjs) check the focus distance, render-target limits, a complete light sweep, interpolation of recorded settings and restoration of renderer state. Where floating-point targets or 4× multisampling are unavailable, the camera can use an 8-bit target or a single sample. The composition target is capped at 2,457,600 pixels. The motion and picking buffers keep their original resolution.

To check the separation visually, open [Walk with its area map](https://nasdin.github.io/NatuRust-Nedo/?motion=walk&outfit=top&orbit=-17&view=split&frame=face&fabric=lagoon&tab=light&map=area#lab), pause and compare the same frame. Set scattering to zero, restore it, then try zero skin detail, camera finish off and −1 EV separately. In a 1680 × 892 browser capture at sample 32, all four changes affected the shaded panel. The left panel stayed pixel-identical. **Reset lighting** reproduced the original frame on both sides. Different graphics hardware may round pixel values differently.

## Interpreting the results

For independent validation against people, collect consented 3D motion and surface measurements with calibrated distances, synchronized chest and arm inputs, and documented support conditions. Reserve whole participants and motions for testing. Compare the raw point trajectories in a common thorax frame before judging a render or a generated film.

## Run the checks

Use rustup, Node 24 and npm. The repository selects Rust 1.101.0 with the WebAssembly target, Clippy and rustfmt. CI also checks the core library and CLI against their minimum compiler, Rust 1.88.

```sh
cargo fmt --all --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace --all-targets
cargo test --locked --doc
cargo test --locked --no-default-features
cargo run --release --locked --example validate -- --check
cargo run --release --locked --example tuning -- --check
npm ci --ignore-scripts --prefix web
npm run format:check --prefix web
npm run build --prefix web
npm test --prefix web
```

### Optional direct comparison with Python

From the repository root, use CPython 3.12 or newer and a clean reference checkout. This comparison invokes the actual Python and Rust command lines. The solver and browser run independently of Python.

```sh
git clone https://github.com/mino-minomushi/NatuPy.git ../NatuPy-reference
git -C ../NatuPy-reference checkout --detach 1a670c3200bfa291daf37f8d082a164c81fd90ea
python3 tools/compare.py ../NatuPy-reference
```

The comparison processes 42,048 frames and 2,396,736 displacement coordinates. Left uses the default tuning. Right uses softness 1.37 and damping 0.55 to exercise reflection and tuning together. The clips are `run_fitted`, `run_unseen` and `dance`. Byte agreement describes the CLI’s rounding precision. The golden tests compare floating-point values before formatting.

## Interpretation

The fitted model approximates finite element simulations of one adult anatomy. The [upstream technical report](https://github.com/mino-minomushi/NatuPy/blob/1a670c3200bfa291daf37f8d082a164c81fd90ea/paper/NatuPy_paper_en.pdf) explains the source experiments. Mirroring assumes symmetry. Changing softness and damping is artistic control. The sports fit can underestimate running motion. The video tracker, garment shading and generative clips are animation tools and have no independent physical validation.
