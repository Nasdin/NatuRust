# Animate your own character in ComfyUI

## Counter · 9.4 s

One [satin performance](../assets/demos/counter-guide.mp4), one [kitchen portrait](../web/media/counter.png) and two ways to guide a video model on your GPU.

| Button in Motion Lab | Input | Open in ComfyUI | Starter |
| --- | --- | --- | --- |
| **Wan ZIP** | Moving outlines | `motion-wan.json` | [Download](https://nasdin.github.io/NatuRust-Nedo/counter-wan.zip) · [Wan 2.1 VACE setup](wan.md) |
| **ComfyUI ZIP** | Full video | `motion-h3.json` | [Download](https://nasdin.github.io/NatuRust-Nedo/counter-example.zip) · [MiniMax H3 setup](counter.md) |

Extract each ZIP into its own folder. Both include `python run.py` to check for missing nodes and model files without starting a render. The [optional H3 pass at 992 × 1472](counter.md#refine-a-take) reuses the first take’s saved latent. Check [MiniMax’s restrictions on use and display of H3 clips](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) first.

## Compare in your browser

After a render, open **`compare.html`** in the extracted folder. Click **Choose result** and select the MP4 in `ComfyUI/output/NatuRust/`. Play both views, scrub, or use **−1 frame** and **+1 frame** to check a change in direction. The viewer works offline and needs no Python or FFmpeg.

All three ZIPs include the exact recording. If the browser blocks local files, select **Choose original**. Pick the video in `input/` for H3 or `review/original.*` for Wan. If you changed the guide, select that file instead.

This quick preview checks duration and assumes 24 fps. Separate video players can drift during playback. Pause to align them. For a timestamp check and a single video clock, use the [offline report](#compare-the-result-offline) with either 9.4 s kit.

## Save a video and a comparison together

Start ComfyUI. From either extracted 9.4 s kit, use Python 3.10 or later with FFmpeg (including libx264) and FFprobe on your path.

```sh
python run.py --run --review take-01
```

This queues **one** local render. Open `take-01/index.html` to scrub the original recording and the AI video together. The standalone MP4 sits beside it. For the [two-pass H3 workflow](counter.md#refine-a-take), add `--hd` to review the final pass. The first pass stays in ComfyUI’s output folder.

To recover an existing `run.py` job without queuing it again, use `python run.py --resume JOB_ID --review take-02`. Keep the same kit and choose a new folder. If you used a custom H3 `--guide`, supply that file again. The runner checks the uploaded video’s name against the take’s content hash before fetching the MP4 from local ComfyUI. Wan uses the corresponding original recording for the comparison. A job started from the editor can use the [saved MP4 method](#compare-the-result-offline).

The [MiniMax terms](counter.md#make-a-local-minimax-h3-video) apply to both the H3 movie and any report that embeds it.

## Install the models

Every ZIP contains an optional [model installer](get_models.py). Open a terminal **inside the extracted folder**. Substitute the path to your existing `ComfyUI/models` folder. Use Python 3.10 or later and replace `python` with `python3` if needed.

```sh
python get_models.py "path/to/ComfyUI/models"
python get_models.py "path/to/ComfyUI/models" --download
```

The first command works offline. It checks existing files by SHA-256 and reports the space still needed. Review the model terms in the linked recipes first. The second command uses curl to download missing weights from the pinned Hugging Face releases. Once a complete file passes the checksum, the tool installs it. Run the same command again to resume a partial transfer.

| Kit | Files | Download from an empty folder |
| --- | ---: | ---: |
| [Wan · Counter](wan.md) | 3 | 11.30 GB |
| [MiniMax H3 · Counter](counter.md) | 7 | 37.35 GB |
| [MiniMax H3 · Counter with HD](counter.md#refine-a-take) | 8 | 38.04 GB |
| [MiniMax H3 · Wipe](#wipe--5-s) | 5 | 35.24 GB |

For HD, add `--hd` to **both** commands. The sizes cover weights only. Leave room for ComfyUI, the saved video and any intermediate files. If you already keep weights under a different model root, check that folder first. The helper leaves existing files in place and stops on a size or checksum mismatch.

Refresh ComfyUI. For either **Counter** kit, run `python run.py` and then `python run.py --run`. The runner sends the portrait, guide and graph to local ComfyUI. The five-second **Wipe** kit opens in the editor as described below.

## Desktop used for the Counter renders

We ran ComfyUI 0.50.0 on Windows 11 with an RTX 4070 Ti (12 GB) and 32 GB of system memory. These were the [ComfyUI launch options](https://github.com/comfyanonymous/ComfyUI/blob/908b255d84823bcd8449ce149bdd1ef3706a6490/comfy/cli_args.py#L142-L209) for both Wan and MiniMax H3. For a source installation, use ComfyUI’s Python environment in its own folder.

```sh
python main.py --cache-none --fast-disk --vram-headroom 0.9 --disable-pinned-memory --preview-method none --use-pytorch-cross-attention
```

Use your existing server if it already fits the shot. The command assumes fast local storage. It disables node caching and live previews. During testing we also split attention into blocks of 1,024 query rows, kept all keys and values, and paused between GPU bursts for cooling. These machine-specific changes sit outside the workflow JSON and launch options. The test does not establish a minimum memory requirement. [H3 memory use and timing](counter.md#refine-a-take)

## Compare the result offline

Both 9.4 s ZIPs keep the original recording. The H3 workflow uses it in `input/`. Wan uses a separate outline in `input/` and keeps the original in `review/`. Only the two files in `input/` go to ComfyUI.

From the extracted folder, replace `RESULT.mp4` with the path to ComfyUI’s finished video. Use the standalone 226-frame clip at 24 fps. You need Python 3.10+, FFmpeg with libx264 and ffprobe.

```sh
python review/compare.py "RESULT.mp4" --visual --report check.html
```

Open `check.html` in your browser. Both views share one video clock. Step through the frames, drag the slider or slow playback to inspect cloth and contact. The file embeds both clips and works offline. The same sharing restrictions apply as for the original result.

For **Counter in blue satin** at the default camera angle, replace `--visual` with `--satin` to estimate [hand and neckline motion](counter.md#check-the-timing-of-a-new-take). The three **Reach** buttons show how early or late the AI hand turned when both clips have three clear wipes. Use `--visual` for other poses, camera moves or outfits. Choose a fresh report filename each time.

## Wipe · 5 s

[**Record a mesh**](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&view=mesh&frame=table&outfit=top&fabric=lagoon#lab) · [**Try the Wipe ZIP**](https://nasdin.github.io/NatuRust-Nedo/motion-example.zip) · [Raw mesh MP4](../assets/demos/naturust-mesh.mp4) · [Workflow JSON](motion-h3.json)

Give MiniMax H3 two inputs. **Video 1** supplies the performance you recorded in Motion Lab. **Picture 1** supplies the person, clothing and setting. You can try a new character without recording the performance again.

## From a take to a video

1. In Motion Lab, select **3D avatar → Mesh**. Frame the action. If paused, press **Play**. Select **Live · 5 s** and then **Record mesh · 5 s**. Keep the tab visible. Orbit, change pose or interact with the avatar during the take. Use **Solid** for a shaded guide if the grid appears in the result.
2. Select **ComfyUI ZIP** after the recording finishes. The browser packages your video, one fictional adult sample portrait, a ready-to-open workflow and a setup note. You can also download the video by itself. No recording is sent to a server.
3. Unzip the file. Copy both files inside `input/` into `ComfyUI/input/`. Use a current local [ComfyUI](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native) installation with the five files below. Refresh its model list, then drag **motion-h3.json** onto the canvas.
4. Check the previews in **01 · Your adult character** and **02 · Motion Lab take**. Use the sample or select your own generated portrait in **Load Image**. For a new video, select your 24 fps export in **Load Video**. Keep the camera angle and framing close to the portrait.
5. Adjust the prompt in **03** and press **Run**. The graph saves a silent five-second MP4 under `ComfyUI/output/NatuRust/`. Review the movement before sharing. The filename identifies AI-generated output. Add a visible disclosure when sharing.

The [starter ZIP](https://nasdin.github.io/NatuRust-Nedo/motion-example.zip) contains the actual five-second Wipe recording from the browser, a [table portrait](../web/media/table.png) and the same graph. Start at step 3 to try it. All generation happens in ComfyUI on your hardware. The ZIP contains no model weights, custom nodes, API keys or generated film.

## What happened in the Wipe test

We imported the [workflow](motion-h3.json) unchanged in ComfyUI. All 21 nodes and 24 connections loaded. A GeForce RTX 4070 Ti with 12 GB of VRAM rendered the clip in 14 minutes using the five models below, 20 steps and seed `27182818`. This is one run on one machine.

| Check | Browser guide | H3 output |
| --- | --- | --- |
| Video | 576 × 768, 24 fps, 5 s | 576 × 768, 24 fps, 5 s |
| Frames | 120, padded to 124 in the graph | 120 distinct frames after trimming |
| Cloth reaches the rightmost point | 1.21 s | 1.38 s |
| Horizontal travel of the cloth | About 30% of the frame width | About 40% of the frame width |

The wiping hand followed the cloth, the other hand stayed planted and the kitchen and dress stayed consistent. We saw no grid in the 120 output frames. The reach went farther and peaked about 0.17 seconds later. For a closer match, frame the portrait at the same distance and camera angle as the guide. The pause near the end is in the source motion.

## Choose a different character

Create a single portrait in your preferred image generator. For the Wipe example, try this prompt.

> A waist-up photograph of one fictional 20-year-old adult East Asian woman with a full bust, dark hair tied back and an opaque blue satin dress. She leans forward slightly over a wooden table. One hand rests on a folded cloth and the other rests on the tabletop. Both hands and her whole face are visible. A softly lit apartment at dusk, warm window light, natural skin texture. Vertical 3:4 frame.

Choose that image in **Load Image**. Use the supplied motion prompt as a starting point. For this particular take you can replace it with the following.

> The adult woman in `<Picture 1>` performs the movement of the figure in `<Video 1>`. Keep her face, dress and room from the portrait. Follow the wiping hand across the table and back in time with the guide. Keep the other hand planted and let the shoulders follow the reach. One continuous live-action shot with the same camera angle and natural fabric movement.

Use an adult character you created or have permission to animate. Choose a portrait showing the limbs that matter for the action. For a run or jump, use **Full body** and a standing character.

## Install the models once

Open the workflow to see the model download prompts or place the files manually. Review the [H3 license](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE), including its territorial and commercial terms, and the [Character Swap model card](https://huggingface.co/akatz-ai/MiniMax-H3-Character-Swap-LoRA) before downloading or using the models.

| Under `ComfyUI/models/` | File |
| --- | --- |
| `diffusion_models/` | [minimax_h3_ref2va_pruned_w6a8.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_ref2va_pruned_w6a8.safetensors) |
| `text_encoders/` | [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) |
| `vae/` | [minimax_h3_video_vae_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_video_vae_int8_convrot.safetensors) |
| `vae/` | [minimax_h3_audio_vae_fp32.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_audio_vae_fp32.safetensors) |
| `loras/` | [h3_character_swap_v1.5.safetensors](https://huggingface.co/akatz-ai/MiniMax-H3-Character-Swap-LoRA/resolve/main/h3_character_swap_v1.5.safetensors) |

Allow tens of gigabytes for the models. This graph uses [native reference conditioning](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native#minimax-h3-character-swap), the Character Swap adapter at 1.0, 20 steps, `res_multistep`, a simple scheduler and a fixed seed. It renders at 576 × 768. If memory is tight, try 384 × 512 at the same aspect ratio.

## What transfers

The guide is a rendered video of the moving surface. It records camera motion, pose and visible contact. The model infers movement from pixels. It can change details such as fingers, timing or fabric response. Use the original recording and the lab’s CSV for measurements. A video file does not contain editable 3D geometry.

[H3 reads references at 24 fps](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native). Its [reference node](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_minimax_h3.py) trims to a frame count of 17k + 5. The graph repeats the last of the 120 frames four times, giving H3 124 frames. It keeps the first 120 frames of the decoded result. This preserves all five seconds of input without a speed change. Use the matching workflow for motion clips exported by this version of the lab.

- **The imported nodes are missing or red.** Update ComfyUI, restart, refresh the model list and check the five filenames. Use the reference-to-video model with `ref2va` in the name.
- **The old take appears.** Pick the new clip in Load Video and check its preview. Each personal ZIP names its motion file separately.
- **The grid survives in the result.** Record the same action with **Solid** selected. Keep the same portrait and seed to compare.
- **The browser offers WebM.** The ZIP points Load Video at that file. If your installation cannot decode VP9, convert the guide with `ffmpeg -i input.webm -an -r 24 -c:v libx264 -pix_fmt yuv420p motion.mp4` and select the MP4.
