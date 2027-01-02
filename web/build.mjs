import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { clips } from "./shots.js";
import { zipSync, unzipSync } from "fflate";
import { build } from "esbuild";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const cargo = (...args) =>
  execFileSync("cargo", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const { target_directory } = JSON.parse(
  cargo("metadata", "--format-version=1", "--no-deps", "--locked"),
);
const wasmBuild = [
  "build",
  "--locked",
  "--release",
  "-p",
  "naturust-web",
  "--target",
  "wasm32-unknown-unknown",
];
const out = resolve("../dist");
await mkdir(out, { recursive: true });
// Keep repeat builds deployable without accumulating stale lazy-loaded chunks.
for (const file of await readdir(out)) {
  if (
    ["aria.png", "aria-base.mp4", "aria-motion.mp4", "aria-track.csv"].includes(file) ||
    /^[a-z0-9-]+-[A-Z0-9]{8}\.js$/.test(file)
  )
    await unlink(join(out, file));
}
const wasm = join(target_directory, "wasm32-unknown-unknown/release/naturust_web.wasm");
// Select one file at runtime. ComfyUI always gets the portable binary.
const vectorModule = "naturust-simd.wasm";
cargo(
  ...wasmBuild,
  "--config",
  'target.wasm32-unknown-unknown.rustflags=["-C","target-feature=+simd128"]',
);
await copyFile(wasm, join(out, vectorModule));
cargo(...wasmBuild);
const files = new Map([
  [wasm, "naturust.wasm"],
  ["index.html", "index.html"],
  ["../assets/icon.svg", "icon.svg"],
  ["../assets/walkthrough.mp4", "walkthrough.mp4"],
  ["../assets/motions.mp4", "motions.mp4"],
  ["../assets/motions.vtt", "motions.vtt"],
  ["../assets/motions.jpg", "motions.jpg"],
  ["../assets/skin.mp4", "skin.mp4"],
  ["../assets/photo-take.mp4", "photo-take.mp4"],
  ["../assets/glass.mp4", "glass.mp4"],
  ["../assets/cloth-feedback.mp4", "cloth-feedback.mp4"],
  ["../assets/wardrobe.mp4", "wardrobe.mp4"],
  ["../assets/skin.vtt", "skin.vtt"],
  ["../assets/skin.jpg", "skin.jpg"],
  ["../assets/walkthrough.vtt", "walkthrough.vtt"],
  ["../assets/walkthrough.jpg", "walkthrough.jpg"],
  ["media/athlete.glb", "athlete.glb"],
  ["media/jersey.png", "jersey.png"],
  ["media/pose-lite.task", "pose-lite.task"],
  ...["vision_wasm_internal.js", "vision_wasm_internal.wasm"].map((name) => [
    "node_modules/@mediapipe/tasks-vision/wasm/" + name,
    name,
  ]),
  ["media/table.png", "table.png"],
  ["media/silk.png", "silk.png"],
  ["../LICENSE", "LICENSE.txt"],
  ["../film/data/NeDO-LICENSE.txt", "NeDO-LICENSE.txt"],
  ["media/ruby.png", "ruby.png"],
  ["media/terrace.png", "terrace.png"],
  ["../THIRD_PARTY_NOTICES.md", "NOTICE.txt"],
  ["node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2", "manrope.woff2"],
  [
    "node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2",
    "plex-mono.woff2",
  ],
]);
for (const { src, track, result } of Object.values(clips)) {
  for (const path of [src, track, result]) files.set("media/" + path.slice(2), path.slice(2));
}
const modelHash = createHash("sha256")
  .update(await readFile("media/pose-lite.task"))
  .digest("hex");
if (modelHash !== "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a")
  throw new Error("Unexpected Pose Landmarker Lite model. See THIRD_PARTY_NOTICES.md");
for (const [src, dest] of files) await copyFile(src, join(out, dest));
let licenses = "";
for (const pkg of [
  "fflate",
  "three",
  "mediabunny",
  "@fontsource-variable/manrope",
  "@fontsource/ibm-plex-mono",
]) {
  licenses += pkg + "\n" + (await readFile("node_modules/" + pkg + "/LICENSE", "utf8")) + "\n";
}
licenses +=
  "@mediapipe/tasks-vision and Pose Landmarker Lite\n" +
  (await readFile("../film/data/NeDO-LICENSE.txt", "utf8"));
await writeFile(join(out, "WEB-LICENSES.txt"), licenses);

// The classic worker loads the MediaPipe WASM glue via importScripts.
// None of the detector runtime is a dependency of the default 3D viewer.
await build({
  entryPoints: ["photo-worker.js"],
  outfile: join(out, "photo-worker.js"),
  minify: true,
  bundle: true,
  format: "iife",
  target: "es2022",
  legalComments: "inline",
});
const result = await build({
  metafile: true,
  entryPoints: ["app.js", "style.css"],
  outdir: out,
  minify: true,
  bundle: true,
  format: "esm",
  splitting: true,
  target: "es2022",
  logLevel: "info",
  external: ["./manrope.woff2", "./plex-mono.woff2"],
  legalComments: "inline",
});

// An allowlist keeps local models, user media and credentials out of the download.
const kit = {};
async function include(path, source) {
  const data = await readFile(source);
  kit[path] = [data, { mtime: new Date(2000, 0, 1), level: /\.(png|mp4)$/.test(path) ? 0 : 6 }];
}
await include("README.md", "../comfyui/README.md");
await include("check_kit.py", "../comfyui/check_kit.py");
await include("LICENSE", "../LICENSE");
await include("NeDO-LICENSE.txt", "../film/data/NeDO-LICENSE.txt");
await include("THIRD_PARTY_NOTICES.md", "../THIRD_PARTY_NOTICES.md");
await include("custom_nodes/naturust/naturust.wasm", wasm);
for (const name of ["__init__.py", "requirements.txt"]) {
  await include("custom_nodes/naturust/" + name, "../comfyui/naturust/" + name);
}
for (const name of [
  "01-apply-to-video",
  "02-portrait-to-video",
  "02b-ltx-table",
  "02c-ltx-silk",
  "03-minimax-h3-reference",
  "03b-minimax-h3-ruby",
  "03c-minimax-h3-table",
  "03d-minimax-h3-silk",
  "04-minimax-h3-portrait",
]) {
  for (const subdir of ["", "api/"]) {
    const path = "workflows/" + subdir + name + ".json";
    await include(path, "../comfyui/" + path);
  }
}
for (const name of [
  "silk.png",
  "ruby.png",
  "terrace.png",
  "table.png",
  "bounce.mp4",
  "table-base.mp4",
  "silk-base.mp4",
  "ruby-base.mp4",
  "terrace-base.mp4",
]) {
  await include("input/" + name, "media/" + name);
}
for (const name of ["silk", "lean", "table"]) {
  const file = name + "-guide-24.mp4";
  await include("input/" + file, "../assets/" + file);
}
await writeFile(join(out, "naturust-comfyui.zip"), zipSync(kit));

// Lazy validation archive. Ship the drives, the finite element trajectories
// and their study labels. The website computes every model value and score.
const ref = (name) => readFile("../validation/" + name);
const cases = (await ref("results.csv"))
  .toString()
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => {
    const [volume, condition, motion, role, , , , quality] = line.split(",");
    return {
      volume: Number(volume),
      condition,
      key: motion === "run" ? "run_" + role : "dance",
      role,
      quality,
    };
  });
const replayFiles = {
  ...unzipSync(await ref("fem/dance.zip")),
  "cases.json": new TextEncoder().encode(JSON.stringify(cases)),
};
for (const file of ["dance.csv", "run_unseen.csv", "run_fitted.csv"])
  replayFiles[file] = await ref(file);
for (const { volume, condition, key } of cases)
  if (key !== "dance") {
    const name = volume + "_" + condition + "_" + key + ".csv";
    replayFiles[name] = await ref("fem/" + name);
  }
await writeFile(join(out, "replay.zip"), zipSync(replayFiles, { mtime: new Date(2000, 0, 1) }));

// Content-derived versioning also works from a source archive without Git.
const hash = createHash("sha256");
const published = [
  ...files.values(),
  vectorModule,
  "photo-worker.js",
  "naturust-comfyui.zip",
  "replay.zip",
  ...Object.keys(result.metafile.outputs).map((p) => p.split(/[\\/]/).pop()),
];
for (const name of published.sort()) {
  hash.update(name);
  hash.update(await readFile(join(out, name)));
}
const tag = hash.digest("hex").slice(0, 16);
const page = await readFile("index.html", "utf8");
await writeFile(
  join(out, "index.html"),
  page.replace(/(href|src)="(\.\/[\w.-]+)"/g, '$1="$2?v=' + tag + '"'),
);
