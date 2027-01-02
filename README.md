<h1 align="center"><img src="assets/icon.svg" width="34" alt=""> NatuRust – NeDO</h1>

<p align="center">
  <strong>Grab the mesh. Let go. Watch the fabric catch up.</strong><br>
  Real-time breast, body and fabric simulation in Rust and WebAssembly.
</p>

<p align="center">
  <a href="https://nasdin.github.io/NatuRust-Nedo/?view=split&amp;motion=satin&amp;volume=750#lab"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/demos/avatar-still.webp"><img src="assets/demos/avatar.webp" width="46%" alt="3D avatar — move between the satin mesh and the dressed character in Motion Lab"></picture></a>
  <a href="https://nasdin.github.io/NatuRust-Nedo/?photo=jersey#lab"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/demos/photo-still.webp"><img src="assets/demos/photo.webp" width="46%" alt="One photo — try the fitted mesh on a jersey portrait"></picture></a>
</p>

<p align="center">
  <a href="https://nasdin.github.io/NatuRust-Nedo/?view=split&amp;motion=satin&amp;volume=750#lab"><strong>Motion Lab</strong></a> ·
  <a href="https://nasdin.github.io/NatuRust-Nedo/?glass=loop&amp;motion=rest&amp;outfit=top&amp;frame=contact&amp;view=solid#lab"><strong>Glass</strong></a> ·
  <a href="https://nasdin.github.io/NatuRust-Nedo/?photo=jersey#lab"><strong>One photo</strong></a>
</p>

Move the 3D avatar or fit the mesh to a single photo. The Rust solver runs in your browser. Your photos and recordings stay on your device.

<p align="center">
  <a href="https://nasdin.github.io/NatuRust-Nedo/motions.mp4">Watch the 11-motion reel</a> ·
  <a href="#see-how-fabric-moves">Cloth study</a> ·
  <a href="#record-a-clip">Record a clip</a> ·
  <a href="comfyui/README.md">ComfyUI export</a> ·
  <a href="#check-the-motion-against-the-source">Physics</a> ·
  <a href="#try-the-native-port">Rust</a>
</p>

## See how fabric moves

<p align="center">
  <a href="https://nasdin.github.io/NatuRust-Nedo/layered-cloth.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/demos/layered-cloth-still.webp"><img src="assets/demos/layered-cloth.webp" width="79%" alt="A rotating view of a gathered blouse with moving puff sleeves, straps and a laced corset"></picture></a>
  <br>
  <a href="https://nasdin.github.io/NatuRust-Nedo/?outfit=blouse&amp;motion=pulse&amp;view=solid&amp;light=window&amp;lightDirection=-50&amp;elevation=32&amp;volume=859.93&amp;softness=1&amp;damping=0.6&amp;support=none&amp;tab=fit#lab"><strong>Open the same fit</strong></a> ·
  <a href="https://nasdin.github.io/NatuRust-Nedo/layered-cloth.mp4">Watch the 15 s turntable</a> ·
  <a href="assets/demos/layered-cloth.csv">360 frames of data</a>
</p>

**Follow the top of the laces.** During a 2 Hz bounce, the blouse travels **35.6 mm** vertically and the corset seam travels **4.8 mm**, both relative to the chest. Switch to the clay pass at [0:06](https://nasdin.github.io/NatuRust-Nedo/layered-cloth.mp4#t=6) to see the shape of the folds without the weave.

The [layered clothing study](docs/clothing.md) follows [symplect3d’s experiment](https://github.com/tuzuminami/symplect3d/blob/main/prompts/dressed-softbody-tips.ja.md) with our Rust solver and avatar. After the [web build](#build-the-static-site), run `node tools/measure-blouse.mjs --check --summary` to reproduce the simulated motion and check the sampled triangles.

## Try it in 30 seconds

**[Grab the mesh](https://nasdin.github.io/NatuRust-Nedo/?motion=rest&outfit=bra&frame=close&view=split#lab)** and pull one side up. Let go. Press **Squeeze** once, then lower **Fit → Damping** and press it again. How many times does the surface rebound before it settles?

<p align="center">
  <a href="https://nasdin.github.io/NatuRust-Nedo/?motion=rest&amp;outfit=bra&amp;frame=close&amp;view=solid#lab"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/demos/touch-still.webp"><img src="assets/touch.gif" width="49%" alt="Change size, then drag and release a point on the 3D character"></picture></a>
  <a href="https://nasdin.github.io/NatuRust-Nedo/?motion=jump&amp;outfit=sports&amp;view=split&amp;map=area#lab"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/demos/motion-map-still.webp"><img src="assets/motion-map.gif" width="48%" alt="Running, jumping and doing a push-up with orange stretch and blue compression on the skin"></picture></a>
</p>

**[Catch a landing](https://nasdin.github.io/NatuRust-Nedo/?motion=jump&view=split&outfit=sports&map=area#lab).** Scrub across touchdown to freeze the pose. Orange shows stretch and blue shows compression. Toggle **Fit → NeDO** to see what the learned correction changes on that frame.

**[Follow the satin](https://nasdin.github.io/NatuRust-Nedo/?motion=satin&view=split&volume=750#lab).** Watch the [amber neckline](assets/interactive.gif) beside the same pose in Sunset lighting. Drag the background to see the folds from the side.

**[Can fabric move the body?](https://nasdin.github.io/NatuRust-Nedo/?motion=satin&outfit=dress&view=solid&frame=beauty&tab=fit&slack=0.08&graph=force&light=sunset#lab)** Pause the reach and toggle **Fit → Cloth feedback**. On the left the dress follows the body. On the right it pushes back. Both runs use the same 750 mL fit, 8% drape, Sunset light and no added support.

<p align="center">
  <a href="https://nasdin.github.io/NatuRust-Nedo/?motion=satin&amp;outfit=dress&amp;view=solid&amp;frame=beauty&amp;tab=fit&amp;slack=0.08&amp;graph=force&amp;light=sunset#lab"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/demos/cloth-feedback-still.webp"><img src="assets/demos/cloth-feedback.webp" width="612" alt="Two synchronized Satin runs comparing one-way and two-way contact. The graph tracks the distance between corresponding N3 landmarks in millimetres."></picture></a><br>
  <a href="https://nasdin.github.io/NatuRust-Nedo/?motion=satin&amp;outfit=dress&amp;view=solid&amp;frame=beauty&amp;tab=fit&amp;slack=0.08&amp;graph=force&amp;light=sunset#lab"><strong>Try the force plot</strong></a> ·
  <a href="https://nasdin.github.io/NatuRust-Nedo/cloth-feedback.mp4">Watch the 5 s MP4</a> ·
  <a href="assets/demos/cloth-feedback.csv">Get the data</a> ·
  <a href="docs/deformation.md#cloth-feedback">How it works</a>
</p>

The graph under the video shows how far each simulated **N3** point shifted between runs. The largest left-side shift was **11.9 mm**. The live plot shows the force in newtons. These values describe the animation model.

**[Press the glass](https://nasdin.github.io/NatuRust-Nedo/?glass=1&motion=rest&outfit=top&frame=contact&view=solid#lab).** Hold the pane against the character, slide it to one side and let go. Watch the contact patch flatten and the fabric rebound. Try **Split** to see the same press on the mesh and the finished surface.

<p align="center">
  <a href="https://nasdin.github.io/NatuRust-Nedo/?glass=loop&amp;motion=rest&amp;outfit=top&amp;frame=contact&amp;view=solid#lab"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/demos/glass-still.webp"><img src="assets/demos/glass.webp" width="508" alt="A clear pane presses the fitted top from the front, then from the left and right. The fabric springs back between presses."></picture></a><br>
  <a href="https://nasdin.github.io/NatuRust-Nedo/?glass=loop&amp;motion=rest&amp;outfit=top&amp;frame=contact&amp;view=solid#lab"><strong>Play the loop</strong></a> ·
  <a href="https://nasdin.github.io/NatuRust-Nedo/?glass=1&amp;motion=rest&amp;outfit=top&amp;frame=contact&amp;view=split#lab">Move the glass</a> ·
  <a href="https://nasdin.github.io/NatuRust-Nedo/glass.mp4">Watch the 5 s MP4</a> ·
  <a href="docs/deformation.md#press-a-glass-pane">How contact works</a>
</p>

<details>
<summary><strong>Compare three outfits, explore the controls and see the starting settings</strong></summary>

**Same motion, same person.** Follow the hand across the table, then watch the shoulders as it moves back. All three recordings use Wipe, the Portrait camera, Sunset lighting and no added support. The satin can push back on the body. Tape and Mannequin add no fabric load.

<p align="center">
  <a href="https://nasdin.github.io/NatuRust-Nedo/wardrobe.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/demos/wardrobe-still.webp"><img src="assets/demos/wardrobe.webp" width="716" alt="Synchronized Wipe recordings in a satin dress, coloured tape and neutral mannequin covers"></picture></a><br>
  <a href="https://nasdin.github.io/NatuRust-Nedo/wardrobe.mp4"><strong>Watch the 5 s MP4</strong></a> ·
  <a href="https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&amp;frame=portrait&amp;view=solid&amp;fabric=ruby&amp;outfit=dress#lab">Satin dress</a> ·
  <a href="https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&amp;frame=portrait&amp;view=solid&amp;fabric=ruby&amp;outfit=tape#lab">Tape</a> ·
  <a href="https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&amp;frame=portrait&amp;view=solid&amp;fabric=ruby&amp;outfit=form#lab">Mannequin</a>
</p>

| Try | How |
| --- | --- |
| Touch | Drag a point, hold both sides with two fingers or drag the torso to move the body. |
| Glass | In a 3D view, click **Glass** or focus the viewer and press **G**. Set **Depth** and **Angle**. **Press** holds the pane until **Release**. Shift + arrows slide it in 10 mm steps. |
| Camera | Shift-drag to pan. Pinch or scroll to zoom up to 4×. Select **Reset camera** or press **Home**. |
| Keyboard | Focus the viewer. Use **J** to shake, **K** to squeeze, **Space** to pause, arrows to orbit and **+** or **−** to zoom. |
| Motion map | [Travel](https://nasdin.github.io/NatuRust-Nedo/?motion=satin&view=split&map=1#lab) shows displacement in mm before skeletal rotation. [Area](https://nasdin.github.io/NatuRust-Nedo/?motion=jump&view=split&outfit=sports&map=area#lab) shows local stretch and compression up to ±30%. |
| Wardrobe | Compare [Satin](https://nasdin.github.io/NatuRust-Nedo/?motion=rest&frame=portrait&view=solid&outfit=dress#lab), [Tape](https://nasdin.github.io/NatuRust-Nedo/?motion=rest&frame=portrait&view=solid&outfit=tape#lab) and [Mannequin](https://nasdin.github.io/NatuRust-Nedo/?motion=rest&frame=portrait&view=solid&outfit=form#lab) in the same held pose. Tape adds coloured strips and Mannequin uses neutral covers. The model, camera, skin and lighting stay the same. |
| Support | Change the fitted response while keeping the garment, drape, camera and lighting. |
| Plot | Track a point, compare centre and side trim gaps, or measure cloth force per side. **CSV** saves up to three seconds before display corrections. |
| NeDO | Compare the same pose with the learned correction on or off. Pick 1, 3, 5, 15 or 30 iterations. The default is 5. |

Motion Lab opens on **Satin** under **Sunset** lighting. The 14-second reach has 336 frames at 24 fps, with 120 solver steps per second. The final four seconds of the [visual reference](https://x.com/YishenBuilds/status/2138623095468589199) play at half speed. The lab plays the whole motion at normal speed.

Motion Lab starts at **750 mL per side**, **Support → None**, **Softness 1.50** and **Damping 1.00**. **Reset** restores the lab defaults.

</details>

## Animate one photo

[**Try Jersey**](https://nasdin.github.io/NatuRust-Nedo/?photo=jersey#lab) · [Lean](https://nasdin.github.io/NatuRust-Nedo/?photo=table#lab) · [Close-up](https://nasdin.github.io/NatuRust-Nedo/?photo=silk#lab) · [5 s export](https://nasdin.github.io/NatuRust-Nedo/photo-take.mp4)

The browser finds the shoulders, estimates the torso angle and fits a curved mesh. [Watch the mesh and shirt move together](assets/photo.gif) while the face and background stay still. The [sample portrait](web/media/jersey.png) depicts a fictional adult created with OpenAI ImageGen.

1. **Bring a photo.** Tap **Upload photo** or **Replace photo**, confirm permission and choose a photo of one clothed adult. A front view showing both shoulders and the waist works best. JPEG, PNG, WebP, HEIC, HEIF and AVIF are supported up to 16 MB.
2. **Check the mesh.** In **Align**, drag the centre, resize a corner or rotate the orange handle. Tap **Apply fit** below the image. If the detector fails to load, tap **Retry detection** to keep the same photo or **Place by hand** to skip detection.
3. **Make it move.** Tap **Play** if motion starts paused. Switch from **Bounce** to **Rest**, drag one side and release. Try **Shake**, then **Run**. Adjust **Fit → Motion strength** or switch to **Original** for comparison.
4. **Keep the take.** Select **Photo → Record view · 5 s**. Keep the tab visible. Save the MP4 or WebM before replacing the photo, recording again or leaving the lab.

Your photo stays in the tab. The first fit downloads about 17 MB of detector files. If your browser can't open a large HEIC, use a JPEG or a HEIC up to 13 MP. You set the size and softness. A single photo cannot establish cup size or tissue properties. [How the fit works](docs/deformation.md#fitting-one-photo) · [Download the sample MP4](assets/photo-take.mp4)

## One avatar, 13 motions

Try [**Pulse**](https://nasdin.github.io/NatuRust-Nedo/?outfit=blouse&motion=pulse&view=solid&light=window&lightDirection=-50&elevation=32&volume=859.93&softness=1&damping=0.6&support=none&tab=fit#lab) to isolate the fabric response, then [**Counter in satin**](https://nasdin.github.io/NatuRust-Nedo/?motion=counter&outfit=dress&view=solid&light=window#lab) for a three-stroke reach. The earlier reel covers the other 11 motions.

[**55-second reel**](https://nasdin.github.io/NatuRust-Nedo/motions.mp4) · [Captions](assets/motions.vtt) · [Camera setup](docs/recording.md#compare-two-cameras)

Try [**Dance**](https://nasdin.github.io/NatuRust-Nedo/?motion=dance&view=solid#lab) or [watch the 14-second loop](https://nasdin.github.io/NatuRust-Nedo/dance-loop.mp4). Two peace signs lead into a full turn, then the hips and shoulders swing in opposite directions. Switch to [Full body](https://nasdin.github.io/NatuRust-Nedo/?motion=dance&view=solid&frame=full#lab) to see the pivot. Dance shares Satin’s **750 mL per side** default and keeps your fit when you switch motions.

Switch between [Satin](https://nasdin.github.io/NatuRust-Nedo/?motion=satin&view=solid#lab) and [Wipe](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&view=solid#lab) in Close-up. Both start at the same table with the same lens, fitted body and shoulder rig. Watch how a wider reach changes the folds. Your fit, outfit and fabric settings stay with you across all 13 motions.

Follow the towel in [Table view](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&outfit=top&frame=table&view=solid&fabric=lagoon&orbit=-6#lab), catch both feet off the ground in [Run](https://nasdin.github.io/NatuRust-Nedo/?motion=run&outfit=sports&frame=full&view=solid&fabric=ruby&orbit=57#lab), then [run in satin](https://nasdin.github.io/NatuRust-Nedo/?motion=run&outfit=dress&view=split#lab) to see the hem swing over the knees.

<details>
<summary><strong>Explore the lighting and download the motion studies</strong></summary>

Pause the [walk](https://nasdin.github.io/NatuRust-Nedo/?motion=walk&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=window&sweep=1&lightDirection=-69&elevation=22#lab) with **Sweep light** on. Lower **Subsurface scattering** and watch the cheek. Turn **Skin detail** down to see how the highlights change.

**GIFs** · [Moving light](assets/skin.gif) · [Table wipe](assets/wipe.gif) · [Running stride](assets/stride.gif)

| Study | Jump straight to a scene | Download |
| --- | --- | --- |
| [11 motions](https://nasdin.github.io/NatuRust-Nedo/motions.mp4) | [Push-up](https://nasdin.github.io/NatuRust-Nedo/motions.mp4#t=15) · [Bounce](https://nasdin.github.io/NatuRust-Nedo/motions.mp4#t=20) · [Dance](https://nasdin.github.io/NatuRust-Nedo/motions.mp4#t=25) · [Satin](https://nasdin.github.io/NatuRust-Nedo/motions.mp4#t=50) | [MP4](assets/motions.mp4) · [Captions](assets/motions.vtt) |
| [Lighting study](https://nasdin.github.io/NatuRust-Nedo/skin.mp4) | [Three lights](https://nasdin.github.io/NatuRust-Nedo/skin.mp4#t=0) · [Skin detail](https://nasdin.github.io/NatuRust-Nedo/skin.mp4#t=5) · [Moving fabric](https://nasdin.github.io/NatuRust-Nedo/skin.mp4#t=10) | [MP4](assets/skin.mp4) · [Captions](assets/skin.vtt) |

[Recreate the nine lighting shots](docs/recording.md#compare-lighting) or open **Guide** in Motion Lab for the chapter controls.

</details>

## Record a clip

**For a complete take**, open [Counter in satin](https://nasdin.github.io/NatuRust-Nedo/?motion=counter&outfit=dress&view=solid&light=window#lab) and choose **Full cycle · 9.4 s → Export avatar · 9.4 s**. Motion Lab renders 226 frames at 608 × 896, even when paused. The camera stays where you put it. For a wireframe guide use **Mesh**.

[Watch the 3D guide](assets/demos/counter-guide.mp4) · [See the moving outlines](assets/demos/counter-outlines.webp) · [See the portrait](web/media/counter.png)

| After recording | What controls the shot | Start with the satin example |
| --- | --- | --- |
| **Wan ZIP** · 9.4 s | The browser traces the motion. Wan 2.1 VACE follows the outlines. | [Get the ZIP](https://nasdin.github.io/NatuRust-Nedo/counter-wan.zip) · [Setup](comfyui/wan.md) |
| **ComfyUI ZIP** · 5 or 9.4 s | MiniMax H3 takes the full 3D video as a reference. | [Get the ZIP](https://nasdin.github.io/NatuRust-Nedo/counter-example.zip) · [Setup and optional HD pass](comfyui/counter.md) |

**Already rendered in ComfyUI?** Open `compare.html` in the extracted ZIP and select the MP4 with **Choose result**. Scrub both clips together or step one frame at a time. The [offline viewer](comfyui/README.md#compare-in-your-browser) works in all three kits.

**Render and compare in one command.** After [model setup](comfyui/README.md#install-the-models), start ComfyUI and run `python run.py --run --review take-01` inside either 9.4 s kit. The [review folder](comfyui/README.md#save-a-video-and-a-comparison-together) contains the MP4 and a synchronized comparison you can open offline.

**For a live recording**, try the following.

1. Open [Wipe in Mesh view](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&view=mesh&frame=table&outfit=top&fabric=lagoon#lab) and choose your camera.
2. If paused, press **Play**. Select **Live · 5 s → Record mesh · 5 s**. Keep the tab visible while you move the camera, drag the avatar or press the glass.
3. Save the **MP4** or **WebM**. A five-second take is 576 × 768. **Live · 9.4 s** records at 608 × 896. Both run at 24 fps and omit the controls. Choose **Solid** to record a shaded avatar. Split exports the solid side.

**Use your own character.** Unzip one kit, copy its two inputs to `ComfyUI/input/` and open the top-level JSON. Replace the portrait in **Load Image**, edit the prompt and run on your GPU. Both 9.4 s kits include a local setup check with `python run.py`. Check [MiniMax’s territorial restrictions on H3 outputs](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) before use or sharing.

[**Try the Wipe ZIP**](https://nasdin.github.io/NatuRust-Nedo/motion-example.zip) · [Mesh MP4](assets/demos/naturust-mesh.mp4) · [ComfyUI setup and prompts](comfyui/README.md) · [RTX 4070 Ti test](comfyui/README.md#what-happened-in-the-wipe-test)

Photo mode uses **Record view · 5 s** to capture the visible canvas, including the mesh if you select it. [Recording tips and camera comparisons](docs/recording.md)

## Check the motion against the source

[NatuPy](https://github.com/mino-minomushi/NatuPy) predicts movement at 19 points per side from chest motion. NatuRust brings that solver to the command line and WebAssembly. The 3D rig runs the trained [NeDO](https://github.com/zhojyu/nedo) optimizer on [14 body controls, 38 chest landmarks and 105 fabric nodes](docs/deformation.md#what-comes-from-nedo). The blouse adds [two 40-node sleeve grids](docs/clothing.md#how-the-layers-work). The rig and contact model are specific to this project.

**Does the port match Python?** Rust and NatuPy produced 216 byte-identical CSVs across 42,048 frames. Both native Rust and WebAssembly matched 16,416 reference coordinates within 0.000001 mm.

**Where does the prediction miss?** [Scrub the unseen run to 0.204 s](https://nasdin.github.io/NatuRust-Nedo/?case=run_unseen&volume=400&support=none#validation). At point **N3**, Rust predicts 7.21 mm below rest while the finite element reference puts it 8.19 mm above. That’s the biggest vertical gap for this point in the run.

[![Vertical displacement of N3. The solid orange Rust trace and dashed cyan reference differ by 15.40 mm at 0.204 seconds.](assets/demos/unseen-run.png)](https://nasdin.github.io/NatuRust-Nedo/?case=run_unseen&volume=400&support=none#validation)

Over the full lap, vertical travel is **61.08 mm** in Rust and **57.37 mm** in the reference. The root-mean-square error across all 57 coordinates is 2.891 mm.

<details>
<summary><strong>Replay settings and limits of the evidence</strong></summary>

The replay scores lap four after warm-up at 400 mL per side, with no support and both softness and damping set to 1.00. It excludes NeDO display corrections. Select **Export CSV** to get both traces.

The study simulated one body and supplied no measured human trajectories. Six of the [52 cases](validation/results.csv) carry quality warnings. The sports support model can underestimate running motion. [Validation method](docs/validation.md) · [Joint and shoulder checks](docs/validation.md#joint-shape-and-shoulder-checks)

</details>

## Try the native port

The workspace selects [Rust 1.101.0](https://doc.rust-lang.org/stable/releases.html#version-11010-2026-12-24) through rustup. The 36 fitted coefficient sets compile into the binary. The library runs without Python, a graphics device or a network connection.

```sh
git clone https://github.com/Nasdin/NatuRust-Nedo.git
cd NatuRust-Nedo
cargo run --locked --release -- validation/run_unseen.csv --volume 400 --condition none --adult -o motion.csv
cargo run --locked --example character
```

The CSV command runs one pass and writes time plus 57 displacements in millimetres. Use `--side R` for the mirrored side. To reproduce the warmed-up comparison above, run `cargo run --locked --release --example validate -- --check`.

<details>
<summary><strong>Use the solver in a Rust game or animation</strong></summary>

Depend on `naturust` with `default-features = false`. Here’s a single change in vertical acceleration. See the [complete character example](examples/character.rs) for a time loop.

```rust
use naturust::{AT_REST, Config, SwayModel};

fn main() -> Result<(), naturust::Error> {
    let mut model = SwayModel::new(400.0, "none", Config::adult())?;
    model.step(1.0 / 60.0, AT_REST, 0.0)?;
    let mut drive = AT_REST;
    drive[1] = -14.0;
    let moved = model.step(1.0 / 60.0, drive, 0.0)?;
    println!("{:?} mm", moved["N3"].map(|x| x * 1000.0));
    Ok(())
}
```

</details>

<details>
<summary><strong>Verification commands</strong></summary>

These commands test the workspace and reproduce the 52 comparison rows and 288 tuning rows.

```sh
cargo test --locked --workspace --all-targets
cargo run --locked --release --example validate -- --check
cargo run --locked --release --example tuning -- --check
```

[Reproduce the Python comparison](docs/validation.md#optional-direct-comparison-with-python)

</details>

## Build the static site

Use Node 24 and rustup. The pinned toolchain includes the WebAssembly target.

```sh
npm ci --ignore-scripts --prefix web
npm run build --prefix web
npm test --prefix web
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Open [localhost](http://127.0.0.1:8080/). Use WebGL 2 for the full avatar and photo view. Recording uses WebCodecs with H.264 for MP4 or VP9 for WebM. To host it elsewhere, serve the contents of `dist/` over HTTPS. No application server is needed.

## Scope and credit

For adult character animation only. The 750 mL setting interpolates two of the nine fitted sizes. The right side mirrors the left fit. Touch, the skeleton and the garment are animation extensions. [What the model can tell you](docs/validation.md#what-is-on-the-screen)

Based on [NatuPy by るー](https://github.com/mino-minomushi/NatuPy/tree/1a670c3200bfa291daf37f8d082a164c81fd90ea). See the [original technical report](https://github.com/mino-minomushi/NatuPy/blob/1a670c3200bfa291daf37f8d082a164c81fd90ea/paper/NatuPy_paper_en.pdf), [MIT license](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md). The browser uses the [NeDO checkpoint and elastic energy models](docs/deformation.md#what-comes-from-nedo) under [Apache 2.0](film/data/NeDO-LICENSE.txt). The dressed avatar is adapted from [Grab3D’s CC0 Woman Base Mesh](https://grab3d.com/models/characters/woman-base-character/).
