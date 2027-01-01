import { test } from "node:test";
import assert from "node:assert/strict";
import { bindChapters } from "../guide-player.js";

function player(ranges = []) {
  const video = {
    src: "https://example.org/motions.mp4",
    currentTime: 0,
    readyState: 1,
    seekable: {
      length: ranges.length,
      start: (i) => ranges[i][0],
      end: (i) => ranges[i][1],
    },
    load() {
      this.readyState = 0;
    },
    hasAttribute(name) {
      return name in this;
    },
    removeAttribute(name) {
      delete this[name];
    },
    pause() {
      this.paused = true;
    },
    async play() {
      this.paused = false;
    },
  };
  const chapter = {
    options: [0, 5, 10].map(String).map((value) => ({ value })),
    selectedIndex: 0,
    get value() {
      return this.options[this.selectedIndex].value;
    },
  };
  const elements = { video, select: chapter, "[role=status]": {}, "a[download]": { href: video.src } };
  const close = bindChapters({ querySelector: (name) => elements[name] });
  return { video, chapter, close, notice: elements["[role=status]"] };
}

test("a jump before metadata seeks once and native playback updates the chapter", (t) => {
  const { video, chapter } = player([[0, 15]]);
  const download = t.mock.method(globalThis, "fetch", () =>
    assert.fail("Native seek needs no download"),
  );
  video.readyState = 0;
  chapter.selectedIndex = 2;
  chapter.onchange();
  video.ontimeupdate();
  assert.equal(chapter.selectedIndex, 2);
  video.readyState = 1;
  video.onloadedmetadata();
  assert.equal(video.currentTime, 10);
  video.currentTime = 5.1;
  video.ontimeupdate();
  assert.equal(chapter.selectedIndex, 1);
  assert.equal(download.mock.callCount(), 0);
});

test("failed range reads get one local copy and closing the player releases it", async (t) => {
  const { video, chapter, close, notice } = player([[0, 15]]);
  const download = t.mock.method(globalThis, "fetch", async () => new Response("one film"));
  const release = t.mock.method(URL, "revokeObjectURL");
  chapter.selectedIndex = 1;
  chapter.onchange();
  video.error = { code: 2 };
  await video.onerror();
  assert.equal(download.mock.calls[0].arguments[1].cache, "no-store");
  delete video.error;
  const local = video.src;
  assert.match(local, /^blob:/);
  video.readyState = 1;
  video.currentTime = 0;
  video.onloadedmetadata();
  assert.equal(video.currentTime, 5);
  await video.onerror();
  assert.equal(notice.hidden, false);
  assert.equal(download.mock.callCount(), 1);
  close();
  assert.equal(release.mock.calls[0].arguments[0], local);
  assert.equal(video.src, undefined);
});

test("a partial response cannot replace the complete guide after a failed jump", async (t) => {
  const { video, chapter, notice } = player([[0, 0]]);
  t.mock.method(globalThis, "fetch", async () => new Response("partial", { status: 206 }));
  chapter.selectedIndex = 2;
  await chapter.onchange();
  assert.equal(notice.hidden, false);
  assert.match(notice.textContent, /download/i);
  assert.ok(video.src.startsWith("https:"));
});

test("closing a chapter on a non-seekable host cancels a pending local copy", async (t) => {
  const { video, chapter, close } = player([[0, 0]]);
  const { promise, resolve } = Promise.withResolvers();
  const download = t.mock.method(globalThis, "fetch", () => promise);
  chapter.selectedIndex = 2;
  const first = chapter.onchange();
  chapter.selectedIndex = 1;
  chapter.onchange();
  close();
  assert.ok(download.mock.calls[0].arguments[1].signal.aborted);
  resolve(new Response("late bytes"));
  await first;
  assert.equal(download.mock.callCount(), 1);
  assert.ok(video.src.startsWith("https:"));
  assert.ok(video.paused);
});
