# NatuRust for ComfyUI

[Download the ComfyUI kit](https://nasdin.github.io/NatuRust-Nedo/naturust-comfyui.zip) · [Try it in a browser](https://nasdin.github.io/NatuRust-Nedo/#film)

## Which workflow do I need?

| Goal | Open in ComfyUI | What you supply |
| --- | --- | --- |
| Test the Rust simulation on an existing clip | `01-apply-to-video.json` | Only the kit and the Python requirements below |
| Animate one of the portraits with LTX-Video | `02-portrait-to-video.json` | Two LTX files |
| Recreate the public table or close-up shot | `02b-ltx-table.json` or `02c-ltx-silk.json` | The same LTX files |
| Direct the character with your own five-second performance | `03-minimax-h3-reference.json` from a custom ZIP | Five MiniMax H3 files |
| Reproduce a fixed local H3 setup | `03b` for Ruby, `03c` for Table, `03d` for Silk | The same five H3 files |
| Create a new portrait locally | `04-minimax-h3-portrait.json` | Three H3 Image files |

The ZIP contains the editable graphs and their API equivalents. Drag a JSON file from `workflows/` onto the canvas. The files under `workflows/api/` are for API clients. If you downloaded the code from GitHub, build the site first and open `dist/naturust-comfyui.zip`. The compiled module is included in the ZIP.

## Run the included example

You need a recent [ComfyUI](https://docs.comfy.org/installation/system_requirements) installation. The example uses a prerecorded 3D avatar, so no diffusion model, GPU or API key is required.

1. Unzip the kit. Copy the entire `custom_nodes/naturust` folder to your ComfyUI `custom_nodes` folder. Copy the files from `input` into ComfyUI’s `input` folder.
2. Use the Python interpreter that runs ComfyUI. From the ComfyUI folder run `python -m pip install -r custom_nodes/naturust/requirements.txt`. On Windows portable, run `.\python_embeded\python.exe -m pip install -r .\ComfyUI\custom_nodes\naturust\requirements.txt` from the portable root. Restart ComfyUI.
3. Drag `workflows/01-apply-to-video.json` onto the canvas. Select **Run**. Look in `output/NatuRust` for a five-second MP4 with a moving grid. Turn **show_mesh** off for the rendered fabric. Select **table-base.mp4** for the AI table wipe with centre (0.53, 0.565) and width 660 mm.
4. To use another shot, choose your own clothed fictional adult in **Load Video**. Adjust **center_x** and **center_y** to the middle of the bodice in the first frame. Use **view_width_mm** to set how wide the frame is at chest depth. Check alignment in mesh mode first.

The starter node uses **750 mL** per side, **none** for support, **1.50** for softness and **1.00** for damping. In a kit built in Video Studio, workflow **02** carries your chosen fit. Workflow **01** keeps the original sample settings.

For an optional installation check, open the unzipped kit in a terminal and run `python check_kit.py /path/to/ComfyUI` with ComfyUI’s Python. Pass the folder containing `main.py`. The check loads the bundled Rust node, runs the sample at 144 × 192 on CPU, and prints the vertical travel for tracking and all 11 presets. Expect `Passed 12 tracks on CPU.` It needs no running server or model downloads.

The **motion** menu defaults to **tracked**. Select **satin**, **bounce**, **lean** or another lab preset to change the simulation drive while keeping the tracking. **rest** shows the source without secondary motion added.

The node returns a batch of RGB images and a CSV string of left and right N3 displacements in millimetres. Its Python adapter runs the same self-contained Rust WebAssembly module as the website. The kit contains no weights or keys.

## Animate a portrait with LTX-Video

For `02-portrait-to-video.json`, put [ltxv-2b-0.9.8-distilled.safetensors](https://huggingface.co/Lightricks/LTX-Video/resolve/main/ltxv-2b-0.9.8-distilled.safetensors) in `models/checkpoints/` and [t5xxl_fp16.safetensors](https://huggingface.co/comfyanonymous/flux_text_encoders/resolve/main/t5xxl_fp16.safetensors) in `models/text_encoders/`. Read the [LTX-Video license](https://huggingface.co/Lightricks/LTX-Video/blob/main/LTX-Video-Open-Weights-License-0.X.txt) before use.

Restart ComfyUI, load workflow 02 and choose **ruby.png**. Set a consistent scene prompt and run. The graph generates 121 frames at 320 × 480, keeps the first 120 at 24 fps and saves both the source and simulated videos. Keep the face and shoulders visible. Label generated media as AI-generated.

Workflows **02b** and **02c** render at 512 × 768 with the same 121-to-120 frame trim. A masked end image guides the background while the subject moves. The example seeds are 42 and 873, respectively. These are the public films. The MP4 guide is an input to H3 only. LTX-Video gets its movement from text and image conditioning.

[Scene prompts, settings and source portraits](https://github.com/Nasdin/NatuRust-Nedo/blob/main/docs/prompts.md) · [Try the comparison viewer](https://nasdin.github.io/NatuRust-Nedo/?shot=silk&view=split#film)

## Tracking a new render

Use **01** with a short, continuous shot of one clothed fictional adult. Enable **show_mesh**, line up the grid and turn it off for a clean export. Start with these first-frame settings for the supplied clips. Fresh generations and other models often need different values.

| Source | Centre X | Centre Y | View width in mm |
| --- | ---: | ---: | ---: |
| `bounce.mp4` | 0.505 | 0.60 | 725 |
| `silk-base.mp4` | 0.51 | 0.73 | 465 |
| `table-base.mp4` | 0.53 | 0.565 | 660 |
| `ruby-base.mp4` | 0.52 | 0.58 | 610 |
| `terrace-base.mp4` | 0.57 | 0.505 | 725 |

For instance, our local **03d** output aligned at (0.535, 0.85) and 645 mm. We used 400 mL per side, bra support, softness 1 and damping 1. The forearm briefly crosses the fabric during the sweep. Inspect the entire clip before saving.

## Troubleshooting

- **Missing node** — Check the startup log. The `naturust` folder must contain `__init__.py`, `requirements.txt` and `naturust.wasm`. Install the requirements in the same Python environment as the server.
- **Missing model** — Match the filename and folder above, then refresh the model list. You can always run 01 with a prerecorded file.
- **Low memory** — Start with a short, small clip. ComfyUI keeps entire batches of frames in memory. Use a small source or render a shorter sequence.
- **Drifting mesh** — Use a fixed camera, a front-facing subject, a close fit and one continuous take. Cuts, occlusion, fast rotations and zooms can break the tracker.

## MiniMax H3 on your own GPU

This path uses ComfyUI’s built-in [MiniMax H3 nodes](https://docs.comfy.org/tutorials/video/minimax/minimax-h3). It runs on your machine without an API key. The browser makes the guide and packages your shot. Your local installation runs the video model.

Review the [H3 video license](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) and [H3 Image terms](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image) before downloading weights. The video license, sections I and V, excludes the EU, UK, Republic of Korea and US, including use, distribution and display of outputs there. Keep generated clips in permitted territories, label them as AI-generated and check commercial terms separately. The kit contains no MiniMax weights, inference code or model outputs. [Report an issue](https://github.com/Nasdin/NatuRust-Nedo/issues).

### Make a five-second video from a portrait

1. Open [Motion Lab](https://nasdin.github.io/NatuRust-Nedo/?motion=wipe&frame=table&view=split#lab), set the camera and choose **Record 5 s for MiniMax**. Move the model, press a point, or change pose. After five seconds [Video Studio](https://nasdin.github.io/NatuRust-Nedo/#studio) opens the clean guide. Pick a portrait and click **Build kit with this pose**. For a ready-made guide, open Video Studio directly and choose a preset. Both paths run locally. The ZIP includes `SHOT.md` with the initial outfit, support, lighting, drape, cloth feedback and NeDO settings. The MP4 carries any changes made during a take.
2. Unzip and copy the files under `input/` into ComfyUI’s input folder. Load `workflows/03-minimax-h3-reference.json`. Update ComfyUI if it cannot find **MiniMax H3 Reference to Video**. The graph uses only core nodes.
3. Put the following files in the matching folders under `ComfyUI/models/`. Download from [Comfy-Org’s H3 repository](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main). The five files total about 37 GB. Allow extra space for ComfyUI, caches and video output.

| Folder | File |
| --- | --- |
| `diffusion_models` | [minimax_h3_ref2va_pruned_w6a8.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/diffusion_models) |
| `text_encoders` | [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/text_encoders) |
| `vae` | [minimax_h3_video_vae_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/vae) |
| `vae` | [minimax_h3_audio_vae_fp32.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/vae) |
| `loras` | [minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/loras) |

4. Refresh the model list and check the portrait and guide previews. The prompt uses `<Picture 1>` for the subject and `<Video 1>` for movement. The guide is sampled at 24 fps. Four extra hold frames bring 120 frames to 124, the required 17k + 5 shape.
5. Run the graph. The Turbo LoRA pairs with **4 steps** and **res_multistep**. The graph decodes the picture stream, keeps the first 120 frames and saves a silent five-second MP4 under `output/NatuRust`. If you bypass the LoRA, also change the scheduler to 20 steps.
6. Review the model’s interpretation. To add a calibrated layer, open the clip in [Live Film](https://nasdin.github.io/NatuRust-Nedo/#film) or workflow 01. Start with low motion, view the mesh and adjust the centre. A video model can already add secondary motion. Avoid doubling it.

### Fixed H3 examples

The current kit uses three recordings from Motion Lab. **03** and **03b** pair Ruby with a lean. The latter anchors the portrait at frame 47. **03c** uses `table-guide-24.mp4` to show the wiping hand and the table. **03d** uses `silk-guide-24.mp4` to frame the same motion up close. In a custom ZIP, **03** reads your own `motion-24.mp4`. The other examples keep their bundled inputs.

#### Original GPU runs

The timings below apply to the original guides. We checked the updated inputs for framing, playback and timing. We have not rerun H3 with them.

We ran the original graphs in ComfyUI 0.50.0 on a GeForce RTX 4070 Ti with 12 GB VRAM and 32 GB system RAM. All three runs used seed 27182818, the W6A8 reference model and the four-step Turbo LoRA. The times are individual runs on that machine. Loading models from disk can take longer.

| Graph | Input portrait | Original motion file | Anchor frame | Output size | Generation time |
| --- | --- | --- | ---: | --- | ---: |
| 03b | Ruby | `lean-guide-24.mp4` | 47 | 448 × 672 | 60.8 s |
| 03c | Table | `lean-guide-24.mp4` | 0 | 576 × 864 | 94.6 s |
| 03d | Silk | `silk-guide-24.mp4` | 0 | 576 × 864 | 94.6 s |

To repeat the timed runs, use the [original graphs](https://github.com/Nasdin/NatuRust-Nedo/tree/213c807a13aca255dba3aa597996f1c170c7f6b2/comfyui/workflows) and download the [lean guide](https://github.com/Nasdin/NatuRust-Nedo/blob/213c807a13aca255dba3aa597996f1c170c7f6b2/assets/lean-guide-24.mp4) for 03b and 03c or the [close-up guide](https://github.com/Nasdin/NatuRust-Nedo/blob/213c807a13aca255dba3aa597996f1c170c7f6b2/assets/silk-guide-24.mp4) for 03d. Place the MP4 in a separate copy of the kit’s `input` folder so you can keep both sets of recordings.

This is the launch command for the tested Python environment on Windows. Run it inside the ComfyUI folder after installing ComfyUI and its dependencies. The optional flags make use of fast local storage and reserve GPU headroom. The server listens only on your machine.

```powershell
python main.py --listen 127.0.0.1 --port 8199 --fast-disk --disable-pinned-memory --cache-none --vram-headroom 0.65 --use-pytorch-cross-attention
```

Open [the local editor](http://127.0.0.1:8199/). If an older build lacks a flag or graph node, update ComfyUI or try the [official H3 workflow](https://docs.comfy.org/tutorials/video/minimax/minimax-h3). Avoid starting a second server when your existing installation is running.

### Make another fictional adult portrait

The four included portraits let you skip this download. For an original character, load `04-minimax-h3-portrait.json`. Choose an opaque outfit, a fixed waist-up composition and a clear view of both shoulders. Install these independent image-generation weights first.

| Folder | File |
| --- | --- |
| `diffusion_models` | [minimax_h3_image_pruned_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/tree/main/diffusion_models) |
| `text_encoders` | [qwen3vl_32b_minimax_h3_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/text_encoders) |
| `vae` | [minimax_h3_image_vae_fp16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/tree/main/vae) |

Run it, inspect the saved PNG, then select that image in workflow 03. This is a direct prompt graph. It omits the optional automatic prompt-expansion model. See the [portrait prompts and scene notes](https://github.com/Nasdin/NatuRust-Nedo/blob/main/docs/prompts.md).
