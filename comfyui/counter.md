# Counter · satin in 226 frames

[**Export a full cycle**](https://nasdin.github.io/NatuRust-Nedo/?motion=counter&outfit=dress&view=solid&light=window#lab) · [**Get the complete ZIP**](https://nasdin.github.io/NatuRust-Nedo/counter-example.zip) · [Editor graph](counter-h3.json) · [API graph](counter-h3.api.json)

## Make a local MiniMax H3 video

1. Check the [H3 Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) before downloading or running weights. Sections I.5 and V.4 restrict use and display of generated output in the EU, UK, Republic of Korea and US. The example ZIP contains inputs and workflow instructions only.
2. For the exact test inputs, unzip the [starter](https://nasdin.github.io/NatuRust-Nedo/counter-example.zip). For a new take, open [Counter](https://nasdin.github.io/NatuRust-Nedo/?motion=counter&outfit=dress&view=solid&light=window#lab), keep whole-body motion on and Glass off, and select **Full cycle · 9.4 s → Export avatar · 9.4 s → ComfyUI ZIP**. Use **Mesh** for a grid or **Solid** to keep lines out of the guide. Choose **Live · 9.4 s** for a camera move or touch.
3. Copy the two files inside `input/` into `ComfyUI/input/`. Use the [model installer](README.md#install-the-models) or put the seven models below in their respective folders. Restart [ComfyUI with native MiniMax H3 support](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native). We used 0.50.0. No external API, paid credits or custom nodes are required.
4. Drop the top-level **motion-h3.json** from the ZIP on the canvas. Check **01** for the portrait and **02** for the motion. For a new character, choose a single image of a fictional adult in opaque clothing at the same camera angle. Describe that image and the recorded action in **03**. Preserve the two references `<Video 1>` and `<Picture 1>`.
5. Select **Run**. Look for the silent MP4 in `ComfyUI/output/NatuRust/` and the video latent under `latents/`. The graph separates the video before decoding. H3’s joint representation still needs the audio VAE. Compare the hand, towel and gaze with the guide before choosing another seed.

The API equivalent is in `api/motion-h3.api.json` inside the ZIP. In the repository the two graphs are named `counter-h3.json` and `counter-h3.api.json`. To use the repository graphs directly, rename the two source files to `naturust-counter-satin.mp4` and `naturust-counter-satin.png`. The ZIP already has the right names.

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
- **Review the result** with `python run.py --run --review take-01` in place of the usual run command. Add `--hd` to review the second pass. The [local MP4 and comparison](README.md#save-a-video-and-a-comparison-together) both contain H3 output.

The script never installs weights or calls a cloud service. Check the H3 license above before running. For **5 s** takes use the [editor workflow](README.md).

### Refine a take

The [two-pass test](#local-test) produced a 992 × 1472 video from the saved first-pass latent. You can decide whether to refine after watching the smaller clip.

The first pass already produces a playable MP4. Check the three wipes, the planted hand and the neckline before spending more GPU time. If you like the take, install the [3D latent upscaler](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/latent_upscale_models/minimax_h3_latent_upscaler_3d_v1_bf16.safetensors) in `ComfyUI/models/latent_upscale_models/` and refresh the model list. The extra file is 690,592,992 bytes. Its SHA-256 starts with `4f57821f5837`.

| Starting point | Command from the extracted ZIP |
| --- | --- |
| Check both passes without starting a job | `python run.py --hd` |
| Run both passes in order | `python run.py --hd --run` |
| Use an existing first pass | `python run.py --refine JOB_ID --run` |
| Reconnect to one job after closing the terminal | `python run.py --resume JOB_ID` |

Replace `JOB_ID` with the ID printed when that job was queued. Keep the same ComfyUI server, input files and job history. The second job reads the saved video latent in place. Reconnecting watches one job. If the terminal closed during the first pass, use its ID with `--refine` once it succeeds. The two passes save separate files.

**In the editor**, copy the first pass’s `.latent` from `ComfyUI/output/NatuRust/latents/` to `ComfyUI/input/naturust-satin-226.latent`. Refresh ComfyUI and open `refine/motion-h3-refine.json` from the ZIP. Select the matching latent, portrait and original video. Keep the prompt identical to the first pass, including any edits you made. If you lost the server history, this route still works with the saved files.

The [editor graph](counter-h3-refine.json) and [API graph](counter-h3-refine.api.json) reuse the 608 × 896 reference conditioning. The native 3D upscaler works on the intermediate video latent. The second sampler runs three Euler steps at 0.22 denoise with the simple schedule and the original seed. Overlapping 124-frame windows share 22 frames. The graph retains all 226 frames and saves silent video.

## Local test

We used the [reference post](https://x.com/onanidevil/status/2139151487062429992) and [original write-up](https://x.com/fanju_ai/status/2137035747269988580) as a shot and workflow reference. The [Rust performance](../film/src/counter.rs), portrait and set were created for Motion Lab. The native ComfyUI graph uses Ref2VA W6A8, Character Swap v1.5 at 0.80, Motion Repair V2 at 0.45 and Ref2V Turbo at 1.0, in that order. It uses `res_multistep`, the simple schedule, four steps, full denoise and seed `27182818`. We used native nodes in place of Mie-Tela. We left out the unspecified oil-removal adapter.

We ran the [satin inputs](#source-files) on a 12 GB RTX 4070 Ti with 32 GB of RAM, Windows 11, [ComfyUI 0.50.0](https://github.com/Comfy-Org/ComfyUI/tree/908b255d84823bcd8449ce149bdd1ef3706a6490), Python 3.12.6 and PyTorch 2.14.1+cu130. Both outputs decoded to **226 distinct frames at 24 fps**. The 27-node refinement graph used the first pass’s saved latent with the same portrait, guide, prompt and seed.

| Measurement | Motion Lab | H3 first pass | H3 refinement |
| --- | ---: | ---: | ---: |
| Frame size | 608 × 896 | 608 × 896 | 992 × 1472 |
| Time on this GPU, including cooling pauses | — | 1 h 13 min 7 s | 1 h 49 min 19 s |
| Moving palm turns right to left, by frame | 34, 111, 192 | 36, 114, 192 | 37, 115, 192 |
| Moving palm travel, % of image width | 44.2 | 45.8 | 46.1 |
| Planted palm travel, % of image width | 0.3 | 0.2 | 0.0 |
| Bottom of the visible neckline, % from the top | 68.0–76.6 | 62.8–69.9 | 62.8–69.9 |
| Correlation with guide, horizontal palm position | — | 0.965 | 0.965 |
| Correlation with guide, visible neckline height | — | 0.907 | 0.909 |

The HD take preserved the three wipes and brief glance up. The first two turns arrived **3 and 4 frames late** (125 and 167 ms). The last turn matched. The towel grazed the left edge, the bracing hand looked unusually still and the neckline sat higher than in the guide. A value of 0.0 means the tracker resolved no travel at this precision. The [image measurements](#check-the-timing-of-a-new-take) compare matching frame numbers without shifting the video.

**Allow memory headroom.** The two passes took 3 h 2 min 26 s in total. This run split long attention into blocks of 1,024 queries with full keys and values, and paused between GPU bursts for cooling. During refinement, desktop-wide VRAM use peaked at 11,608 MiB and available physical RAM briefly fell to 155 MiB. The standard workflow does not configure these machine-specific optimizations. Start with the first pass and close other memory-intensive applications before refining.

The video model redraws the scene. It can change timing, anatomy, material response and contact. Use the [frame data](../assets/demos/counter.csv) and [measurement notes](../docs/clothing.md#follow-the-satin-cowl-through-three-wipes) to assess the simulated motion. Use the video to assess the shot.

## Check the timing of a new take

If you downloaded a 9.4 s ZIP, use the [included comparison tool](README.md#compare-the-result-offline). The commands below use the same tool from the source repository.

From the repository root, use Python 3.10 or newer with FFmpeg and FFprobe. Give the script the original, silent, 226-frame output before editing it into a reel.

```sh
python3 tools/compare_counter.py result.mp4
python3 tools/compare_counter.py result.mp4 --satin
python3 tools/compare_counter.py result.mp4 --satin --csv > tracks.csv
python3 tools/compare_counter.py result.mp4 --satin --report review.html
```

**Inspect the two clips together.** Open `review.html` in a browser. Drag across the graph, step one frame at a time or choose a reach. Switch between the moving hand, planted hand and neckline. The report checks all 226 timestamps, then puts the two views on the same video clock. Playback speed changes both panels together. The chart uses the original clips before scaling. The report needs FFmpeg with `libx264` and a new output filename.

If the tracker finds three turns in each clip, each **Reach** button shows the timing difference for that turn. **+4 frames** means the AI hand turned about 167 ms later. Choose that reach to pause at the guide’s turn, then advance four frames to check the generated turn. The markers on the graph show the two positions at the selected time.

The HTML file works offline and **contains both videos**. Keep reports made with MiniMax outputs subject to the [same sharing restrictions](#before-sharing-a-result). To compare your own Counter recording, pass `--guide my-guide.mp4` as well. Omit `--satin` for the earlier knit top. Other camera angles and colours may make these measurements unreliable.

The [comparison script](../tools/compare_counter.py) estimates both palms from their colour in a narrow band across the worktop. It measures horizontal position as a fraction of the frame width and smooths it over five frames. On the original guide the moving palm turns at frames 34, 111 and 192. The [3D towel point](../assets/demos/counter.csv) turns at 35, 112 and 192. A positive frame difference means the generated palm arrives later. Each frame is about 42 ms.

**For this blue dress**, `--satin` adds the vertical position of the [visible opening](../docs/clothing.md#what-the-camera-sees). It samples an 80 × 144 region in the middle quarter of a 320 × 480 frame, from 50% to 80% of the image height. In each column it finds five consecutive pixels where red exceeds blue by less than 10 levels, after at least 15 warmer pixels. It takes the fifth-lowest boundary across at least 20 usable columns to reduce the effects of small glints. The estimate includes the lean and camera angle.

These checks depend on the camera, light and colours. They can follow shadows or a similarly coloured object. Inspect the hands, fabric and face throughout the clip. A high correlation can coexist with the wrong amount of travel, and a timing match alone tells you nothing about the forces in a generated image.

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

A motion reference and a character reference answer different questions. [The guide](../assets/demos/counter-guide.mp4) sets the timing, the hand paths and the framing. [The portrait](../web/media/counter.png) supplies the character, the ice-blue satin dress and the kitchen. Both inputs are original. There is no footage of a real person in either file.

| Input | Details | SHA-256 |
| --- | --- | --- |
| `counter-guide.mp4` | Motion Lab · H.264 · 608 × 896 · 226 frames at 24 fps | `dd14fd53672317d3e67328923bc3f807a102c46279c16de3c1b5847eeae74621` |
| `counter.png` | OpenAI ImageGen · 1024 × 1536 | `a2e2badbfcd096be703e67e5d5a136dcea1c97d63b8377044b8a21302e929b64` |

The guide contains one 9.4167 s performance. Its first sample is at 0 and its last is at 9.375 s. Keep all 226 images. The 5 s Wipe workflow repeats its last image four times. That padding would give the wrong timing here.

## Prompt for the video model

Use `<Video 1>` for the movement, framing and timing. Replace the animated figure and setting with the fictional 30-year-old adult woman and sunlit kitchen from `<Picture 1>`. In a single uninterrupted shot she leans over the counter and wipes the surface three times with her right hand on the folded striped cloth at image left. Her left palm stays planted on the stone at image right. Match the exact reversals, weight shifts, forward bends and elbow paths. She watches the cloth, glances up briefly halfway through, then looks down. Keep her face, dark bun, pearl earrings and opaque ice-blue satin slip dress consistent. The two thin straps stay on her bare shoulders. The low cowl hangs freely in soft folds, moving with a slight delay as her weight shifts. Natural cleavage above the draped neckline. The dress remains securely in place, fully covering the bust in every frame. Light rolls across the satin as it settles. Natural skin texture, soft window light from the left, contact shadows. Fixed camera, real time, both hands visible. No cuts, titles or graphics.

## How the portrait was made

OpenAI ImageGen used our [previous fictional character](https://github.com/Nasdin/NatuRust-Nedo/blob/10815667b29ea668379789e9dce61340d11f932b/web/media/counter.png) and the first frame of the satin guide. The counter, hands and camera stay in the same place. The new dress has thin straps and a low, loose cowl. Use the bundled PNG for a repeatable input.

<details>
<summary>Portrait prompt</summary>

Edit the first supplied image, a generated editorial portrait of a fictional 30-year-old adult East Asian woman. Keep this same adult character, her face and expression, hair in a high bun, pearl drop earrings, arms, and the exact kitchen, light, camera, towel and hand placement. The second image is a 3D pose and wardrobe reference from Motion Lab. Use it only for the outline, fabric and cut of the new dress. The result should look like a candid, high-end, photoreal fashion film still, in the photographic style of the first image.

Replace the cardigan, camisole and skirt with one luxurious, opaque ice-blue satin evening dress. A single very fine spaghetti strap crosses each bare shoulder. Both arms are bare from shoulder to wrist. A low, loose, deeply scooped cowl neckline drapes from the two sides and falls forward under gravity, with the natural cleavage of the adult woman visible above the fold as she leans forward. Match the full-busted hourglass silhouette of the clothed 3D guide. The dress is opaque and secure. Keep breasts fully covered by fabric except for ordinary neckline cleavage. No nudity, no visible nipples, no transparency. Show the weight and character of satin, pearlescent silvery blue highlights on layered diagonal folds, narrow turned hem and soft shadow inside the falling cowl. The fabric hangs freely below the bust to the countertop and over her hips. No sleeves, buttons, knit texture, jacket, exposed underwear, extra straps or trim. A natural, elegant and confident adult woman.

Vertical 2:3 composition. Keep her entire bun in frame and both hands on the island. Maintain the left hand on the bare countertop at image right, right hand palm down on the folded ivory towel with two blue stripes at image left, ten natural fingers in view, one towel only. She is focused on wiping. Preserve lifelike pores, faint veins, soft window light from the left, background out of focus. Leave all the other details of the original photograph unchanged. No titles, label, watermark, screen, collage, before and after or mannequin.

</details>

## Before sharing a result

The [MiniMax H3 Community License, section V.4](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) restricts use and display of outputs by territory. Check your rights before running the model or sharing its output. The two inputs in this directory are independent of MiniMax H3. Label generated footage as such.
