# NatuRust · LTX-Video samples

**These silent AI-generated clips depict fictional 35-year-old women.** Each video uses one original AI-generated portrait and shows the footage before garment simulation. The original Ruby, Terrace and Aria takes exhibit some camera movement. The alternate takes use steadier framing.

| Clip | Input portrait | Pixels | Seed | Final image guide |
| --- | --- | --- | ---: | --- |
| [Ruby](AI-generated-ruby.mp4) | [ruby.png](../web/media/ruby.png) | 320 × 480 | 31415926 | Portrait only |
| [Terrace](AI-generated-terrace.mp4) | [terrace.png](../web/media/terrace.png) | 320 × 480 | 27182818 | Portrait only |
| [Aria](AI-generated-aria.mp4) | [aria.png](../web/media/aria.png) | 320 × 480 | 27182818 | Portrait only |
| [Table](AI-generated-table.mp4) | [table.png](https://github.com/Nasdin/NatuRust/blob/4fa9a0074c511ce2da56240b02162a5017b48f8d/web/media/table.png) | 512 × 768 | 42 | Frame 120, strength 1. Subtract 420 × 512 at (0, 256) |
| [Terrace alternate](AI-generated-terrace-alternate.mp4) | [terrace.png](../web/media/terrace.png) | 512 × 768 | 37149 | Frame 120, strength 1. Subtract 420 × 672 at (0, 96) |
| [Aria alternate](AI-generated-aria-alternate.mp4) | [aria.png](../web/media/aria.png) | 512 × 768 | 42 | Frame 120, strength 1. Subtract 420 × 672 at (0, 96) |
| [Ruby alternate](AI-generated-ruby-alternate.mp4) | [ruby.png](../web/media/ruby.png) | 512 × 768 | 37149 | Frame 120, strength 1. Subtract 353 × 614 at (77, 0) |
| [Silk](AI-generated-silk.mp4) | [silk.png](https://github.com/Nasdin/NatuRust/blob/11dc0a24965839bb11112b32d13910257a87d032/web/media/silk.png) | 512 × 768 | 873 | Frame 120, strength 1. Subtract 420 × 672 at (0, 96) |

## How the clips were made

We ran [workflow 02](../comfyui/workflows/02-portrait-to-video.json) with [ComfyUI 0.50.0](https://github.com/Comfy-Org/ComfyUI/tree/908b255d84823bcd8449ce149bdd1ef3706a6490) on a GeForce RTX 4070 Ti. The graph used [LTX-Video 2B 0.9.8 distilled](https://huggingface.co/Lightricks/LTX-Video/blob/8984fa25007f376c1a299016d0957a37a2f797bb/ltxv-2b-0.9.8-distilled.safetensors) with [T5-XXL FP16](https://huggingface.co/comfyanonymous/flux_text_encoders/blob/6af2a98e3f615bdfa612fbd85da93d1ed5f69ef5/t5xxl_fp16.safetensors). The text encoder device was set to `default`. See the [LTX-Video license](https://huggingface.co/Lightricks/LTX-Video/blob/main/LTX-Video-Open-Weights-License-0.X.txt).

The model generated 121 frames with image strength 1, Euler sampling, CFG 1 and eight steps. The sigma schedule was `1.0, 0.9937, 0.9875, 0.9812, 0.975, 0.9094, 0.725, 0.4219, 0`. The graph kept the first 120 frames at 24 fps for a five-second clip. Removing embedded workflow metadata left the decoded pixels unchanged.

For guided takes, add `LTXVAddGuide` after `LTXVConditioning`. Connect the original portrait again, with the listed frame index and strength. For a masked guide, create a white `SolidMask` the size of the video and use `MaskComposite` to subtract the listed white rectangle. Connect the result to `attention_mask`. Pass both conditioning outputs and the latent to the sampler. After sampling, pass the guide’s two conditioning outputs and the sampled latent to `LTXVCropGuides`. Decode its latent output.

## Prompts

### Ruby

A fixed-camera continuous medium shot of a 35-year-old woman in an opaque ruby-red satin evening dress at a dinner reception. She leans forward playfully over the table and then eases upright, laughing softly as she looks up and smiles into the camera. Her shoulders rise and settle naturally, her earrings sway gently. Warm out-of-focus lights, natural skin and fabric. The camera and background stay completely still.

### Terrace

A medium shot of a smiling woman in her mid-thirties wearing an emerald green satin gown on a rooftop terrace at dusk. She shifts her weight smoothly onto one hip and turns her upper body toward the camera, with a soft smile. Subtle breeze and movement of the silk. The warm city lights in the background remain still. Locked camera, one continuous shot.

### Aria

A still tripod camera films a woman in her mid-thirties in a blue satin evening dress, white earrings and a low bun. She sways her shoulders gently to the music and nods with a bright smile. A warm amber restaurant interior remains in the background. She stays centred in frame with both shoulders visible. A single, continuous locked shot.

### Table

A woman slowly cleans a wooden kitchen table with an ivory cloth. The 35-year-old East Asian woman leans forward and looks down at the cloth. Her right palm presses the cloth flat to the wood, and she wipes the tabletop with one long, slow, deliberate sweep from left to centre, then draws the cloth gently back. Her left hand rests at the right edge of the table. She lifts her eyes, straightens slightly and smiles warmly into the camera. Her burgundy satin dress remains opaque and secure. Soft light, natural movement, tripod camera. One continuous take.

### Terrace alternate

She turns her shoulders toward the camera, tilts her head slightly and smiles as she shifts her weight onto her other hip. A 35-year-old woman wearing the same opaque emerald satin gown on a rooftop terrace at dusk. Her arms rest by her sides. A light breeze ruffles a few strands of hair. Warm city lights, fixed camera, one continuous shot.

### Aria alternate

With her arms relaxed by her sides, she sways her shoulders gently to the left and right, tilts her head and smiles warmly. A 35-year-old woman with ivory earrings and dark hair in a bun, in a high-necked blue satin evening dress. Static camera and a soft amber reception background. One continuous shot.

### Ruby alternate

A 35-year-old woman in an opaque ruby-red satin evening dress slowly bows her head and shoulders over the table in a playful laugh. Looking down, she leans in a little farther. Then she looks up with a warm, knowing smile, straightens her back and relaxes, both hands still on the table. Her dark hair is pinned up, her ivory earrings sway gently. The room has warm golden light. The tripod camera stays completely still, showing the top of her head at all times.

### Silk

Her right forearm sweeps across the bottom of the frame from left to right and back again. The 35-year-old woman wipes a table with a cloth just below the frame. She is leaning over the table and looking down as she reaches across it, her right shoulder dipping with the movement. As she draws her arm back she looks up into the camera with a gentle smile. Her opaque silver-blue satin evening dress stays in place. Close overhead shot, steady camera, soft studio light.

In this five-second close-up, the tabletop stays below the frame. The forearm sweeps across the lower edge, where the hand and cloth briefly appear with some motion blur. The original portrait supplied the first frame and the masked guide at frame 120. The source MP4 comes from node 24, before garment simulation. Tiled VAE decoding used 256-pixel tiles with 64 pixels of overlap and a temporal size of 32 with 8 frames of overlap.

| File | SHA-256 |
| --- | --- |
| [silk.png](https://github.com/Nasdin/NatuRust/blob/11dc0a24965839bb11112b32d13910257a87d032/web/media/silk.png) | `aca231b823f9681884b2ecd371e5bacb05a41d8547f9f75172ce82406ba6d86b` |
| [AI-generated-silk.mp4](AI-generated-silk.mp4) | `d799e758a9ccea480712de2470a3d083bd53e7783fc3ce9602d0a1d7dc067963` |

## Separate motion reference

[The 24 fps guide](lean-guide-24.mp4) comes from the [3D animation](../assets/lean-guide.mp4). It uses 192 × 256 pixels and holds the final pose for four extra frames. The LTX-Video runs above used only the listed portraits as visual inputs.

Guide SHA-256 `b3f69c3a8daeec46e79ec44e6f938303797f7dd774597f7174527485148cdc28`
