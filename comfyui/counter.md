# Counter · three passes in 226 frames

A motion reference and a character reference answer different questions. [The guide](../assets/demos/counter-guide.mp4) sets the timing, the hand paths and the framing. [The portrait](../web/media/counter.png) supplies the character, the blue knit and the kitchen. Both inputs are original. There is no footage of a real person in either file.

| Input | Details | SHA-256 |
| --- | --- | --- |
| `counter-guide.mp4` | Motion Lab · H.264 · 608 × 896 · 226 frames at 24 fps | `c6377a9716b083c34bea3095cecf12d154f65dc13d7e22629e785307a95266c5` |
| `counter.png` | OpenAI ImageGen · 1024 × 1536 | `e9a9639261505dc6709b447f0eea3174f5b1f0d048e83b0e5683daae672417e2` |

The guide contains one 9.4167 s performance. Its first sample is at 0 and its last is at 9.375 s. Keep all 226 images. The 5 s Wipe workflow repeats its last image four times. That padding would give the wrong timing here.

## Prompt for the video model

Use <Video 1> for the movement and timing. Replace the animated figure and setting with the fictional adult woman and sunlit kitchen from <Picture 1>. In a single uninterrupted shot the adult woman leans over the counter, slowly wipes the surface three times with her right hand on the folded striped cloth on the left of the image and braces her left palm on the stone at the right. Follow the exact side-to-side reversals, weight shifts and elbow bends in the guide. She watches the cloth, briefly glances up halfway through, then continues wiping. Keep her face, dark bun, pearl earrings, opaque powder-blue rib-knit cardigan over a matching camisole and navy skirt consistent. Her clothing stays fully fastened. Fine vertical ribs stretch, wrinkle and relax naturally with her breathing and inertia. Soft matte skin, natural daylight from the left, realistic contact shadows. Fixed camera, real time, both hands visible. No cuts, titles or graphics.

## How the portrait was made

I used frame zero of the rendered guide as a pose reference for OpenAI ImageGen. The original prompt follows. Use the included PNG to keep the same identity across runs.

<details>
<summary>Portrait prompt</summary>

Create one photoreal editorial photograph, a vertical 2:3 movie still, using the uploaded fully clothed CG pose guide for the CAMERA composition and body pose only. Replace the CG figure with a new, original, fictional 30-year-old adult East Asian woman in a bright modern apartment kitchen. She is leaning forward to wipe the light stone kitchen island. Match the guide's angles, framing and relative sizes exactly. The whole head including bun is in frame with a little breathing room. Her own right hand, on image LEFT, rests naturally palm down on a small neatly folded ivory dishcloth with two slim duck-egg blue stripes, ready to wipe. Her other hand is planted flat for balance on the bare countertop at image RIGHT. Both hands fully in view, anatomically accurate, five relaxed fingers each. Table starts at 80 percent image height. Her face is turned slightly to image left and her brown eyes look down at the cloth with a calm, absorbed, natural expression and a hint of warmth. Mature adult features, real skin pores and fine baby hairs, natural eyebrows, subtly rosy lip, soft matte complexion, dark hair swept into a neat bun with some wisps, small white pearl drop earrings. Replace the costume with a flattering soft light powder-blue rib-knit cardigan with long fitted sleeves pushed up to her elbows, a modest V-neck with small mother-of-pearl buttons all fastened over a matching opaque camisole and a dark navy high-waisted skirt. Respect the guide's naturally full-busted adult silhouette. The knit is entirely opaque and covers the entire bust, shoulders, upper arms and midriff. Realistic fine vertical ribbing, lightly stretched over her figure and organic folds where her waist bends. No lettering or graphics. Soft daylight enters from a large window on the left. Warm white oak cabinetry, off-white backsplash and one small green herb pot softly out of focus behind her. Real domestic detail, soft realistic shadows under her hands, white balanced, sharp tactile fabrics and face, clean cinematic lens with natural perspective. Keep scene uncluttered. Only this one adult in the shot. No illustration or CGI surface. No watermark or text.

</details>

## Before sharing a result

The [MiniMax H3 Community License, section V.4](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) restricts use and display of outputs by territory. Check your rights before running the model or sharing its output. The two inputs in this directory are independent of MiniMax H3. Label generated footage as such.
