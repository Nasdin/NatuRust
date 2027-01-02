import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { examples } from "./photo-source.js";
import { packTake } from "./motion-bundle.js";
import { packWan } from "./wan-bundle.js";
import { longFrames, shortFrames } from "./take.js";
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
// A cached build directory can still hold old downloads. Limit cleanup
// to generated chunks and the precise names previously shipped by this build.
const obsolete = [
  /^[a-z0-9-]+-[A-Z0-9]{8}\.js$/,
  /^(?:aria|ruby|terrace)\.png$/,
  /^(?:aria|ruby|terrace|silk|table)-(?:base\.mp4|motion\.mp4|track\.csv)$/,
  /^(?:bounce(?:-mesh)?\.mp4|bounce\.csv|walkthrough\.(?:mp4|jpg|vtt)|naturust-comfyui\.zip)$/,
];
for (const name of await readdir(out))
  if (obsolete.some((pattern) => pattern.test(name))) await unlink(join(out, name));
const wasm = join(target_directory, "wasm32-unknown-unknown/release/naturust_web.wasm");
// Select the SIMD or portable binary at runtime.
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
  ["../assets/motions.mp4", "motions.mp4"],
  ["../assets/motions.vtt", "motions.vtt"],
  ["../assets/motions.jpg", "motions.jpg"],
  ["../assets/dance-loop.mp4", "dance-loop.mp4"],
  ["../assets/skin.mp4", "skin.mp4"],
  ["../assets/photo-take.mp4", "photo-take.mp4"],
  ["../assets/glass.mp4", "glass.mp4"],
  ["../assets/cloth-feedback.mp4", "cloth-feedback.mp4"],
  ["../assets/layered-cloth.mp4", "layered-cloth.mp4"],
  ["../assets/wardrobe.mp4", "wardrobe.mp4"],
  ["../assets/skin.vtt", "skin.vtt"],
  ["../assets/skin.jpg", "skin.jpg"],
  ["media/athlete.glb", "athlete.glb"],
  ["media/counter.png", "counter.png"],
  ...examples.map((name) => ["media/" + name + ".png", name + ".png"]),
  // Refresh the small picker images with cwebp -resize 256 0 -q 78 -m 6 -metadata none.
  ...examples.map((name) => ["media/" + name + "-preview.webp", name + "-preview.webp"]),
  ["media/pose-lite.task", "pose-lite.task"],
  ["node_modules/libheif-js/libheif-wasm/libheif-bundle.js", "libheif.js"],
  ...["vision_wasm_internal.js", "vision_wasm_internal.wasm"].map((name) => [
    "node_modules/@mediapipe/tasks-vision/wasm/" + name,
    name,
  ]),
  ["../LICENSE", "LICENSE.txt"],
  ["../film/data/NeDO-LICENSE.txt", "NeDO-LICENSE.txt"],
  ["../THIRD_PARTY_NOTICES.md", "NOTICE.txt"],
  ["node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2", "manrope.woff2"],
  [
    "node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2",
    "plex-mono.woff2",
  ],
]);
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
licenses +=
  "\nlibheif-js and libheif\n" +
  (await readFile("node_modules/libheif-js/LICENSE", "utf8")) +
  "\n" +
  (await readFile("node_modules/libheif-js/libheif-wasm/LICENSE", "utf8"));
await writeFile(join(out, "WEB-LICENSES.txt"), licenses);

// The classic worker loads the MediaPipe WASM glue via importScripts.
// None of the detector runtime is a dependency of the default 3D viewer.
await build({
  entryPoints: ["photo-worker.js", "photo-heif.js"],
  outdir: out,
  minify: true,
  bundle: true,
  format: "iife",
  target: "es2022",
  legalComments: "inline",
});
// The extracted viewer runs from file://. Its script is identical for every take.
// The HTML parser normalizes CRLF even on Windows. Hash the same script bytes.
const preview = (await readFile("compare-take.html", "utf8")).replace(/\r\n?/g, "\n");
const script = preview.match(/<script>([\s\S]*?)<\/script>/)[1];
// Include the offline viewer and Python tools only in the on-demand ZIP module.
const localScripts = {
  preview: preview.replace("SCRIPT_HASH", createHash("sha256").update(script).digest("base64")),
  runner: await readFile("../comfyui/run.py", "utf8"),
  models: await readFile("../comfyui/get_models.py", "utf8"),
  review: {
    compare: await readFile("../tools/compare_counter.py", "utf8"),
    template: await readFile("../tools/counter-report.html", "utf8"),
    icon: await readFile("../assets/icon.svg", "utf8"),
  },
};
const result = await build({
  metafile: true,
  // An object-valued define puts the full kit in esbuild's shared runtime.
  // A string literal stays in the module that actually opens the archive.
  define: { __MOTION_SCRIPTS_JSON__: JSON.stringify(JSON.stringify(localScripts)) },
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

// Exercise the same packaging path as a personal export. This sample uses
// a real, unmodified Motion Lab download and no generated video.
const starter = packTake(
  await readFile("../assets/demos/naturust-mesh.mp4"),
  await readFile("media/table.png"),
  "naturust-mesh.mp4",
  "table",
  shortFrames,
  localScripts,
);
await writeFile(join(out, "motion-example.zip"), new Uint8Array(await starter.arrayBuffer()));
const guide = await readFile("../assets/demos/counter-guide.mp4");
const counter = packTake(
  guide,
  await readFile("media/counter.png"),
  "naturust-counter-satin.mp4",
  "counter",
  longFrames,
  localScripts,
);
await writeFile(join(out, "counter-example.zip"), new Uint8Array(await counter.arrayBuffer()));
const outlines = await packWan(
  await readFile("../assets/demos/counter-outline.mp4"),
  await readFile("media/counter.png"),
  "mp4",
  "counter",
  { bytes: guide, ext: "mp4" },
  localScripts,
);
await writeFile(join(out, "counter-wan.zip"), new Uint8Array(await outlines.arrayBuffer()));

// Content-derived versioning also works from a source archive without Git.
const hash = createHash("sha256");
const published = [
  ...files.values(),
  vectorModule,
  "photo-worker.js",
  "photo-heif.js",
  "replay.zip",
  "counter-example.zip",
  "counter-wan.zip",
  "motion-example.zip",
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
