# From a shot to a simulation

[Open Live Film](https://nasdin.github.io/NatuRust/#film) · [ComfyUI kit and instructions](../comfyui/README.md)

Live Film runs in your browser. Compare **Original**, **Simulated** and **Tracking mesh** on the same frame, then change the support, volume, damping or softness. **Export** creates a silent MP4 on this device. A saved example is available even on browsers without an H.264 encoder.

## Apply it to a clip

1. In **Try your own generated clip**, choose a constant-frame-rate video up to one minute. Start with a short 24 fps front view of one clothed fictional adult. Keep the shoulders visible and the camera fixed.
2. Click the centre of the bodice on the first-frame preview, or set the centre as a fraction of the frame measured from the left and top. For a centre 160 px across and 288 px down in a 320 × 480 video, use 0.5 and 0.6. Enter the approximate width of the scene at the torso, in millimetres.
3. Confirm the subject, then select **Track locally**. Review the mesh at several times. Adjust and retrack if it misses the garment. Export the simulation or the point history.
4. For a new portrait or motion guide, open [Video Studio](https://nasdin.github.io/NatuRust/#studio). The local guide is free. Optional cloud generation sends the chosen inputs to MiniMax and can incur charges on your own account.

## What is being simulated

Rust tracks image features on the upper torso, estimates translation, image scale and roll, then smooths the track. It converts screen motion to a thorax drive using the chosen scale. A single camera cannot recover true 3D motion. Unobserved depth travel, pitch, yaw and arm motion are treated as zero.

**Motion source** selects the drive. **Track this film** takes it from the shot. A preset replaces the drive with the same timed samples as Motion Lab while the mesh still follows the garment. This lets you preview a different activity on one clip. A preset is an artistic overlay and may move independently of the actor. **Rest** isolates motion already present in the source.

The fitted model produces 19 displacement vectors per side. The renderer binds a curved garment grid to those points, projects it through a perspective camera and textures it from the current frame. Changes in surface normals adjust the shading. The edges fade into the input and a projection guard limits foldovers. If the source already has secondary motion, the new motion adds to it. This is an animation effect.

The browser uses WebAssembly and Canvas for simulation. Local file import and export need WebCodecs and a compatible decoder or encoder.

## Render an MP4 from the command line

Install [FFmpeg](https://ffmpeg.org/download.html) with `ffprobe` and the `libx264` encoder on your PATH. From the repository root, run either command.

```sh
cargo run --locked --release -p naturust-film -- apply web/media/aria-base.mp4 dinner.mp4 --adult
cargo run --locked --release -p naturust-film -- apply web/media/aria-base.mp4 mesh.mp4 --adult --motion bounce --mesh
```

The first command tracks the shot and renders the simulated garment. The second keeps the same placement and drives the mesh with Bounce. The program reads the source twice, writes a silent H.264 MP4 and refuses to replace existing files. For best results use one continuous, constant-frame-rate shot. Variable frame rates are converted to the detected average.

For other clips, use `--u` and `--v` for the first-frame centre and `--span-mm` for the view width. Use `--motion run|bounce|dance|lean|turn|rest` to select a loop and `--speed 0.5` for half speed. Omit both options to follow the shot. Try `--condition sports` or `--volume 400` to change the fit. See `apply --help` for every option.

For custom pipelines, the [native CLI](../film/src/main.rs) also accepts tightly packed, top-down RGBA8 on stdin. `track` writes a pose CSV with the columns `u,v,scale,roll`. `render --track poses.csv --fps 24` uses one row per frame and writes RGBA8 to stdout. Both require `--adult --width W --height H` and accept `--span-mm`.
