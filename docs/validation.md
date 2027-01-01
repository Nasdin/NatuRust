# Verifying the Rust port

NatuRust uses the coefficients and reference data from [NatuPy 0.1.0](https://github.com/mino-minomushi/NatuPy/tree/1a670c3200bfa291daf37f8d082a164c81fd90ea). The source comparison and the physical model answer different questions. A port can agree exactly with Python while retaining the limits of the original fit.

## What the tests compare

| Check | Input and scope | Pass condition |
| --- | --- | --- |
| Solver parity | 36 fits × 8 time checkpoints × 19 points × 3 axes | All 16,416 displacements within 0.000001 mm of [the golden values](../tests/golden.json) in both native Rust and WebAssembly |
| Command line | 9 volumes × 4 support conditions × 2 sides × 3 clips | All 216 CSV files identical to the Python CLI, including headers, times and six-decimal millimetre outputs |
| Finite element replay | Original validation inputs and finite element data | Rebuild all 52 rows of [results.csv](../validation/results.csv) |
| Tuning | Changes to stiffness and damping on the supplied motions | Rebuild all 288 rows of [tuning.csv](../validation/tuning.csv) |
| Film | Known translations, a stationary texture, changed support and seek order | Recover motion, preserve the background, reject malformed frames and reproduce the same output after seeking |
| Browser | Compiled WebAssembly, bundled clips, provider contracts, UI and API graphs | Read assets on a clean build, test exports and verify ZIP contents and wiring |
| Interaction | Independent hand constraints, a tap shorter than one display frame, gravity and drape | Keep contacts local, bound compression, preserve a released point’s return to rest and rotate gravity with the pose |
| Avatar | Skin weights, palm and foot vertices, wrist targets and repeated timestamps | Keep palms and toes on their surfaces, clear the floor on jump and return to the same animation sample |
| Recording | Stored poses, grips, fit changes, camera positions and the animation cycle boundary | Preserve samples independently of mutable WebAssembly memory and export the selected H3 anchor and LTX mask |

## Run the checks

Use rustup, Node 24 and npm. The repository selects Rust 1.101.0 with the WebAssembly target, Clippy and rustfmt. CI also checks the core library and CLI against their minimum compiler, Rust 1.88.

```sh
cargo fmt --all --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace --all-targets
cargo test --locked --doc
cargo test --locked --no-default-features
cargo run --release --locked --example validate -- --check
cargo run --release --locked --example tuning -- --check
npm ci --ignore-scripts --prefix web
npm run format:check --prefix web
node tools/workflows.mjs
git diff --exit-code -- comfyui/workflows
npm run build --prefix web
npm test --prefix web
```

### Optional direct comparison with Python

From the repository root, use CPython 3.12 or newer and a clean reference checkout. This comparison invokes the actual Python and Rust command lines. The solver and browser run independently of Python.

```sh
git clone https://github.com/mino-minomushi/NatuPy.git ../NatuPy-reference
git -C ../NatuPy-reference checkout --detach 1a670c3200bfa291daf37f8d082a164c81fd90ea
python3 tools/compare.py ../NatuPy-reference
```

The comparison processes 42,048 frames and 2,396,736 displacement coordinates. Left uses the default tuning. Right uses softness 1.37 and damping 0.55 to exercise reflection and tuning together. The clips are `run_fitted`, `run_unseen` and `dance`. Byte agreement describes the CLI’s rounding precision. The golden tests compare floating-point values before formatting.

## Interpretation

The fitted model approximates finite element simulations of one adult anatomy. The [upstream technical report](https://github.com/mino-minomushi/NatuPy/blob/1a670c3200bfa291daf37f8d082a164c81fd90ea/paper/NatuPy_paper_en.pdf) explains the source experiments. Mirroring assumes symmetry. Changing softness and damping is artistic control. The sports fit can underestimate running motion. The video tracker, garment shading and generative clips are animation tools and have no independent physical validation.
