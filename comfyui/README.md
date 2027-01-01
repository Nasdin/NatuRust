# NatuRust for ComfyUI

[Download the ComfyUI kit](https://nasdin.github.io/NatuRust/naturust-comfyui.zip) · [Try it in a browser](https://nasdin.github.io/NatuRust/#film)

## Run the included example

You need a recent [ComfyUI](https://docs.comfy.org/installation/system_requirements) installation. The example uses a prerecorded 3D avatar, so no diffusion model, GPU or API key is required.

1. Unzip the kit. Copy the entire `custom_nodes/naturust` folder to your ComfyUI `custom_nodes` folder. Copy the files from `input` into ComfyUI’s `input` folder.
2. Use the Python interpreter that runs ComfyUI. From the ComfyUI folder run `python -m pip install -r custom_nodes/naturust/requirements.txt`. On Windows portable, run `.\python_embeded\python.exe -m pip install -r .\ComfyUI\custom_nodes\naturust\requirements.txt` from the portable root. Restart ComfyUI.
3. Drag `workflows/01-apply-to-video.json` onto the canvas. Select **Run**. Look in `output/NatuRust` for a five-second MP4 with a moving grid. Turn **show_mesh** off for the rendered fabric.
4. To use another shot, choose your own clothed fictional adult in **Load Video**. Adjust **center_x** and **center_y** to the middle of the bodice in the first frame. Use **view_width_mm** to set how wide the frame is at chest depth. Check alignment in mesh mode first.

Use the files directly under `workflows/` in the editor. The `workflows/api/` variants are prompt objects for API clients. The node returns a batch of RGB images and a CSV string of left and right N3 displacements in millimetres. Its Python adapter runs the same self-contained Rust WebAssembly module as the website. The kit contains no weights or keys.

## Generate a clip locally

For `02-portrait-to-video.json`, put [ltxv-2b-0.9.8-distilled.safetensors](https://huggingface.co/Lightricks/LTX-Video/resolve/main/ltxv-2b-0.9.8-distilled.safetensors) in `models/checkpoints/` and [t5xxl_fp16.safetensors](https://huggingface.co/comfyanonymous/flux_text_encoders/resolve/main/t5xxl_fp16.safetensors) in `models/text_encoders/`. Read the [LTX-Video license](https://huggingface.co/Lightricks/LTX-Video/blob/main/LICENSE) before use.

Restart ComfyUI, load workflow 02 and choose **aria.png**. Set a consistent scene prompt and run. The graph generates 121 frames at 320 × 480, keeps the first 120 at 24 fps and saves both the source and simulated videos. Keep the face and shoulders visible. Label generated media as AI-generated.

## Troubleshooting

- **Missing node** — Check the startup log. The `naturust` folder must contain `__init__.py`, `requirements.txt` and `naturust.wasm`. Install the requirements in the same Python environment as the server.
- **Missing model** — Match the filename and folder above, then refresh the model list. You can always run 01 with a prerecorded file.
- **Low memory** — Start with a short, small clip. ComfyUI keeps entire batches of frames in memory. Use a small source or render a shorter sequence.
- **Drifting mesh** — Use a fixed camera, a front-facing subject, a close fit and one continuous take. Cuts, occlusion, fast rotations and zooms can break the tracker.
