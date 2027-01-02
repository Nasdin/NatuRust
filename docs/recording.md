# Recording in Motion Lab

[Open the lab](https://nasdin.github.io/NatuRust-Nedo/#lab) · [See the wardrobe comparison](https://nasdin.github.io/NatuRust-Nedo/wardrobe.mp4) · [Try a photo](https://nasdin.github.io/NatuRust-Nedo/?photo=jersey#lab)

## Choose a take

| Mode | What you can do | Frames at 24 fps | Size |
| --- | --- | ---: | --- |
| **Live · 5 s** | Move the camera, press the glass, drag and release | 120 | 576 × 768 |
| **Live · 9.4 s** | Capture a longer interaction from any 3D motion | 226 | 608 × 896 |
| **Full cycle · 9.4 s** | Rebuild Counter from the first pose at 1× | 226 | 608 × 896 |

**To reproduce the complete action**, [open Counter in satin](https://nasdin.github.io/NatuRust-Nedo/?motion=counter&outfit=dress&view=solid&light=window#lab). Keep whole-body motion on and the glass off. Choose **Full cycle** and press **Export avatar · 9.4 s**. A separate solver advances five 120 Hz steps for each output frame. The camera stays fixed. You can start from a paused or scrubbed view. The video ends one frame before the loop repeats.

- **Live avatar.** If paused, press **Play** to record movement. Choose **Mesh** for the grid or **Solid** for the shaded surface. Split exports the solid side. Pick a Live duration and select **Record**. Motion Lab [stores the pose and gestures](../web/take.js) and [renders a portrait clip](../web/render-take.js) with the selected surface. The overlay, measurement plots and heat maps stay out of the video.
- **Photo.** Finish **Align** and choose Photo, Mesh or Split. Select **Record view · 5 s**. The [canvas recorder](../web/photo-clip.js) uses the current framing at 24 fps, sized to fit 1600 × 1080. Under load it can repeat frames to keep the duration at five seconds.

Keep the tab visible. You can cancel from the recording button. Choose **Download MP4** or **Download WebM** before switching sources or leaving Motion Lab. Both paths run locally and produce silent clips. If recording is unavailable, use a browser with WebCodecs and H.264 or VP9 encoding on HTTPS or localhost.

**Check the speed of a live take.** Keep **1×** for real time. **0.5×** records 2.5 seconds of the preset over a five-second clip. For example, the Run stride repeats every 16 video frames at full speed and every 32 at half speed. If the screen misses an update during 3D capture, the recorder samples intermediate poses from the Rust solver.

## Take a performance into ComfyUI

**Wan ZIP** appears after a 9.4 s avatar take. Use Solid for clean lines. The browser extracts a 225-frame outline video from the take and adds the portrait and Wan 2.1 VACE graph. ComfyUI holds the final generated frame for one extra tick to match the 226-frame original. The `review/` folder in the ZIP keeps your full original take for [offline comparison](../comfyui/README.md#compare-the-result-offline). [Wan recipe](../comfyui/wan.md) · [Counter Wan ZIP](https://nasdin.github.io/NatuRust-Nedo/counter-wan.zip)

After a 3D take choose **ComfyUI ZIP**. It contains the same 24 fps video as the direct download, a fictional adult portrait and a MiniMax H3 workflow. Select your own portrait inside ComfyUI. The ZIP uses one of the public sample images and excludes uploaded photos. The model runs separately. The 226-frame graph takes the entire clip. The shorter graph adds four frames at the end and drops them after decoding. [Counter recipe](../comfyui/counter.md) · [Counter ZIP](https://nasdin.github.io/NatuRust-Nedo/counter-example.zip) · [Wipe ZIP](https://nasdin.github.io/NatuRust-Nedo/motion-example.zip)

After either render, open [**`compare.html`**](../comfyui/README.md#compare-in-your-browser) in the extracted folder and choose the resulting MP4. Use **Choose original** if you used a different guide. Both clips play locally.

## Compare two cameras

At [0:25 in the reel](https://nasdin.github.io/NatuRust-Nedo/motions.mp4#t=25), Dance shows the first five seconds of a 14-second loop. Open [Dance in Portrait](https://nasdin.github.io/NatuRust-Nedo/?motion=dance&view=solid#lab) at **1×** for the whole sequence. Pause at 3.50 s and switch to **Full body** to see the supporting foot during the turn. To record the quicker sways, start a take near 7 s.

The [11-motion reel](https://nasdin.github.io/NatuRust-Nedo/motions.mp4) pairs two views of each motion. At 0:40 the Wipe chapter shows the same reach from [Table view](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&outfit=top&frame=table&view=solid&fabric=lagoon#lab) and the [Face camera](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&outfit=top&frame=face&view=solid&fabric=lagoon#lab). Pause the live view and switch cameras to inspect a single instant.

## Reproduce the cloth comparison

[Watch the synchronized runs](https://nasdin.github.io/NatuRust-Nedo/cloth-feedback.mp4) · [Inspect all 150 samples](../assets/demos/cloth-feedback.csv)

1. Open [Satin with the force plot](https://nasdin.github.io/NatuRust-Nedo/?motion=satin&outfit=dress&view=solid&frame=beauty&tab=fit&slack=0.08&graph=force&light=sunset#lab). Use 750 mL, Support set to None, 8% drape and five NeDO iterations.
2. Pause the reach and scrub to 2.50 s. Toggle **Fit → Cloth feedback**. With feedback on the fabric loads the body. Turn it off and the force goes to zero.
3. [Recompute the samples](deformation.md#cloth-feedback) to match the reference timestamps. A manual recording starts when you press the button, so two takes can start at different points in the motion.

The video plots the distance between matching N3 landmarks in millimetres. Orange tracks the character’s left and blue tracks her right. The live plot shows the force in newtons.

## Compare lighting

[Watch the 15-second study](https://nasdin.github.io/NatuRust-Nedo/skin.mp4) or choose **Guide → Lighting**. Open the links below to see each lighting setup in the lab. Pause the pose to isolate changes in the light.

| Time | Left | Centre | Right | What to watch |
| --- | --- | --- | --- | --- |
| 0–5 s | [Window](https://nasdin.github.io/NatuRust-Nedo/?motion=walk&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=window&sweep=1&lightDirection=-69&elevation=22#lab) | [Softbox](https://nasdin.github.io/NatuRust-Nedo/?motion=walk&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=softbox&sweep=1&lightDirection=-69&elevation=22#lab) | [Sunset](https://nasdin.github.io/NatuRust-Nedo/?motion=walk&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=sunset&sweep=1&lightDirection=-69&elevation=22#lab) | Same walk and Face camera. Watch the light in the eyes and the shadow under the chin. |
| 5–10 s | [Direct light](https://nasdin.github.io/NatuRust-Nedo/?motion=turn&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=window&sweep=1&lightDirection=-69&elevation=22&scatter=0&detail=0&lens=0#lab) | [Add scattering](https://nasdin.github.io/NatuRust-Nedo/?motion=turn&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=window&sweep=1&lightDirection=-69&elevation=22&detail=0&lens=0#lab) | [Add relief and camera finish](https://nasdin.github.io/NatuRust-Nedo/?motion=turn&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=window&sweep=1&lightDirection=-69&elevation=22#lab) | The same turn under Window. Compare soft shadows and sharp surface reflections. |
| 10–15 s | [Satin](https://nasdin.github.io/NatuRust-Nedo/?motion=satin&outfit=dress&frame=beauty&view=solid&fabric=ice%20blue&light=window&tab=light&lightDirection=-69&elevation=22&sweep=1#lab) | [Run](https://nasdin.github.io/NatuRust-Nedo/?motion=run&outfit=sports&frame=portrait&view=solid&fabric=ruby&light=window&tab=light&lightDirection=-69&elevation=22&sweep=1#lab) | [Wipe](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&outfit=top&frame=table&view=solid&fabric=lagoon&light=window&tab=light&lightDirection=-69&elevation=22&sweep=1#lab) | Follow the same light across fabric, shoulders and hands. |

All nine shots use 22° elevation and start at −69°. The orange marker follows the key light to +69° and back. If your system requests reduced motion, turn on **Sweep light** manually. With a paused pose, this moves only the light. Drag **Direction** to stop it.

Record a take to capture the sweep and any manual changes to the lighting.

## Apply the native garment filter

The optional [Rust command-line filter](../film/src/main.rs) tracks an existing clip of a clothed fictional adult. Install [FFmpeg](https://ffmpeg.org/download.html) with `ffprobe` and the `libx264` encoder on your PATH. Run this from the repository root with your own constant-frame-rate input.

```sh
cargo run --locked --release -p naturust-film -- apply input.mp4 mesh.mp4 --adult --u 0.5 --v 0.6 --span-mm 650 --mesh
```

Set `--u` and `--v` to the garment centre as fractions of the first frame’s width and height. Set `--span-mm` to the width of the view at torso depth. Remove `--mesh` for shaded fabric. The filter writes a silent MP4 and preserves existing output files. For raw RGBA8 pipelines, see `track --help` and `render --help`.
