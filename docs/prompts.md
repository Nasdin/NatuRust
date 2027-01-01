# Directing the three shots

All three portraits are AI-generated photographs of an original, fictional 35-year-old woman. The blue portrait was the appearance reference for the two additional looks. They were created with OpenAI ImageGen. Each portrait is included in the [ComfyUI kit](https://nasdin.github.io/NatuRust/naturust-comfyui.zip). A different model will interpret the prompts differently.

[Choose a shot in Video Studio](https://nasdin.github.io/NatuRust/#studio) · [Run ComfyUI locally](../comfyui/README.md)

| Dinner | Forward lean | Terrace turn |
| --- | --- | --- |
| ![AI-generated dinner look](../web/media/aria.png) | ![AI-generated forward lean in ruby satin](../web/media/ruby.png) | ![AI-generated evening pose in emerald satin](../web/media/terrace.png) |
| Try Dance | Try Lean | Try Turn |

## Portrait prompts

### Dinner

Create a single original fictional adult woman, clearly about 35 years old, for the first frame of a fully clothed cinematic motion study. Portrait orientation 2:3, waist-up medium shot at eye level. She stands centered at a contemporary dinner reception in an elegant softly lit restaurant. Her body faces squarely toward the camera, both shoulders level, her arms loose at her sides, a little space around each arm. Frame from a small margin above her head through her waist and top of her hips. No foreground objects crossing her body. She has warm medium olive skin with real skin texture, expressive brown eyes, center-parted dark brown hair in a low bun with a few soft flyaways and sculptural white wavy drop earrings. She is looking just past the camera with a subtle, unposed, quietly pleased smile. She wears a beautiful opaque ice-blue satin tailored short-sleeved dress with a high round neckline completely covering the chest, natural folds and stitched seams, a defined waist and soft satin reflections. Gentle overhead practical lighting, some warm amber lamps and very soft bokeh behind her, deep greenish-black out-of-focus walls, natural editorial photography, premium cinema still, believable and candid. The dress is completely opaque, modest and elegant. Balanced, normal adult proportions. No other visible people, no logos, no lettering, no collage, no props, no watermark. Original character with no resemblance to any public figure.

### Forward lean

This is the original fictional 35-year-old adult character Aria. Make a new fashion editorial photograph of the same fictional adult woman at this dinner reception, retaining her mature face, brown eyes, center-parted low bun, sculptural white earrings and soft warm restaurant lighting. Her new dress is a glamorous deep ruby-red opaque silk evening gown with broad shoulder straps, a low-cut, beautifully tailored sweetheart neckline and gathered folds over a securely fitted bodice. She leans forward slightly from the waist toward her companion just beyond camera as if sharing an amusing secret over a table, chin tipped down, looking up with a knowing, flirtatious smile and direct eye contact. Her relaxed arms extend down on each side. The pose is confident and subtly seductive, like a luxury eveningwear campaign. Elegant, fully dressed and covered, realistic natural proportions and skin texture. Keep the complete top of her head, both shoulders and waist within frame. Eye-level portrait 2:3 from head to hips, slight off-centre composition, warm golden bokeh and a hint of the dinner table at the very bottom edge only. One woman, no text, no watermarks, no collage.

### Terrace turn

Make a second original high-fashion eveningwear campaign photo in the story of this same fictional 35-year-old adult woman. Match her mature face, dark brown eyes, hair parted in the middle and gathered in a low bun, sculptural white earrings, warm olive skin. She is on a hotel terrace at blue hour with a softly out-of-focus city and elegant warm bistro lighting behind her. Frame in 2:3 portrait orientation at eye level from above her head to mid-thigh. She has just turned gracefully from three-quarter profile as if someone has called her name, one shoulder closer, torso still nearly facing us, her weight settled on one hip. She tilts her head very slightly back and looks at the viewer with a playful, confident smile. Arms relaxed at her sides. She wears a midnight emerald satin evening dress with a low draped cowl neckline, elegant narrow straps and a cinched waist. It is opaque and stays securely fitted. Polished and flirtatious yet effortless, a little wind in a few strands of hair, real skin texture and natural proportions, beautiful folds of satin rim lit by the evening light, editorial film color. One fully dressed adult, no objects obscuring the outfit, no text or logos, a single original photograph.

## Motion prompts for image-to-video

These are the LTX-Video directions. A video model can introduce camera motion or change the timing. A short, continuous shot with the torso near the centre is easier to track. Inspect the first and last frames before applying the garment mesh.

### Dinner

A woman in her mid thirties at an evening dinner reception, a close waist-up portrait. She wears an opaque pale ice-blue satin short sleeved dress with a high round collar, and long white earrings. She gently rocks from one foot to the other to the beat of the music, turns her head very slightly, blinks once, looks down for a moment then smiles politely. Realistic fabric motion and earrings swaying gently. Warm overhead lighting, dark soft focus restaurant with lamps. The camera remains stationary, steady shot, natural movement.

### Forward lean

A fixed-camera continuous medium shot of a 35-year-old woman in an opaque ruby-red satin evening dress at a dinner reception. She leans forward playfully over the table and then eases upright, laughing softly as she looks up and smiles into the camera. Her shoulders rise and settle naturally, her earrings sway gently. Warm out-of-focus lights, natural skin and fabric. The camera and background stay completely still.

### Terrace turn

A medium shot of a smiling woman in her mid-thirties wearing an emerald green satin gown on a rooftop terrace at dusk. She shifts her weight smoothly onto one hip and turns her upper body toward the camera, with a soft smile. Subtle breeze and movement of the silk. The warm city lights in the background remain still. Locked camera, one continuous shot.

## Motion references in H3

In a kit built from Video Studio, open workflow 03. Its positive prompt refers to the portrait as `<Picture 1>` and the 24 fps Rust motion guide as `<Video 1>`. Keep those labels when editing the prompt. The video reference specifies movement. The picture specifies the character, clothing, lighting and location.

The result depends on the checkpoint, seed, VAE, reference files and sampling schedule. This example starts with an original character and uses a single generation pass. It does not require a face swap, identity LoRA or second latent upscaling pass.
