<img src="assets/icon.svg" width="52" alt="">

# NatuRust – NeDO

**Explore 11 movements on a 3D character or [animate one photo](#animate-one-photo).** Scrub a landing, turn the camera or follow the lag between an arm, soft tissue and satin during a table wipe. The Rust simulation runs in your browser. You can drag the mesh and record the response.

[**Open Motion Lab**](https://nasdin.github.io/NatuRust/) · [**Try a photo**](https://nasdin.github.io/NatuRust/?photo=jersey#lab) · [Light study](https://nasdin.github.io/NatuRust/?motion=walk&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=window&sweep=1&lightDirection=-69&elevation=22#lab) · [**Watch the 78-second walkthrough**](https://nasdin.github.io/NatuRust/walkthrough.mp4) · [AI close-up](https://nasdin.github.io/NatuRust/?shot=silk&view=split#film) · [Video Studio](https://nasdin.github.io/NatuRust/#studio) · [ComfyUI kit](https://nasdin.github.io/NatuRust/naturust-comfyui.zip)

[![Screen recording of the same satin reach in the garment mesh and solid 3D views](assets/interactive.gif)](https://nasdin.github.io/NatuRust/?view=split&motion=satin&volume=750#lab)

NatuRust combines an independent Rust port of [NatuPy](https://github.com/mino-minomushi/NatuPy) with a browser implementation of [NeDO](https://github.com/zhojyu/nedo). NatuPy predicts breast motion from the movement of the chest. NeDO helps refine the soft tissue and cloth on a shared 3D rig. The native library, command line, WebAssembly demo and ComfyUI node use the same fitted solver. [How the layers work](docs/deformation.md)

Open **Guide** in the app to watch the walkthrough, compare all 11 motions or see the [15-second lighting study](https://nasdin.github.io/NatuRust/skin.mp4). Jump to [the motion map](https://nasdin.github.io/NatuRust/walkthrough.mp4#t=8.417), [recording a take](https://nasdin.github.io/NatuRust/walkthrough.mp4#t=35.167), [MiniMax inputs](https://nasdin.github.io/NatuRust/walkthrough.mp4#t=50.75) or [validation](https://nasdin.github.io/NatuRust/walkthrough.mp4#t=65.708). [Download the MP4](assets/walkthrough.mp4) · [English captions](assets/walkthrough.vtt)

## Animate one photo

[**Try the jersey portrait**](https://nasdin.github.io/NatuRust/?photo=jersey#lab) · [Forward lean](https://nasdin.github.io/NatuRust/?photo=table#lab) · [Close-up](https://nasdin.github.io/NatuRust/?photo=silk#lab) · [Watch the five-second MP4](https://nasdin.github.io/NatuRust/photo-take.mp4)

[![Motion Lab screen recording. A cyan and orange mesh on the left follows two separate drags. The right panel shows the same movement on the shirt.](assets/photo.gif)](https://nasdin.github.io/NatuRust/?photo=jersey#lab)

1. Open **Motion Lab → Upload photo**. Choose a JPEG, PNG or WebP up to 16 MB of one clothed adult you have permission to animate. A front view with both shoulders and the waist visible works best. To follow along, use [this fictional adult portrait](web/media/jersey.png).
2. Check the placement in **Mesh** or **Split**. The browser estimates the chest region from the shoulders, torso angle and visible outline. In **Align**, drag the centre, resize at a corner or turn the orange handle. Select **Apply fit**. If detection fails, choose **Place by hand**.
3. Choose **Rest** to isolate touch. Drag one side and release, then press **Shake** or **Squeeze**. Try **Run** or **Bounce**. Under **Fit**, adjust softness, damping and motion strength. **Original** freezes the source for comparison.
4. Select **Photo → Record view · 5 s** for a clean clip. Keep the tab visible and download the MP4 or WebM before replacing the photo or leaving the lab. **3D avatar** clears the photo and restores your previous scene.

The first fit downloads about 17 MB of detector files. Your image stays in the tab. No account, video model or API key is needed. The [sample MP4](assets/photo-take.mp4) came directly from the browser recorder.

**What one view can tell you.** The fitted area moves while the pose, face and background stay in place. A single view cannot determine cup size, tissue properties or hidden geometry. The 750 mL default, chart and CSV describe the simulation. [How the fit works and where it can fail](docs/deformation.md#fitting-one-photo)

## Try it in 30 seconds

1. Open [Satin in split view](https://nasdin.github.io/NatuRust/?view=split&motion=satin&volume=750#lab). Scrub the 14-second reach, then drag the background to see the folds from another angle. Choose **Table** to follow the wrists and towel. The amber section marks the middle 15 samples of a 75-point trim. **Trim gap** plots the simulated edge offsets before the display mesh resolves contact.
2. Switch to **Torso**. Drag either side, hold both sides with two fingers, or press **Squeeze**. Try **Shake**, then **Rest**. Change the size per side and switch **Support** to compare the response.
3. Try [Run](https://nasdin.github.io/NatuRust/?motion=run#lab), [Jump](https://nasdin.github.io/NatuRust/?motion=jump#lab) or [Push-up](https://nasdin.github.io/NatuRust/?motion=pushup#lab). **Pose** adjusts the torso. **Fit** controls softness, damping and drape. **CSV** downloads up to three seconds of point and gap history.

| [Change size, drag and release](https://nasdin.github.io/NatuRust/?motion=rest&outfit=bra&frame=close&view=solid#lab) | [Watch the same body run, jump and do a push-up](https://nasdin.github.io/NatuRust/?motion=run&outfit=sports&view=split&map=area#lab) |
| --- | --- |
| [![Screen recording of the size control and a point being pressed and released](assets/touch.gif)](https://nasdin.github.io/NatuRust/?motion=rest&outfit=bra&frame=close&view=solid#lab) | [![Skin compression and stretch beside the same character running, jumping and doing push-ups](assets/motion-map.gif)](https://nasdin.github.io/NatuRust/?motion=run&outfit=sports&view=split&map=area#lab) |

| Control | What it does |
| --- | --- |
| Touch | Press and drag a surface point. Release to let it rebound. Drag the torso to move the whole body. |
| Move · Orbit | Choose the drag action. Shift-drag to pan. Scroll or pinch to zoom up to 4× around a detail. Reset the camera with Home. |
| [Travel in mm](https://nasdin.github.io/NatuRust/?motion=satin&view=split&map=1#lab) | In **Fit**, enable **Motion map**. Travel measures displacement from the fitted pose before skeletal rotation. Pause and switch NeDO off and on to compare the same frame. |
| [Area change in %](https://nasdin.github.io/NatuRust/?motion=jump&view=split&outfit=sports&map=area#lab) | Blue shows where the skin compresses. Orange shows where it stretches. The scale saturates at ±30%. Look at the front and back of a bent knee. |
| Outfit | Choose a loose satin dress, plunge bra, sports bra, bikini or fitted top. Each has its own neckline and straps. Keep the same outfit through a workout. Selecting Satin restores the dress. |
| [Tape](https://nasdin.github.io/NatuRust/?outfit=tape&view=split&frame=close&motion=lean#lab) · [Mannequin](https://nasdin.github.io/NatuRust/?outfit=form&view=solid&frame=close&motion=rest#lab) | Inspect the fitted surface as a bare clay study. Tape places two small, coloured crosses at the N3 landmarks. It adds no lift or restraint. |
| Keyboard | Focus the view. Use the arrow keys to orbit, + and − to zoom, J to shake, K to squeeze and Space to pause. |

Motion Lab opens on **Satin** with the satin dress. Motion Lab, Live Film and the ComfyUI node start at **750 mL per side**, **Support → None**, **Softness 1.50** and **Damping 1.00**. Changing outfits or exercises preserves your support and softness. Reset restores these values.

**Satin** is a 14-second table wipe. The [visual reference](https://x.com/YishenBuilds/status/2138623095468589199) plays its last four seconds at half speed. The lab restores that section to real time. Scrub 336 frames at 24 fps while the solver runs at 120 Hz. All movement and shading come from the 3D character, numerical pose controls and live lighting.

### The same avatar in every motion

[**Watch all 11 motions in 55 seconds**](https://nasdin.github.io/NatuRust/motions.mp4) · [Download MP4](assets/motions.mp4) · [English captions](assets/motions.vtt)

Open **Guide → All 11 motions** to jump to a chapter. Each five-second pair comes from two exports of the same preset at 30 fps. The wider shot shows the pose. The Face camera follows the head through the same frames. [Reproduce a pair](docs/film.md#compare-two-cameras)

Run, Bounce, Dance, Rest, Lean, Turn, Wipe, Walk, Jump, Push-up and Satin share one skeleton, skin and Rust motion system. Rest holds the pose for touch tests. Motion Lab and exported 3D guides use the same contact, tissue and cloth calculations.

<p>
  <a href="https://nasdin.github.io/NatuRust/?motion=walk&amp;outfit=top&amp;frame=face&amp;view=solid&amp;fabric=lagoon&amp;tab=light&amp;light=window&amp;sweep=1&amp;lightDirection=-69&amp;elevation=22#lab"><img src="assets/skin.gif" width="40%" alt="A window light sweeps across the walking character’s face, picking out pores on the cheeks"></a>
  <a href="https://nasdin.github.io/NatuRust/?motion=wipe&amp;outfit=top&amp;frame=table&amp;view=solid&amp;fabric=lagoon&amp;orbit=-6#lab"><img src="assets/wipe.gif" width="31%" alt="The same character leans forward, keeping one hand on the towel and the other on the table"></a>
  <a href="https://nasdin.github.io/NatuRust/?motion=run&amp;outfit=sports&amp;frame=full&amp;view=solid&amp;fabric=ruby&amp;orbit=57#lab"><img src="assets/stride.gif" width="26%" alt="Side view of the running stride, from foot contact through flight"></a>
</p>

Click a recording to open its shot. In **Wipe**, follow the fingertips across the towel. In **Run**, pause at toe-off and scrub through the flight phase. [Run in satin](https://nasdin.github.io/NatuRust/?motion=run&outfit=dress&view=split#lab) to see the hem move over the knee.

### Skin and light

[**Compare three lights in 15 seconds**](https://nasdin.github.io/NatuRust/skin.mp4) · [Download MP4](assets/skin.mp4) · [English captions](assets/skin.vtt) · [Recreate the shots](docs/film.md#compare-lighting)

Open [Window](https://nasdin.github.io/NatuRust/?motion=walk&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=window&sweep=1&lightDirection=-69&elevation=22#lab), [Softbox](https://nasdin.github.io/NatuRust/?motion=walk&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=softbox&sweep=1&lightDirection=-69&elevation=22#lab) or [Sunset](https://nasdin.github.io/NatuRust/?motion=walk&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=sunset&sweep=1&lightDirection=-69&elevation=22#lab). Pause the walk. **Sweep light** keeps moving every five seconds so you can study one pose. Drag **Direction** to hold the light still.

- Lower **Subsurface scattering** and watch the shadow beside the nose sharpen.
- Zoom into the cheek and vary **Skin detail**. Pores and fine lines follow the moving skin. A broad reflection and a finer surface sheen respond separately to the light.
- Toggle **Camera finish** to compare focus, glow and highlight roll-off. Use **Exposure** to adjust brightness. **Reset lighting** preserves your pose and camera.

The same surface runs from face to feet in all 11 motions and in exported 3D guides. In [Split view](https://nasdin.github.io/NatuRust/?motion=walk&outfit=top&frame=face&view=split&tab=light&map=area#lab) the left panel keeps the area map readable as the lighting changes. Live Film operates on an existing video. Validation tests the original motion predictor.

[How the rig, skin and cloth work](docs/deformation.md) · [Shoulder and joint measurements](docs/validation.md#joint-shape-and-shoulder-checks)

The solver has nine fitted sizes from 100 to 984.55 mL per side and four support conditions. The additional 750 mL animation setting interpolates the positions from the 743.54 and 859.93 mL fits. The original fit is based on finite element simulations of one body. NatuRust builds its own surface through the 19 published landmarks and their mirror points. [See how we test the fit](docs/validation.md#what-is-on-the-screen). The shape between those points, the skeleton, touch and the garment are animation extensions.

## Check the motion against the source

Open the [validation replay](https://nasdin.github.io/NatuRust/#validation) to overlay both trajectories, scrub a frame, select any point and export all coordinates. It runs the solver at the original softness and damping of 1.00 in its own WebAssembly instance. The lab keeps your settings.

In the unseen 400 mL run with no support, the vertical travel at N3 is **61.08 mm** in Rust and **57.37 mm** in the finite-element reference. The same-time correlation is 0.907. The root-mean-square error over all 57 coordinates is 2.891 mm. Six of the [52 cases](validation/results.csv) carry reference-quality warnings. These are comparisons with a simulation, and the paper supplies no measured human trajectories.

## Record a 3D guide for a video model

**No account is needed to explore, record or export.** The static GitHub Pages app runs the Rust solver, tracker, renderer and encoder on the visitor’s device. Video generation runs separately on your GPU or through your own MiniMax account.

1. In **Motion Lab**, switch to **3D avatar** if you have a photo open. Set the camera, choose **Record 5 s for MiniMax** and perform the movement. Keep the tab visible. The recording stores the pose, camera, lighting and simulated motion without the interface.
2. **Video Studio** opens your recording. Choose one of four fictional adult portraits. Select **Render 5 s guide locally** to download a 576 × 768 MP4, or **Build kit with this pose** to save a complete ComfyUI project.
3. Follow the [ComfyUI setup](comfyui/README.md). Open workflow **03** from the custom ZIP to animate the portrait with your recorded guide in MiniMax H3. The ZIP includes the ready-to-load graphs, inputs and Rust node. Model weights download separately.
4. Bring the result back to [Live Film](https://nasdin.github.io/NatuRust/#film). Select a file, mark the centre of the bodice and choose **Track locally**. Inspect **Split**, then export the comparison MP4 or point CSV. [Film controls and CLI examples](docs/film.md)

You can run **01** immediately with the included sample and no AI weights. **02** animates a portrait from a prompt using LTX-Video. **04** generates another portrait locally. For paid generation, choose **MiniMax Cloud** in Video Studio. Only submit a key you control. The browser sends it directly to MiniMax and clears the field when you leave the studio.

### Example shots

[![AI-generated close-up of Lin in a silver-blue dress, with the satin grid at left and the simulation at right](assets/silk.gif)](https://nasdin.github.io/NatuRust/?shot=silk&motion=bounce&view=split#film)

[Close-up](https://nasdin.github.io/NatuRust/?shot=silk&view=split#film) · [Table wipe](https://nasdin.github.io/NatuRust/?shot=table#film) · [Lean in](https://nasdin.github.io/NatuRust/?shot=ruby#film) · [Terrace turn](https://nasdin.github.io/NatuRust/?shot=terrace#film) · [All prompts and settings](docs/prompts.md)

[![Table wipe, forward lean and terrace turn, three AI-generated shots with the garment simulation](assets/poses.gif)](https://nasdin.github.io/NatuRust/?shot=table#film)

The four AI clips use LTX-Video and original portraits of fictional adults. The [Bounce sample](https://nasdin.github.io/NatuRust/?shot=bounce&view=split#film) uses the same 3D character as Motion Lab.

In **Live Film**, choose **Track this film** to estimate the drive from the shoulders. Choose **Bounce** to apply the lab rhythm while the mesh follows the footage. **Rest** isolates the original movement. The close-up’s blue grid follows the visible satin by colour. It illustrates placement and cannot reconstruct hidden geometry.

### MiniMax H3 on your GPU

[![ComfyUI workflow 03d showing the still portrait and the motion guide in the two input nodes](assets/minimax-setup.gif)](comfyui/README.md#fixed-h3-examples)

**The original 03d test in ComfyUI.** The portrait on the left supplies the appearance. The video on the right guides the movement. The [starter kit](https://nasdin.github.io/NatuRust/naturust-comfyui.zip) now includes fresh recordings of the Motion Lab character. Open **03d** for the [close-up](assets/silk-guide-24.mp4), **03c** for the [table view](assets/table-guide-24.mp4) or **03b** for the [lean](assets/lean-guide.mp4). To direct your own take, open **03** in the kit you export from Video Studio.

Local MiniMax H3 was tested on an RTX 4070 Ti with 12 GB of VRAM. The close-up used the [original wipe guide](https://github.com/Nasdin/NatuRust/blob/213c807a13aca255dba3aa597996f1c170c7f6b2/assets/silk-guide-24.mp4), 576 × 864 output and four Turbo steps. It took 94.6 seconds on that machine. The [H3 licence](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) restricts where outputs may be displayed, so the generated H3 videos stay local. [Reproduce all three H3 setups](comfyui/README.md#fixed-h3-examples).

## Try the native port

The workspace selects [Rust 1.101.0](https://doc.rust-lang.org/stable/releases.html#version-11010-2026-12-24) through rustup. The 36 fitted coefficient sets compile into the binary. The library runs without Python, a graphics device or a network connection.

```sh
git clone https://github.com/Nasdin/NatuRust.git
cd NatuRust
cargo run --locked --release -- validation/run_unseen.csv --volume 400 --condition bra --adult -o motion.csv
cargo run --locked --example character
```

The CSV command reads thorax motion and writes time plus 57 values in millimetres. Use `--side R` for the mirrored side. See the [complete character example](examples/character.rs). For engine integration, depend on `naturust` with `default-features = false`.

```rust
use naturust::{AT_REST, Config, SwayModel};

fn main() -> Result<(), naturust::Error> {
    let mut model = SwayModel::new(400.0, "bra", Config::adult())?;
    model.step(1.0 / 60.0, AT_REST, 0.0)?;
    let mut drive = AT_REST;
    drive[1] = -14.0;
    let moved = model.step(1.0 / 60.0, drive, 0.0)?;
    println!("{:?} mm", moved["N3"].map(|x| x * 1000.0));
    Ok(())
}
```

## Verification

[Full test procedure and reference comparison](docs/validation.md)

The Rust CLI reproduced 216 NatuPy outputs byte for byte across 42,048 frames. The Rust and WebAssembly solvers each reproduce 16,416 reference coordinates within 0.000001 mm. The native tools also reproduce all 52 finite element comparison rows and 288 tuning rows. The fixtures and the commands to run them are included.

```sh
cargo test --locked --workspace --all-targets
cargo run --locked --release --example validate -- --check
cargo run --locked --release --example tuning -- --check
```

## Build the static site

Use Node 24 and rustup. The pinned toolchain includes the WebAssembly target.

```sh
npm ci --ignore-scripts --prefix web
npm run build --prefix web
npm test --prefix web
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Open [localhost](http://127.0.0.1:8080/). Use WebGL 2 for the full avatar and photo view. Video export uses WebCodecs with H.264 support. The photo recorder can also use VP9 in WebM. To host it elsewhere, serve the contents of `dist/` over HTTPS. No application server is needed.

## Scope and credit

For adult character animation only. The right side mirrors the left fit. The sports support fit can underestimate running motion. A video model can reinterpret motion, and camera cuts or an arm crossing the torso can disrupt tracking.

Based on [NatuPy by るー](https://github.com/mino-minomushi/NatuPy/tree/1a670c3200bfa291daf37f8d082a164c81fd90ea). See the [original technical report](https://github.com/mino-minomushi/NatuPy/blob/1a670c3200bfa291daf37f8d082a164c81fd90ea/paper/NatuPy_paper_en.pdf), [MIT license](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md). The browser uses the [NeDO checkpoint and elastic energy models](docs/deformation.md#what-comes-from-nedo) under [Apache 2.0](film/data/NeDO-LICENSE.txt). The dressed avatar is adapted from [Grab3D’s CC0 Woman Base Mesh](https://grab3d.com/models/characters/woman-base-character/).
