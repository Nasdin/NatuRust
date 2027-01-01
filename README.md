<img src="assets/icon.svg" width="52" alt="">

# NatuRust

**Real-time breast motion for adult 3D characters, in Rust and WebAssembly.**

NatuRust ports [NatuPy](https://github.com/mino-minomushi/NatuPy) to Rust. Feed it the motion of a character’s chest bone and it returns 19 surface displacement vectors per side. Use them to drive a rig, plot a point, or animate a fitted garment on a generated video.

[**Open the live demo**](https://nasdin.github.io/NatuRust/) · [Live Film](https://nasdin.github.io/NatuRust/#film) · [Video Studio](https://nasdin.github.io/NatuRust/#studio) · [ComfyUI setup](comfyui/README.md)

[![The 3D bounce guide and the tracked garment mesh moving side by side.](assets/bounce.gif)](https://nasdin.github.io/NatuRust/#film)

The left panel shows a recorded motion guide. The right panel tracks the same clip and overlays the simulated garment. Try **Bounce → Rest** in Motion Lab to see the motion settle.

[Five-second motion guide](assets/lean-guide.mp4) · [Character example](examples/character.rs) · [Reference results](validation/results.csv)

## Make a character shot

[**Try the live film**](https://nasdin.github.io/NatuRust/#film) · [Download the ComfyUI ZIP](https://nasdin.github.io/NatuRust/naturust-comfyui.zip) · [Portrait prompts](docs/prompts.md)

1. In **Live Film**, switch between the original AI-generated shot, the simulated garment and the tracking mesh. Choose **Track this film** for motion estimated from the shoulders. Choose **Bounce** to replay the lab motion on the same garment.
2. In **Video Studio**, choose Dinner, Forward lean or Terrace turn. Click **Build kit with this pose** to save the portrait, Rust motion guide, matching graphs and settings. The guide and ZIP are created on your device.
3. In your own ComfyUI, run **01** to try the Rust filter immediately. Use **02** for LTX-Video, **03** for local MiniMax H3 reference-to-video or **04** for a new MiniMax H3 portrait. [Install the node and weights](comfyui/README.md).
4. Bring your result back to **Live Film**. Choose your file, click the centre of the bodice on its first frame and select **Track locally**. Check the mesh before saving the silent MP4 or displacement CSV.

The static site runs the solver, tracker, renderer and guide encoder on the visitor’s device. The AI video model runs in your local ComfyUI installation or, when explicitly selected, on MiniMax Cloud with your own paid key. [How tracking works](docs/film.md).

The included dinner film is AI-generated with LTX-Video. The MiniMax H3 workflow was also tested locally on an RTX 4070 Ti. Its generated media stays local because [the H3 license](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) restricts where outputs may be displayed.

## Try the native port

The workspace selects Rust 1.101.0 through rustup. The 36 fitted coefficient sets compile into the binary. The library runs without Python, a graphics device or a network connection.

```sh
git clone https://github.com/Nasdin/NatuRust.git
cd NatuRust
cargo run --locked --release -- validation/run_unseen.csv --volume 400 --condition bra --adult -o motion.csv
cargo run --locked --example character
```

The CSV command reads thorax motion and writes time plus 57 values in millimetres. Use `--side R` for the mirrored side. For engine integration, depend on `naturust` with `default-features = false`.

```rust
use naturust::{AT_REST, Config, SwayModel};

fn main() -> Result<(), naturust::Error> {
    let mut model = SwayModel::new(400.0, "bra", Config::adult())?;
    model.step(1.0 / 60.0, AT_REST, 0.0)?;
    let mut drive = AT_REST;
    drive[1] = -14.0;
    let moved = model.step(1.0 / 60.0, drive, 0.0)?;
    println!("{:?} mm", moved["N3"].map(|x| x * 1000.0));
    Ok(())
}
```

## Verification

[Full test procedure and reference comparison](docs/validation.md)

The Rust CLI reproduced 216 NatuPy outputs byte for byte across 42,048 frames. The Rust and WebAssembly solvers each reproduce 16,416 reference coordinates within 0.000001 mm. The native tools also reproduce all 52 finite element comparison rows and 288 tuning rows. The fixtures and the commands to run them are included.

```sh
cargo test --locked --workspace --all-targets
cargo run --locked --release --example validate -- --check
cargo run --locked --release --example tuning -- --check
```

## Build the static site

Use Node 24 and rustup. The pinned toolchain includes the WebAssembly target.

```sh
npm ci --ignore-scripts --prefix web
npm run build --prefix web
npm test --prefix web
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Open [localhost](http://127.0.0.1:8080/). To host it elsewhere, serve the contents of `dist/` over HTTPS. No application server is needed.

## Scope and credit

An experimental animation model for adult avatars. It was fitted to finite element simulations of one body. It cannot measure a person or assess the performance of a garment. The sports support fit can underestimate running motion.

Based on [NatuPy by るー](https://github.com/mino-minomushi/NatuPy/tree/1a670c3200bfa291daf37f8d082a164c81fd90ea). See the [original technical report](https://github.com/mino-minomushi/NatuPy/blob/1a670c3200bfa291daf37f8d082a164c81fd90ea/paper/NatuPy_paper_en.pdf), [MIT license](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md). The portraits are AI-generated illustrations of a fictional 35-year-old woman.
