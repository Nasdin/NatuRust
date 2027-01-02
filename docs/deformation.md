# From skeleton to satin

[Inspect the reach](https://nasdin.github.io/NatuRust-Nedo/?motion=satin&view=split&map=1#lab) · [Inspect a run](https://nasdin.github.io/NatuRust-Nedo/?motion=run&outfit=sports&view=split&map=area#lab) · [Compare against the source simulations](validation.md)

The shoulder, the soft surface and the hanging edge can reach their turning points at different times. To see the difference, pause **Satin** near two seconds. Open **Fit** and enable **Motion map**. Drag the background to inspect the same instant from the side. Switch **NeDO** off and on to isolate the learned correction. Then press **Shake** while the pose is held. Release and watch the motion settle.

## Reading the view

**Travel · mm** shows the length of each vertex’s displacement from its fitted resting position in millimetres, before skeletal rotation. Blue is close to rest, cyan is 4 mm, yellow is 12 mm and red is 32 mm or more. The spacing is nonlinear to make the smaller movements on the limbs visible. Facial expression and the joint shape correction contribute to the map. Moving the camera or rigidly rotating an entire limb contributes zero. The open grid shows where the clothing sits.

**Area · %** compares the sum of the incident triangle areas at a skin vertex with the same sum in the fitted pose. The [normal pass](../web/normals.js) joins duplicated vertices at texture seams and measures the triangles after skinning. For rest area A₀ and current area A, the GPU receives the bounded ratio r = (A − A₀) / (A + A₀). The map displays 100 × 2r / (1 − r). A rigid rotation stays neutral. Blue reaches full intensity at −30% and orange at +30%. A patch can shear without changing area, so this view describes only part of its deformation.

The graph and CSV sample the Rust motion controls and trim before display correction. **Validation** runs the original fitted solver in its own WebAssembly instance. Use that tab when reproducing a source trajectory. Both maps show geometric changes. Use separate measurements for stress or force.

## Press a glass pane

[Move the pane](https://nasdin.github.io/NatuRust-Nedo/?glass=1&motion=rest&outfit=top&frame=contact&view=split#lab) · [Play the five-second loop](https://nasdin.github.io/NatuRust-Nedo/?glass=loop&motion=rest&outfit=top&frame=contact&view=solid#lab) · [Watch the exported guide](https://nasdin.github.io/NatuRust-Nedo/glass.mp4)

1. Choose **Glass** in Solid, Mesh or Split. In **Touch**, hold the pane to press and drag to slide. Let go to return to the selected depth. A two-finger pinch cancels the grab and zooms the camera.
2. Use **Press** for steady contact. Set **Angle** anywhere from −90° to +90° and drag the background to orbit. When the pane is edge-on, drag across its thickness to vary pressure. Focus the viewer and use Shift + arrows to slide it in 10 mm steps.
3. **Loop** presses from the front and both sides in five seconds at 1× speed. Pause to inspect a fold. **Reset glass** recentres and releases the pane. **Glass** removes it. Points and Photo hide the prop and restore it on return to 3D.

The [Rust contact solver](../web/src/glass.rs) tracks a 390 × 234 × 7 mm sheet in the moving chest frame. **Depth** sets a fraction of the travel available for the current angle, pose and fit. Smaller fits have a shorter stroke so the surface has room to spread. At each step, the solver computes the distance of 38 moving landmarks from the inner face. Points at the face can slide along it. Points beyond the rim can curve around the edge. Springs carry the displacement through release. The arm rig anticipates the next 0.2 seconds of motion and turns the shoulders to clear the sheet. A hand can lift from the table or floor while the pane is present.

After skinning, the [surface pass](../web/glass.js) checks the torso, garment, straps and skirt against the same plane. The [volume correction](../web/pressure.js) spreads displaced material along the face and limits that correction to avoid folding the mesh. The dark patch follows the gap between the surfaces. It does not measure contact force. Extreme poses can still lose volume. This is an animation layer on the fitted NatuPy trajectory. The source comparison in Validation runs separately.

The [regression tests](../web/test/glass.test.mjs) check release across all ten avatar fits, triangle intersections, moving arms, camera occlusion, scrubbing, cancelled gestures and recorded playback. Run `npm run build --prefix web` and then `node --test web/test/glass.test.mjs` after installing the [build prerequisites](../README.md#build-the-static-site).

## Fitting one photo

Open [Jersey](https://nasdin.github.io/NatuRust-Nedo/?photo=jersey#lab), choose **Rest** and let the graph settle. Compare **Original** with **Photo**. A settled surface samples the original texture at its original coordinates. Press one side in **Split** to see the same correction on the mesh and on the shirt.

1. **Locate the torso.** The [worker](../web/photo-worker.js) runs a local pose detector on a copy with a 768 px long edge. The application uses shoulder, arm, hand and hip landmarks and a person mask. It discards the detector after one inference. The display texture can be up to 2,560 px on its long edge.
2. **Fit a local frame.** The [placement code](../web/photo-fit.js) computes the shoulder midpoint, span and roll in source pixels. For an upright frontal pose with shoulder span *s*, the initial centre lies 0.397 × *s* below the midpoint. Its width is 1.02 × *s* and its height is 0.78 × *s*. These are adjustable starting proportions. Estimated yaw compensates for the shorter projected shoulder line. Pitch and hip position shift the centre during a lean.
3. **Check visibility.** The fitter samples 20 interior positions per side. Each side needs at least seven usable samples. The mask and estimated arm paths reduce movement where the garment meets the background or an arm crosses it. Crops, loose clothes and foreshortening can still mislead the fit. Use **Align** to correct it. Multiple detected people require a new photo.
4. **Move the surface.** The [Rust projection](../film/src/mesh/photo.rs) binds a 49 × 41 curved panel to 19 controls on each side. It rotates changes from the resting surface into the estimated camera frame, limits stretch near fixed edges and checks the orientation of all 3,840 triangles. Each frame samples the original image again, so resampling errors cannot accumulate. **Motion strength** scales the visible response after the solver step.
5. **Interact.** [Picking](../web/photo-grid.js) finds a nearby visible vertex on the moving panel and its dominant control. The [view](../web/photo-view.js) maps drag distance back through the camera and the roll, yaw and pitch of the fit. The live Rust contact solver handles pressure, independent holds and release. The graph and CSV report the simulated displacements before projection.

Photo mode estimates placement only. The motion presets drive this region in the original view. For full-body movement, new camera angles or an independently simulated satin neckline, switch to the 3D avatar. The [projection tests](../web/test/photo.test.mjs) check identity at rest, protected regions, triangle areas and two simultaneous contacts. They do not establish anatomical accuracy for a particular subject.

## One frame through the rig

| Stage | What it computes |
| --- | --- |
| [Fit](../film/src/avatar.rs) | NatuPy supplies 19 landmarks on one side of the thorax. The other side is mirrored. The 750 mL preset blends the two adjacent fits at both rest and runtime. It is an animation input. A camera view cannot determine a volume or cup size. |
| [Skeleton](../web/exercise.js) | A single [character](../tools/build_avatar.py) carries the same skin, joint weights and fitted surface through every preset. Exercise changes the bone transforms. During Satin and Wipe, the [elbow solve](../film/src/reach.rs) uses the wrist targets and the character’s arm lengths. |
| [Body](../web/src/body.rs) | The [host](../web/body.js) samples the bone paths at about 40 Hz in a camera-independent frame, differentiates their positions and rotates gravity into the local frames. Fourteen tetrahedral patches cover the shoulders, upper arms, forearms, abdomen, back, hips, thighs and calves. Each has three anchored vertices and one mobile vertex. A separate field takes live acceleration from dragging, Shake and pose changes. |
| [Contact](../film/src/tissue.rs) | In every preset the posed arms drive two damped responses per side. The deeper response leads the surface. A [cage](../film/src/flesh.rs) joins each side’s 19 controls to one interior point with 23 tetrahedra. Four relaxation steps redistribute deformation. The central contact plane can move with the reach. |
| [Fabric](../web/src/panel.rs) | A 15 × 7 panel has 168 triangles and bending constraints on shared edges. The straps and waist constrain the panel while the centre can hang. Stretch, bending and sliding contact use the [elastic energy terms](../film/src/elastic.rs). The 75-point [trim](../web/src/neckline.rs) has its own dynamics. |
| [NeDO](../web/src/refine.rs) | Once per displayed sample, one learned graph pass proposes corrections to 14 body nodes, 38 chest nodes and 21 coarse fabric controls. A local quadratic check discards uphill directions. Step limits are 1.3 mm for the body, 2 mm for the chest and 3 mm for the fabric. The fabric basis preserves the three fixed edges. |
| [Surface](../web/athlete.js) | Interpolation spreads the motion over the dense mesh. Every preset samples the [posed arm triangles](../web/contact.js) and [balances the volume swept by each side](../web/pressure.js). The [cowl](../web/satin.js) drapes over the surface. The [hem](../web/hem.js) fits the moving thighs in pelvis coordinates. Fitted cuts have less room to slide. [Straps](../web/straps.js) follow the moving neckline at both ends and wrap a series of cross sections over the shoulder. |

The **NeDO** switch affects the learned pass alone. Gravity, the fitted model, the elastic predictors, contact projection and the garment remain active. Keeping the steps separate lets you compare the same sample without advancing time. On a recorded take the live offsets, arm contact, motion, drape, camera and NeDO selection travel with the frame. The map and other inspection overlays stay out of the clean video.

## One rig for every shot

[The arm solver](../film/src/reach.rs) uses the same contact frame in Rust and in the 3D view. Satin and Wipe start with the same torso transform, table height, planted feet and perspective lens. Both solve the collarbones and elbows from the wrist targets. The resulting upper-arm angles drive NatuRust, and the same segments press against the surface. Wipe keeps one hand planted while the towel travels 267 mm across the table. The wider reach changes pressure and drape. Run, Walk and Push-up read six joint positions from compact tracks sampled on the posed character. The remaining poses use the rig’s arm spread and swing. A switched-off motion path follows the manual pose. To refresh the little-endian tracks at 1/32 mm precision after a rig change, run `node tools/pack_arms.mjs` after the web build, then rebuild the WASM module.

[Seeking](../web/timeline.js) restores a solver checkpoint and integrates forward to the requested sample. The cache includes the physical settings and reuses samples across camera changes. [Facial controls](../web/src/expression.rs) use elapsed clip time. A blink can span multiple steps, and the gait loop does not restart the expression clock. Rest holds the face still. A take records the expression along with the posed body. The perspective [Face camera](../web/stage.js) targets the posed skull after skinning, leaving space for the bun as the head bends. Panning and body gestures remain independent of that target. Both the live view and the video renderer use the same calculation.

The [hand fit in Rust](../web/src/fingers.rs) starts with a rig that has one bone per hand. It fits two surfaces in the palm frame, one with the fingers curled and one with the pads supported. [Coincident vertices](../web/fingers.js) share a constraint across texture seams. The fingers curl with the stride in Run and Walk. In Wipe, Satin and Push-up the pads spread against the towel, table or floor. These are two blended shapes, so the digits cannot grasp objects independently.

[Foot support](../web/sole.js) uses the actual heel and forefoot vertices. In Bounce, Dance, Lean and Turn, a rolling heel keeps the knee within reach. Run and Walk preserve the animated toes and use a two-bone adjustment for the stance leg. That lets the runner leave the ground without shifting the torso to correct a foot.

## Where the skin meets a moving joint

A wrist can hit its target while the surface above it caves in. When two bones rotate relative to each other, averaging their transforms compresses the skin perpendicular to the rotation axis. For a vertex split between two bones with weights *a* and *b*, the squared radial scale is `1 − 4ab sin²(θ/2)`. A [bounded correction](../web/joints.js) restores part of the lost radius before the mesh is posed. It affects both shoulders, elbows, wrists and knees. The hand targets and bone lengths stay fixed.

Around the underarm, the [fitter](../web/surface.js) treats two distances differently. A point close to a landmark follows the rigid thorax frame. The displacement from the solver spreads farther around the ribs, so a backward swing has room to compress the surface. A smooth minimum of the 19 distances on each side avoids a crease where two landmarks are equally close. The measured points still use the original interpolation.

## How light follows the skin

[Pose-dependent shadows](../web/occlusion.js) use 31 spheres attached to the skeleton to estimate how much sky each patch can see. Turn a forearm across the torso to see the light fall off between the two surfaces. Where the key light shines through a thin edge, the shader samples its shadow map at 3.3, 7.8 and 16 mm along the light ray. This adds warmth to backlit ears and fingers.

**Surface relief.** The [material field](../web/dermis.js) uses three projections in the resting coordinates of the mesh. Its pores, pigment and fine lines stay on the same patches as the character moves. At 100% detail the [vertex shader](../web/skin.js) displaces the fitted surface by −0.066 to +0.093 mm along the resting normal. It uses a filtered texture so individual pores never pull whole triangles out of shape. Finer ridges and grooves perturb the shading normals. Compression at the elbow, wrist and knee deepens local creases. Stretch softens them.

**Scattering.** The [diffusion pass](../web/diffusion.js) stores diffuse light and depth at reduced resolution. A second pass projects three rings of samples onto the local tangent plane. Their weights integrate a two-exponential profile with artist-selected distances of 1.32, 0.56 and 0.28 mm for red, green and blue. The shader rejects depth discontinuities and non-skin samples, then normalizes the surviving weights for each channel. A nearby strap can shade the skin without staining it the colour of the fabric. The extra pass switches off below 240 render pixels in height and at zero scattering.

**Reflections.** Two GGX lobes share the reflected light. The broader lobe reads the underlying surface. The tighter lobe follows a thin, uneven sheen. Dryness, local tension and wet areas vary their roughness and relative strength. The material stores both pore slopes and their squared magnitude in a mipmapped texture. When several pores project onto one pixel, their unresolved slope variance broadens the highlight. Reflections stay out of the diffuse blur.

**Lighting and camera.** [Window, Softbox and Sunset](../web/lighting.js) coordinate the key light, wall bounce, rim light, sky and backdrop. [The camera](../web/optics.js) composes the lit figure in linear light. The Face camera follows the eye plane, while Close-up shares focus between the face and torso. Depth limits blur at foreground edges. A small halo around bright reflections, edge falloff, highlight roll-off and fixed dithering complete the image. Exposure works independently of this finish.

The face, shoulders, hands, legs and feet use the same material across every movement and outfit. [Hair](../web/hair.js), [brows and lashes](../web/fringe.js) follow the head. [Contact shadows](../web/contact-shadows.js) follow the palms and feet. Mannequin and Tape keep the same lighting, facial features, skin and shorts. Neutral covers and adhesive strips track the fitted surface in rest coordinates. Sunset is the default. Mesh and measurement views bypass the camera effects. These rendering choices illustrate how light might behave on a character. They cannot predict a particular person’s appearance or the mechanics of living skin.

## How the fabric moves

On the [front panel](../web/satin.js), the renderer measures how the two thread directions shorten and shear after the simulation step. It accounts for the curved pattern edge. The folds deepen in compression and soften as the fabric pulls taut. Their amplitude uses the small-slope approximation for a sinusoidal fold, `wavelength × √shortening / π`. The extra ease, fold locations and directional highlights are visual choices. Cloth and skin have independent geometry. At the waist the skirt shares the bodice’s posed boundary positions and normals so a highlight can cross the seam.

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

Continuous integration runs the long sweep. It checks 3,010 samples across the ten other presets at 750 mL, plus all 336 Satin display frames at both 750 and 984.55 mL with the initial support, softness and damping. It integrates normal motion on the actual skin triangles independently of the pressure algorithm. The tolerance is 0.001 mL of **change** per side in the fitted frame. This says nothing about the absolute anatomical volume. Extreme pointer loads can reach the correction limit. The [registration tests](../web/test/registration.test.mjs) check anchors, wrists, garment seams and sampled arm and hip intersections. The [cloth tests](../web/test/cloth.test.mjs) also rotate a flat pattern to check that camera motion cannot create folds. The smallest horizontal clearance between the towel and the edge of the tabletop was 14.6 mm over 2,280 samples of Satin and Wipe. The live and recorded views must apply the same pan to the table and character. These checks cannot rule out clipping at every pose or manual setting.
