# From satin to a moving outline

[**Download the Wan starter**](https://nasdin.github.io/NatuRust-Nedo/counter-wan.zip) · [**Open Counter**](https://nasdin.github.io/NatuRust-Nedo/?motion=counter&outfit=dress&view=solid&light=window#lab) · [Portrait](../web/media/counter.png) · [Outline MP4](../assets/demos/counter-outline.mp4)

Follow the moving hand across the counter. The browser traces its position, the folds in the dress and the arm resting on the worktop. In ComfyUI, Wan 2.1 VACE uses those moving lines to guide a new shot. A separate portrait supplies the person, fabric and room.

<p align="center">
  <a href="../assets/demos/counter-outline.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset="../assets/demos/counter-outlines-still.webp"><img src="../assets/demos/counter-outlines.webp" width="672" alt="The satin Counter take and its moving black and white outlines, side by side"></picture></a>
</p>

## Try it on your GPU

1. Unzip the [Wan starter](https://nasdin.github.io/NatuRust-Nedo/counter-wan.zip) into a new folder. It contains two inputs, an editor workflow, an API graph and an optional Python runner. All three model files are separate downloads.
2. Use the [model installer](README.md#install-the-models) or put the files below in the listed folders under `ComfyUI/models/`. Copy the **two files** in the ZIP’s `input/` folder to `ComfyUI/input/`. Refresh the model list or restart ComfyUI.
3. Drop **motion-wan.json** onto the ComfyUI canvas. Check the portrait in **02** and the moving lines in **03**. If either looks wrong, select the files you just copied. The portrait should show a fictional adult in ice-blue satin. The other preview should be white outlines on black.
4. Press **Run**. Look in `ComfyUI/output/NatuRust/` for the silent MP4. The intermediate latent goes in `latents/`. Open [`compare.html`](README.md#compare-in-your-browser) in the extracted folder and select the MP4. Compare the moving hand, the planted hand and the neckline with the guide. Label the video as AI-generated when sharing.

| File | Put it under `models/` in |
| --- | --- |
| [Wan 2.1 VACE 1.3B FP16](https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/ddc3310a3aea914622253a6ef0f14b114ef62f3d/split_files/diffusion_models/wan2.1_vace_1.3B_fp16.safetensors) | `diffusion_models/` |
| [UMT5 XXL scaled FP8](https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/ddc3310a3aea914622253a6ef0f14b114ef62f3d/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors) | `text_encoders/` |
| [Wan 2.1 VAE](https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/ddc3310a3aea914622253a6ef0f14b114ef62f3d/split_files/vae/wan_2.1_vae.safetensors) | `vae/` |

The ZIP’s `README.txt` includes filenames and SHA-256 checksums. With the extracted folder next to `ComfyUI/`, the walkthrough uses the command below. Adjust the quoted path if you keep models elsewhere. The three files total 11.30 GB on disk.

```sh
python get_models.py "../ComfyUI/models" --download
```

See the [model card](https://huggingface.co/Wan-AI/Wan2.1-VACE-1.3B) and [Wan license](https://github.com/Wan-Video/Wan2.1#license-agreement). This workflow uses native nodes and runs locally without an API key.

## Record your own take

Open [Counter in satin](https://nasdin.github.io/NatuRust-Nedo/?motion=counter&outfit=dress&view=solid&light=window#lab). Select **Solid → Full cycle · 9.4 s → Export avatar · 9.4 s**. For a camera move, a touch or a different pose, use **Live · 9.4 s**. Keep the tab visible. Choose **Wan ZIP** when the take is ready. Your original MP4 or WebM stays in the ZIP under `review/`. Use the included [offline comparison](README.md#compare-the-result-offline) to check the result against that recording.

The browser [traces the video](../web/src/outline.rs) on your device. Solid gives clean lines. Mesh adds a grid that the video model may reproduce. Five-second takes and photo recordings do not offer a Wan ZIP.

To change the character, choose your own portrait of a fictional adult in opaque clothing in **02**. Match the angle, crop and hand positions. Edit the description in **01** to match. Keep the same outline to compare two characters performing one action.

## Run from a terminal

With ComfyUI running locally, open the extracted folder in a terminal. Use Python 3.10 or later.

```sh
python run.py
python run.py --run
```

The first command verifies the outline checksum and checks installed model names and nodes. The second sends the inputs to ComfyUI on `127.0.0.1`, queues the API graph and prints a job ID. Use `--port 8000` for a server on port 8000. Use `--resume JOB_ID` to reconnect. Use `--portrait portrait.png` and `--prompt "Your shot description"` to change the shot. Export another Wan ZIP to change the motion. Keep the [H3 ZIP](counter.md) in its own folder.

To [save and review the output](README.md#save-a-video-and-a-comparison-together) in one command, use `python run.py --run --review take-01` in place of `python run.py --run`. If a job is already running, use `python run.py --resume JOB_ID --review take-01`.

## What the graph does

The [editor workflow](counter-wan.json) and [API graph](counter-wan.api.json) use the same settings. In ComfyUI 0.50.0 we checked every input on the 18 nodes, the 23 connections and the moving outline beside the portrait. See the [desktop launch options](README.md#desktop-used-for-the-counter-renders).

| Setting | Value |
| --- | --- |
| Original [3D guide](../assets/demos/counter-guide.mp4) | 608 × 896, 226 frames at 24 fps |
| Moving outline | 480 × 704, first 225 frames at 24 fps |
| Sampling | UniPC, simple schedule, 24 steps, CFG 5, shift 5, strength 1, seed `27182818` |
| Output | 480 × 704, 226 frames at 24 fps |

The graph uses 225 frames to fit Wan’s `4n + 1` temporal layout. After decoding, it holds the last frame for one extra tick to match the 9.42-second guide. The last instant is a hold. The model can redraw fingers, the towel or the dress and change timing. Use the [3D measurements](../docs/clothing.md#follow-the-satin-cowl-through-three-wipes) for the simulation and [compare the palm tracks](counter.md#check-the-timing-of-a-new-take) to assess a generated take.
