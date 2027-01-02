# From a shot to a simulation

[Open Live Film](https://nasdin.github.io/NatuRust-Nedo/#film) · [ComfyUI kit and instructions](../comfyui/README.md)

Live Film runs in your browser. Compare **Original**, **Simulated**, **Tracking mesh** and **Split** on the same frame, then change the support, volume, damping or softness. **Export** creates a silent MP4 on this device. A saved example is available even on browsers without an H.264 encoder.

[![Bounce in a fitted top, with the source on the left and the tracked grid on the right](../assets/bounce.gif)](https://nasdin.github.io/NatuRust-Nedo/?shot=bounce&view=split#film)

[Open Bounce](https://nasdin.github.io/NatuRust-Nedo/?shot=bounce&view=split#film) for a five-second recording of the Motion Lab character. Workflow **01** in the [starter kit](https://nasdin.github.io/NatuRust-Nedo/naturust-comfyui.zip) uses the same recording and grid placement. Live Film and the ComfyUI node track the garment in the recorded image. To change the character’s pose, lighting or camera angle, return to Motion Lab and record a new take.

## From the live rig to video

1. Scrub a moving preset such as the [14-second Satin reach](https://nasdin.github.io/NatuRust-Nedo/?motion=satin&volume=750&view=solid#lab) to pick a starting pose. Press **Play** to resume. Open [the table view](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&frame=table&view=split#lab) to frame the hands and cloth. Choose **Close-up** to keep the face and bodice prominent. [Face](https://nasdin.github.io/NatuRust-Nedo/?motion=walk&outfit=top&frame=face&view=solid#lab) follows the head through pose changes. The two panels render the same pose. The amber segment marks the 15 central neckline samples.
2. Select **Record 5 s for MiniMax**. Keep the tab visible. Orbit, press, drag and change poses as the timer runs. The lab records simulation samples, light settings and camera positions in memory. It uses neither a webcam nor screen capture. A paused model stays still until you interact.
3. Review the clean, single-view recording in Video Studio. **Render 5 s guide locally** makes a 576 × 768 MP4 at 30 fps. **Build kit with this pose** makes a ComfyUI project with a 192 × 256 guide at 24 fps, padded with four hold frames for H3. To start over, choose **Use a preset instead** or record again.
4. Run the [local H3 graph](../comfyui/README.md#minimax-h3-on-your-own-gpu). For an optional paid request, select **MiniMax Cloud**, use your own API key and review the scene direction before submitting. Save the returned task ID so you can resume a job without paying for a second submission. The browser sends the selected portrait, guide and direction to the provider when you submit. Never place a key in the repository or the page URL.

H3 interprets movement from the guide. The public AI samples use a separate LTX image-to-video workflow. To see the fitted simulation on a clip, use the next step.

## Compare two cameras

The [11-motion comparison](https://nasdin.github.io/NatuRust-Nedo/motions.mp4) pairs two preset renders at normal speed. To reproduce the Wipe chapter at 0:40, open [Table view](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&outfit=top&frame=table&view=solid&fabric=lagoon#lab). Select **Video Studio → Render 5 s guide locally → Download**. Repeat with the [Face camera](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&outfit=top&frame=face&view=solid&fabric=lagoon#lab).

Each preset export starts its own solver from the same warm-up and samples it at 30 fps. Align both videos at frame zero. You can compare all 150 frames even if the tab was open for a different length of time. Use **Record 5 s for MiniMax** when you want to keep a particular starting pose, a camera move or a gesture.

## Reproduce the cloth comparison

[Watch the synchronized runs](https://nasdin.github.io/NatuRust-Nedo/cloth-feedback.mp4) · [Inspect all 150 samples](../assets/demos/cloth-feedback.csv)

1. Open [Satin with feedback off](https://nasdin.github.io/NatuRust-Nedo/?motion=satin&outfit=dress&view=solid&frame=beauty&tab=fit&slack=0.08&graph=force&light=sunset&feedback=0#lab). Go straight to **Video Studio**. Discard a previous take if one is selected.
2. Check the preset summary for **8% drape**, **feedback off** and **NeDO × 5**. Select **Render 5 s guide locally** and download the result.
3. Repeat with [feedback on](https://nasdin.github.io/NatuRust-Nedo/?motion=satin&outfit=dress&view=solid&frame=beauty&tab=fit&slack=0.08&graph=force&light=sunset&feedback=1#lab). Line up the first frames. Both guides run at 30 fps from the same point in the reach. Recorded takes use your own clock and gestures, so use the preset for this comparison.

The plot below the two videos shows the distance between matching N3 landmarks in the two runs. Orange tracks the character’s left and blue tracks her right. [Recompute the data](deformation.md#cloth-feedback) from the two Rust simulations. The overlays are added after export. The guides themselves are clean.

## Compare lighting

[Watch the 15-second study](https://nasdin.github.io/NatuRust-Nedo/skin.mp4) or choose **Guide → Lighting**. Each panel is a local preset render. Open any link below, then choose **Video Studio → Render 5 s guide locally → Download**. Keep the same speed and align frame zero when comparing clips.

| Time | Left | Centre | Right | What to watch |
| --- | --- | --- | --- | --- |
| 0–5 s | [Window](https://nasdin.github.io/NatuRust-Nedo/?motion=walk&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=window&sweep=1&lightDirection=-69&elevation=22#lab) | [Softbox](https://nasdin.github.io/NatuRust-Nedo/?motion=walk&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=softbox&sweep=1&lightDirection=-69&elevation=22#lab) | [Sunset](https://nasdin.github.io/NatuRust-Nedo/?motion=walk&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=sunset&sweep=1&lightDirection=-69&elevation=22#lab) | Same walk and Face camera. Watch the light in the eyes and the shadow under the chin. |
| 5–10 s | [Direct light](https://nasdin.github.io/NatuRust-Nedo/?motion=turn&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=window&sweep=1&lightDirection=-69&elevation=22&scatter=0&detail=0&lens=0#lab) | [Add scattering](https://nasdin.github.io/NatuRust-Nedo/?motion=turn&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=window&sweep=1&lightDirection=-69&elevation=22&detail=0&lens=0#lab) | [Add relief and camera finish](https://nasdin.github.io/NatuRust-Nedo/?motion=turn&outfit=top&frame=face&view=solid&fabric=lagoon&tab=light&light=window&sweep=1&lightDirection=-69&elevation=22#lab) | The same turn under Window. Compare soft shadows and sharp surface reflections. |
| 10–15 s | [Satin](https://nasdin.github.io/NatuRust-Nedo/?motion=satin&outfit=dress&frame=beauty&view=solid&fabric=ice%20blue&light=window&tab=light&lightDirection=-69&elevation=22&sweep=1#lab) | [Run](https://nasdin.github.io/NatuRust-Nedo/?motion=run&outfit=sports&frame=portrait&view=solid&fabric=ruby&light=window&tab=light&lightDirection=-69&elevation=22&sweep=1#lab) | [Wipe](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&outfit=top&frame=table&view=solid&fabric=lagoon&light=window&tab=light&lightDirection=-69&elevation=22&sweep=1#lab) | Follow the same light across fabric, shoulders and hands. |

All nine shots use 22° elevation and start at −69°. The orange marker follows the key light to +69° and back. If your system requests reduced motion, turn on **Sweep light** manually. With a paused pose, this moves only the light. Drag **Direction** to stop it.

A preset starts the sweep at the selected angle. When you record a take, the renderer instead replays the light at each captured time, including any manual changes. The customized kit records the starting settings in `SHOT.md` and includes their effect in the guide frames. A video model can change the lighting again.

## Apply it to a clip

1. In **Try your own generated clip**, choose a constant-frame-rate video up to one minute. Start with a short 24 fps front view of one clothed fictional adult. Keep the shoulders visible and the camera fixed.
2. Click the centre of the bodice on the first-frame preview, or set the centre as a fraction of the frame measured from the left and top. For a centre 160 px across and 288 px down in a 320 × 480 video, use 0.5 and 0.6. Enter the approximate width of the scene at the torso, in millimetres.
3. Confirm the subject, then select **Track locally**. Review the mesh at several times. Adjust and retrack if it misses the garment. Export the simulation or the point history.
4. For a new portrait or motion guide, open [Video Studio](https://nasdin.github.io/NatuRust-Nedo/#studio). The local guide is free. Optional cloud generation sends the chosen inputs to MiniMax and can incur charges on your own account.

## What is being simulated

Rust tracks image features on the upper torso, estimates translation, image scale and roll, then smooths the track. It converts screen motion to a thorax drive using the chosen scale. A single camera cannot recover true 3D motion. Unobserved depth travel, pitch, yaw and arm motion are treated as zero.

**Motion source** selects the drive. **Track this film** takes it from the shot. A preset uses Motion Lab’s timed samples and Rust arm-contact calculation while the image mesh follows the garment. The browser tests compare both sides of the N3 trajectory on all eleven presets. To change the skin, light or camera of the 3D character, record a guide in Motion Lab. Live Film keeps the source pixels. This lets you preview a different activity on one clip. A preset is an artistic overlay and may move independently of the actor. **Rest** isolates motion already present in the source.

The fitted model produces 19 displacement vectors per side. The renderer binds a curved garment grid to those points, projects it through a perspective camera and textures it from the current frame. Changes in surface normals adjust the shading. The edges fade into the input and a projection guard limits foldovers. If the source already has secondary motion, the new motion adds to it. This is an animation effect.

In **Split**, the left view adds a grid to the same simulation on the right. The special grid for [Satin close-up](https://nasdin.github.io/NatuRust-Nedo/?shot=silk&view=split#film) follows the visible silver-blue fabric by colour. This is a visual aid. It cannot infer hidden topology or recover the true neckline gap from a video. The 75-sample gap plot belongs to the 3D simulation only. Other shots use the projected mesh.

The browser uses WebAssembly and Canvas for simulation. Local file import and export need WebCodecs and a compatible decoder or encoder.

## Render an MP4 from the command line

Install [FFmpeg](https://ffmpeg.org/download.html) with `ffprobe` and the `libx264` encoder on your PATH. From the repository root, try these commands.

```sh
cargo run --locked --release -p naturust-film -- apply web/media/table-base.mp4 table.mp4 --adult --u 0.53 --v 0.565 --span-mm 660
cargo run --locked --release -p naturust-film -- apply web/media/table-base.mp4 mesh.mp4 --adult --u 0.53 --v 0.565 --span-mm 660 --motion bounce --mesh
cargo run --locked --release -p naturust-film -- apply web/media/silk-base.mp4 close-up.mp4 --adult --u 0.51 --v 0.73 --span-mm 465 --satin-grid
```

The first command tracks the shot and renders the simulated garment. The second keeps the same placement and drives the mesh with Bounce. The third adds the colour-keyed grid on the close-up. The program reads the source twice, writes a silent H.264 MP4 and refuses to replace existing files. For best results use one continuous, constant-frame-rate shot. Variable frame rates are converted to the detected average.

For other clips, use `--u` and `--v` for the first-frame centre and `--span-mm` for the view width. Use `--motion run|bounce|dance|rest|lean|turn|wipe|walk|jump|pushup|satin` to select a loop and `--speed 0.5` for half speed. Omit both options to follow the shot. Try `--condition sports` or `--volume 400` to change the fit. See `apply --help` for every option.

For custom pipelines, the [native CLI](../film/src/main.rs) also accepts tightly packed, top-down RGBA8 on stdin. `track` writes a pose CSV with the columns `u,v,scale,roll`. `render --track poses.csv --fps 24` uses one row per frame and writes RGBA8 to stdout. Both require `--adult --width W --height H` and accept `--span-mm`.
