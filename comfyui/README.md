# NatuRust for ComfyUI

[Download the ComfyUI kit](https://nasdin.github.io/NatuRust/naturust-comfyui.zip) · [Try it in a browser](https://nasdin.github.io/NatuRust/#film)

## Run the included example

You need a recent [ComfyUI](https://docs.comfy.org/installation/system_requirements) installation. The example uses a prerecorded 3D avatar, so no diffusion model, GPU or API key is required.

1. Unzip the kit. Copy the entire `custom_nodes/naturust` folder to your ComfyUI `custom_nodes` folder. Copy the files from `input` into ComfyUI’s `input` folder.
2. Use the Python interpreter that runs ComfyUI. From the ComfyUI folder run `python -m pip install -r custom_nodes/naturust/requirements.txt`. On Windows portable, run `.\python_embeded\python.exe -m pip install -r .\ComfyUI\custom_nodes\naturust\requirements.txt` from the portable root. Restart ComfyUI.
3. Drag `workflows/01-apply-to-video.json` onto the canvas. Select **Run**. Look in `output/NatuRust` for a five-second MP4 with a moving grid. Turn **show_mesh** off for the rendered fabric. Select **aria-base.mp4** for the AI dinner shot with centre (0.525, 0.595) and width 590 mm.
4. To use another shot, choose your own clothed fictional adult in **Load Video**. Adjust **center_x** and **center_y** to the middle of the bodice in the first frame. Use **view_width_mm** to set how wide the frame is at chest depth. Check alignment in mesh mode first.

The **motion** menu defaults to **tracked**. Select **bounce**, **lean** or another lab preset to change the simulation drive while keeping the tracking. **rest** shows the source without secondary motion added.

Use the files directly under `workflows/` in the editor. The `workflows/api/` variants are prompt objects for API clients. The node returns a batch of RGB images and a CSV string of left and right N3 displacements in millimetres. Its Python adapter runs the same self-contained Rust WebAssembly module as the website. The kit contains no weights or keys.

## Generate a clip locally

For `02-portrait-to-video.json`, put [ltxv-2b-0.9.8-distilled.safetensors](https://huggingface.co/Lightricks/LTX-Video/resolve/main/ltxv-2b-0.9.8-distilled.safetensors) in `models/checkpoints/` and [t5xxl_fp16.safetensors](https://huggingface.co/comfyanonymous/flux_text_encoders/resolve/main/t5xxl_fp16.safetensors) in `models/text_encoders/`. Read the [LTX-Video license](https://huggingface.co/Lightricks/LTX-Video/blob/main/LTX-Video-Open-Weights-License-0.X.txt) before use.

Restart ComfyUI, load workflow 02 and choose **aria.png**. Set a consistent scene prompt and run. The graph generates 121 frames at 320 × 480, keeps the first 120 at 24 fps and saves both the source and simulated videos. Keep the face and shoulders visible. Label generated media as AI-generated.

## Troubleshooting

- **Missing node** — Check the startup log. The `naturust` folder must contain `__init__.py`, `requirements.txt` and `naturust.wasm`. Install the requirements in the same Python environment as the server.
- **Missing model** — Match the filename and folder above, then refresh the model list. You can always run 01 with a prerecorded file.
- **Low memory** — Start with a short, small clip. ComfyUI keeps entire batches of frames in memory. Use a small source or render a shorter sequence.
- **Drifting mesh** — Use a fixed camera, a front-facing subject, a close fit and one continuous take. Cuts, occlusion, fast rotations and zooms can break the tracker.

## MiniMax H3 on your own GPU

This path uses ComfyUI’s built-in [MiniMax H3 nodes](https://docs.comfy.org/tutorials/video/minimax/minimax-h3). It runs on your machine without an API key. The browser makes the guide and packages your shot. Your local installation runs the video model.

Review the [H3 video license](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) and [H3 Image terms](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image) before downloading weights. The video license, sections I and V, excludes the EU, UK, Republic of Korea and US, including use, distribution and display of outputs there. Keep generated clips in permitted territories, label them as AI-generated and check commercial terms separately. The kit contains no MiniMax weights, inference code or model outputs. [Report an issue](https://github.com/Nasdin/NatuRust/issues).

### Make a five-second video from a portrait

1. Open [Video Studio](https://nasdin.github.io/NatuRust/#studio), choose a pose and motion, then **Build kit with this pose**. This creates a ZIP locally. The starter kit also works with its default portrait and Lean guide.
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
6. Review the model’s interpretation. To add a calibrated layer, open the clip in [Live Film](https://nasdin.github.io/NatuRust/#film) or workflow 01. Start with low motion, view the mesh and adjust the centre. A video model can already add secondary motion. Avoid doubling it.

### Make another fictional adult portrait

The three included portraits let you skip this download. For an original character, load `04-minimax-h3-portrait.json`. Choose an opaque outfit, a fixed waist-up composition and a clear view of both shoulders. Install these independent image-generation weights first.

| Folder | File |
| --- | --- |
| `diffusion_models` | [minimax_h3_image_pruned_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/tree/main/diffusion_models) |
| `text_encoders` | [qwen3vl_32b_minimax_h3_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/text_encoders) |
| `vae` | [minimax_h3_image_vae_fp16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/tree/main/vae) |

Run it, inspect the saved PNG, then select that image in workflow 03. This is a direct prompt graph. It omits the optional automatic prompt-expansion model. See the [portrait prompts and scene notes](https://github.com/Nasdin/NatuRust/blob/main/docs/prompts.md).
