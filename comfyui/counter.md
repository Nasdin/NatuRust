# Counter · three wipes in 226 frames

[**Export a full cycle**](https://nasdin.github.io/NatuRust-Nedo/?motion=counter&outfit=blouse&view=solid&light=window#lab) · [**Get the complete ZIP**](https://nasdin.github.io/NatuRust-Nedo/counter-example.zip) · [Editor graph](counter-h3.json) · [API graph](counter-h3.api.json)

## Make a local MiniMax H3 video

1. Check the [H3 Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) before downloading or running weights. Sections I.5 and V.4 restrict use and display of generated output in the EU, UK, Republic of Korea and US. The example ZIP contains inputs and workflow instructions only.
2. For the exact test inputs, unzip the [starter](https://nasdin.github.io/NatuRust-Nedo/counter-example.zip). For a new take, open [Counter](https://nasdin.github.io/NatuRust-Nedo/?motion=counter&outfit=blouse&view=solid&light=window#lab), keep whole-body motion on and Glass off, and select **Full cycle · 9.4 s → Export avatar · 9.4 s → ComfyUI ZIP**. Use **Mesh** for a grid or **Solid** to keep lines out of the guide. Choose **Live · 9.4 s** for a camera move or touch.
3. Copy the two files inside `input/` into `ComfyUI/input/`. Put the seven models below in their respective folders. Restart [ComfyUI with native MiniMax H3 support](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native). We used 0.50.0. No external API, paid credits or custom nodes are required.
4. Drop the top-level **motion-h3.json** from the ZIP on the canvas. Check **01** for the portrait and **02** for the motion. For a new character, choose a single image of a fictional adult in opaque clothing at the same camera angle. Describe that image and the recorded action in **03**. Preserve the two references `<Video 1>` and `<Picture 1>`.
5. Select **Run**. Look for the silent MP4 in `ComfyUI/output/NatuRust/` and the video latent under `latents/`. The graph separates the video before decoding. H3’s joint representation still needs the audio VAE. Compare the hand, towel and gaze with the guide before choosing another seed.

The API equivalent is in `api/motion-h3.api.json` inside the ZIP. In the repository the two graphs are named `counter-h3.json` and `counter-h3.api.json`. To use the repository graphs directly, rename the two source files to `naturust-counter.mp4` and `naturust-counter.png`. The ZIP already has the right names.

### Run from a terminal

The [starter](https://nasdin.github.io/NatuRust-Nedo/counter-example.zip) and your own **9.4 s** ZIPs include [run.py](run.py). Start ComfyUI on this computer. Open a terminal in the extracted folder and use Python 3.10 or later. Use `python3` on systems where Python 3 has that name.

```sh
python run.py
python run.py --run
```

The first command reads the [local ComfyUI inventory](https://docs.comfy.org/development/comfyui-server/comms_routes) and checks the inputs, node types and model filenames. It reports missing files together. It cannot check GPU capacity or weight integrity. The second command copies the two inputs to the local server, queues one job and prints its ID and final MP4 path. A matching cached result can be reused by ComfyUI. Run only kits you trust.

- **Change the port** with `--port 8000` if that is where your ComfyUI desktop app listens. Only `127.0.0.1` is used.
- **Change the take** with `--guide my-take.mp4 --portrait character.png`. Personal guides need FFprobe on your PATH or the PyAV module from ComfyUI’s Python environment. A clip of the wrong length, size or frame rate stops before the upload.
- **Change the prompt** with `--prompt "Follow <Video 1> using the adult character and kitchen from <Picture 1>."`. The command reads the API graph. Editing the canvas graph in the browser changes only editor runs.
- **Reconnect** with `python run.py --resume JOB_ID`. Closing the terminal leaves a queued job alone. Check the queue before starting another one.

The script never installs weights or calls a cloud service. Check the H3 license above before running. For **5 s** takes use the [editor workflow](README.md).

## Local test

We used the [reference post](https://x.com/onanidevil/status/2139151487062429992) and [original write-up](https://x.com/fanju_ai/status/2137035747269988580) as a shot and workflow reference. The [Rust performance](../film/src/counter.rs), portrait and set were created for Motion Lab. The native ComfyUI graph uses Ref2VA W6A8, Character Swap v1.5 at 0.80, Motion Repair V2 at 0.45 and Ref2V Turbo at 1.0, in that order. It uses `res_multistep`, the simple schedule, four steps, full denoise and seed `27182818`. We used native nodes in place of Mie-Tela. We left out the unspecified oil-removal adapter.

The first pass took **11 min 39 s** on a 12 GB RTX 4070 Ti. It decoded to 226 distinct 608 × 896 frames at 24 fps. The stationary hand stayed on the counter and the character looked up during the middle pass. The approximate rightmost towel positions give a quick timing check.

| Wipe | Browser guide | Generated take | Timing difference |
| --- | ---: | ---: | ---: |
| First | 1.42 s | 1.54 s | +0.12 s |
| Second | 4.71 s | 4.92 s | +0.21 s |
| Third | 8.04 s | 8.00 s | −0.04 s |

The video model redraws the scene. It can change timing, anatomy, material response and contact. Use the [simulation data](../docs/clothing.md) to assess deformation. Use the video to assess the shot.

## Model files

Put these files under `ComfyUI/models/`. The links point to the revisions used in the run. Full SHA-256 digests are in each loader’s `properties.models` in the [editor graph](counter-h3.json). Review the [Character Swap](https://huggingface.co/akatz-ai/MiniMax-H3-Character-Swap-LoRA) and [Motion Repair](https://huggingface.co/JOKER141/MiniMax-H3-General-Motion-Continuity-Repair) cards before use.

| Directory | Model | SHA-256 prefix |
| --- | --- | --- |
| `text_encoders/` | [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) | `35a88d510442` |
| `vae/` | [minimax_h3_video_vae_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/vae/minimax_h3_video_vae_int8_convrot.safetensors) | `52a2c8c73583` |
| `vae/` | [minimax_h3_audio_vae_fp32.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/vae/minimax_h3_audio_vae_fp32.safetensors) | `8e505d95dd15` |
| `diffusion_models/` | [minimax_h3_ref2va_pruned_w6a8.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/diffusion_models/minimax_h3_ref2va_pruned_w6a8.safetensors) | `ece96bbbce76` |
| `loras/` | [h3_character_swap_v1.5.safetensors](https://huggingface.co/akatz-ai/MiniMax-H3-Character-Swap-LoRA/resolve/2bc2ba34ec8b9f5bee7bddf33aa1522b8534a60f/h3_character_swap_v1.5.safetensors) | `8f2c3c3eba16` |
| `loras/` | [Motion_Repair_V2.safetensors](https://huggingface.co/JOKER141/MiniMax-H3-General-Motion-Continuity-Repair/resolve/1676b352bb9f62407f76aee2ad55db2f36d04471/Motion_Repair_V2.safetensors) | `edfa0e2858ca` |
| `loras/` | [minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/loras/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors) | `5b9ab5ade15d` |

## Source files

A motion reference and a character reference answer different questions. [The guide](../assets/demos/counter-guide.mp4) sets the timing, the hand paths and the framing. [The portrait](../web/media/counter.png) supplies the character, the blue knit and the kitchen. Both inputs are original. There is no footage of a real person in either file.

| Input | Details | SHA-256 |
| --- | --- | --- |
| `counter-guide.mp4` | Motion Lab · H.264 · 608 × 896 · 226 frames at 24 fps | `c6377a9716b083c34bea3095cecf12d154f65dc13d7e22629e785307a95266c5` |
| `counter.png` | OpenAI ImageGen · 1024 × 1536 | `e9a9639261505dc6709b447f0eea3174f5b1f0d048e83b0e5683daae672417e2` |

The guide contains one 9.4167 s performance. Its first sample is at 0 and its last is at 9.375 s. Keep all 226 images. The 5 s Wipe workflow repeats its last image four times. That padding would give the wrong timing here.

## Prompt for the video model

Use `<Video 1>` for the movement and timing. Replace the animated figure and setting with the fictional adult woman and sunlit kitchen from `<Picture 1>`. In a single uninterrupted shot the adult woman leans over the counter, slowly wipes the surface three times with her right hand on the folded striped cloth on the left of the image and braces her left palm on the stone at the right. Follow the exact side-to-side reversals, weight shifts and elbow bends in the guide. She watches the cloth, briefly glances up halfway through, then continues wiping. Keep her face, dark bun, pearl earrings, opaque powder-blue rib-knit cardigan over a matching camisole and navy skirt consistent. Her clothing stays fully fastened. Fine vertical ribs stretch, wrinkle and relax naturally with her breathing and inertia. Soft matte skin, natural daylight from the left, realistic contact shadows. Fixed camera, real time, both hands visible. No cuts, titles or graphics.

## How the portrait was made

I used frame zero of the rendered guide as a pose reference for OpenAI ImageGen. The original prompt follows. Use the included PNG to keep the same identity across runs.

<details>
<summary>Portrait prompt</summary>

Create one photoreal editorial photograph, a vertical 2:3 movie still, using the uploaded fully clothed CG pose guide for the CAMERA composition and body pose only. Replace the CG figure with a new, original, fictional 30-year-old adult East Asian woman in a bright modern apartment kitchen. She is leaning forward to wipe the light stone kitchen island. Match the guide's angles, framing and relative sizes exactly. The whole head including bun is in frame with a little breathing room. Her own right hand, on image LEFT, rests naturally palm down on a small neatly folded ivory dishcloth with two slim duck-egg blue stripes, ready to wipe. Her other hand is planted flat for balance on the bare countertop at image RIGHT. Both hands fully in view, anatomically accurate, five relaxed fingers each. Table starts at 80 percent image height. Her face is turned slightly to image left and her brown eyes look down at the cloth with a calm, absorbed, natural expression and a hint of warmth. Mature adult features, real skin pores and fine baby hairs, natural eyebrows, subtly rosy lip, soft matte complexion, dark hair swept into a neat bun with some wisps, small white pearl drop earrings. Replace the costume with a flattering soft light powder-blue rib-knit cardigan with long fitted sleeves pushed up to her elbows, a modest V-neck with small mother-of-pearl buttons all fastened over a matching opaque camisole and a dark navy high-waisted skirt. Respect the guide's naturally full-busted adult silhouette. The knit is entirely opaque and covers the entire bust, shoulders, upper arms and midriff. Realistic fine vertical ribbing, lightly stretched over her figure and organic folds where her waist bends. No lettering or graphics. Soft daylight enters from a large window on the left. Warm white oak cabinetry, off-white backsplash and one small green herb pot softly out of focus behind her. Real domestic detail, soft realistic shadows under her hands, white balanced, sharp tactile fabrics and face, clean cinematic lens with natural perspective. Keep scene uncluttered. Only this one adult in the shot. No illustration or CGI surface. No watermark or text.

</details>

## Before sharing a result

The [MiniMax H3 Community License, section V.4](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) restricts use and display of outputs by territory. Check your rights before running the model or sharing its output. The two inputs in this directory are independent of MiniMax H3. Label generated footage as such.
