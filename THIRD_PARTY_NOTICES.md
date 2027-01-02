# Third-party notices

## Neural Deformable Optimizer (NeDO)

[NeDO](https://github.com/zhojyu/nedo/tree/b857e4536ba1306a8d610349a8e7eb1da46634e9)
© 2026 Jingyu Zhou, Chenyang Zhou, Anka He Chen. Distributed under the
[Apache License 2.0](film/data/NeDO-LICENSE.txt), included as `NeDO-LICENSE.txt`
in the web distribution.

NatuRust adapts the energy terms and graph optimizer to Rust and repacks
the [December 28 checkpoint](https://github.com/zhojyu/nedo/blob/b857e4536ba1306a8d610349a8e7eb1da46634e9/checkpoints/2026-12-28.pt)
as little-endian float32 matrices. The rig, reduced graphs, constraint
handling and browser integration are specific to NatuRust. No SMPL mesh
or upstream example data is distributed here.

## Motion data

`validation/run_unseen.csv` is the thorax input of a running motion based on
[gait-motion-lab](https://github.com/na-bey/gait-motion-lab). The FEM displacements in `validation/fem/*_run_unseen.csv`
were computed from it. No code from that project is included. Its license:

```
MIT License

Copyright (c) 2026 Gait Motion contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Rust model and fixtures

The original model, data, motion examples, validation tables and point map are adapted from [NatuPy 0.1.0](https://github.com/mino-minomushi/NatuPy/tree/1a670c3200bfa291daf37f8d082a164c81fd90ea), copyright 2026 るー (@ru__ru__ru__ru), under the [MIT license](LICENSE). NatuRust is an independent port.

## Browser distribution

The site serves its own copy of [Three.js](https://github.com/mrdoob/three.js) and [fflate](https://github.com/101arrowz/fflate) under MIT, plus Manrope and IBM Plex Mono from [Fontsource](https://fontsource.org/) under the SIL Open Font License. [Mediabunny 1.66.8](https://www.npmjs.com/package/mediabunny/v/1.66.8) is bundled from the unmodified [MPL 2.0 source package](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz). Exact versions and integrity values are in the web package lockfile. The [complete web dependency license texts](https://nasdin.github.io/NatuRust-Nedo/WEB-LICENSES.txt) accompany the site.

## Local photo fitting

Photo mode serves [MediaPipe Tasks Vision 0.10.35](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.35) and Google's unmodified [Pose Landmarker Lite](https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Lite) under the [Apache License 2.0](film/data/NeDO-LICENSE.txt). The [original float16 v1 model bundle](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) is stored in `web/media/pose-lite.task`. Its SHA-256 is `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`. The photo fitter and visibility rules are part of NatuRust. Google does not supply a measurement of the subject's body size or material properties.

Browsers that cannot decode HEIC natively can load [libheif-js 1.23.7](https://github.com/catdad-experiments/libheif-js/tree/58e826020e6d52021d9351427a4c037cbc554212) by Kiril Vatev and [libheif 1.23.7](https://github.com/strukturag/libheif/tree/v1.23.7) under the GNU Lesser General Public License. The site serves the unmodified `libheif-wasm/libheif-bundle.js` from the [npm archive](https://registry.npmjs.org/libheif-js/-/libheif-js-1.23.7.tgz) as a separate, replaceable `libheif.js` file. Both license texts are included in [WEB-LICENSES.txt](https://nasdin.github.io/NatuRust-Nedo/WEB-LICENSES.txt).

## Motion Lab figure

The head, limbs, skeleton, walk and run cycles derive from [Woman Base Mesh by Grab3D](https://grab3d.com/models/characters/woman-base-character/), dedicated to the public domain under [CC0 1.0](https://grab3d.com/license/). NatuRust replaces the central torso with a 65-ring surface, fits it to the NatuPy landmarks, and adds garment meshes, materials, motion bindings and pose controls. The three compact [arm tracks](film/data/arms/) are derived from this CC0 rig and its animations with [the track packer](tools/pack_arms.mjs). The procedural hair and skin details are generated at runtime.

## Photo examples

The Jersey, Forward lean, Counter and Close-up samples are original still images of fictional adults created with OpenAI ImageGen. The Jersey GIF and MP4 show the browser simulation applied to a single portrait. The Counter guide is a recording of our 3D rig. The satin portrait combines frame zero as a pose reference with the earlier generated Counter portrait.

## Layered clothing and motion transfer

The [symplect3d dressed soft-body notes](https://github.com/tuzuminami/symplect3d/blob/965b58fdc5f9a11b504c71fb19c48c7b47b3b346/prompts/dressed-softbody-tips.ja.md) informed the garment study, sinusoidal input, camera treatment and checks. NatuRust implements the outfit and all garment motion locally. No symplect3d scene or model is bundled.

The optional [MiniMax H3 workflows](comfyui/README.md) contain graph definitions, original inputs and model references. Users obtain the weights separately under the [MiniMax H3 license](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) and the terms of the linked adapters. No H3-generated video is distributed here.

The [Wan 2.1 VACE workflow](comfyui/wan.md) uses moving outlines traced in WebAssembly from the original Motion Lab recording. The [Wan model authors](https://github.com/Wan-Video/Wan2.1#license-agreement) release the model under the Apache License 2.0. Model weights are separate downloads. Both workflows start independently from the browser recording and portrait.
