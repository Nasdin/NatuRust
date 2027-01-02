import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { strFromU8, unzipSync } from "fflate";

// Exercise the standalone script from the actual ZIP, including seek failures
// that occurred with WebKit's local media decoder. No server is involved.
const kit = unzipSync(await readFile(new URL("../../dist/counter-wan.zip", import.meta.url)));
const page = strFromU8(kit["compare.html"]);
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];

function viewer() {
  function pane() {
    const fields = { input: {}, button: {}, span: {}, p: {} };
    return {
      src: "",
      dataset: { source: "review/original.mp4" },
      duration: 226 / 24,
      closest: () => ({ querySelector: (selector) => fields[selector] }),
      fields,
      pause() {
        this.paused = true;
      },
      play() {
        this.paused = false;
        return Promise.resolve();
      },
      loads: 0,
      load() {
        this.loads++;
      },
    };
  }
  const guide = pane(),
    result = pane(),
    play = {},
    prev = {},
    next = {};
  const slider = {
    dataset: { count: "226" },
    get valueAsNumber() {
      return Number(this.value);
    },
  };
  const nodes = {
    "#play": play,
    "#prev": prev,
    "#next": next,
    "[type=range]": slider,
    output: {},
    time: {},
  };
  const document = {
    querySelector: (selector) => nodes[selector],
    querySelectorAll: () => [guide, result],
  };
  let check;
  const revoked = [];
  runInNewContext(script, {
    document,
    URL: { createObjectURL: (name) => "blob:" + name, revokeObjectURL: (url) => revoked.push(url) },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setTimeout: (cb) => (check = cb),
    clearTimeout: () => {
      check = null;
    },
  });
  function pick(name) {
    result.fields.input.files = [name];
    result.fields.input.onchange();
    result.onloadeddata();
  }
  guide.onloadeddata();
  return { guide, result, slider, play, document, pick, revoked, check: () => check() };
}

test("the local viewer rejects a short result, then accepts its replacement", () => {
  const { guide, result, slider, play, pick, revoked } = viewer();
  assert.equal(guide.src, "review/original.mp4");
  result.duration = 225 / 24;
  pick("short");
  assert.equal(play.disabled, true);
  assert.match(result.fields.p.textContent, /226 frames at 24 fps/);
  result.duration = guide.duration;
  pick("whole");
  assert.deepEqual(revoked, ["blob:short"]);
  assert.equal(result.fields.p.textContent, "");
  assert.equal(slider.disabled, false);
  assert.equal(play.disabled, false);
});

test("a stalled MP4 seek or a stale WebM frame reloads only that video and keeps the requested frame", () => {
  for (const stuck of [true, false]) {
    const { guide, result, slider, play, pick, check } = viewer();
    pick("whole");
    slider.value = 220;
    slider.oninput();
    result.seeking = stuck;
    if (!stuck) result.currentTime = 0;
    check();
    assert.equal(guide.loads, 0);
    assert.equal(result.loads, 1);
    assert.equal(play.disabled, true);
    result.seeking = false;
    result.currentTime = 0;
    result.onloadeddata();
    assert.equal(result.currentTime, (220 + 0.5) / 24);
    assert.equal(result.currentTime, guide.currentTime);
    assert.equal(play.disabled, false);
    assert.equal(slider.valueAsNumber, 220);
  }
});

test("leaving the viewer pauses both videos without moving them to a different frame", async () => {
  const { guide, result, slider, document, play, pick, check } = viewer();
  pick("whole");
  slider.value = 111;
  slider.oninput();
  await play.onclick();
  check();
  assert.equal(result.paused, false);
  document.hidden = true;
  document.onvisibilitychange();
  assert.ok(result.paused && guide.paused);
  assert.equal(slider.valueAsNumber, 111);
  assert.equal(result.currentTime, (111 + 0.5) / 24);
});
