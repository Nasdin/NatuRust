import { Vector3 } from "three";

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// Offsets are in CSS pixels relative to the current panel's centre.
// Preserve the point under the wheel or pinch, including a previous pan.
export function zoomAt(view, factor, x = 0, y = 0, anchor = view) {
  const zoom = clamp(anchor.zoom * factor, 0.57, 4);
  const scale = zoom / anchor.zoom;
  view.panX = x + (anchor.panX - x) * scale;
  view.panY = y + (anchor.panY - y) * scale;
  view.zoom = zoom;
}
function panelX(view, width, x) {
  const split = view.photo ? view.photo.split : view.athlete && view.settings?.mode === "split";
  return x - width * (split ? (x < width / 2 ? 0.25 : 0.75) : 0.5);
}

// Capture each hand independently. A second finger can hold the other side.
// Two fingers away from a contact point act as a camera gesture.
export function attachHands(view) {
  const el = view.canvas;
  const api = view.engine.wasm;
  const touches = new Map();
  view.touches = touches;
  let pair;
  const local = (x, y) =>
    view.photo
      ? view.photo.local(x, y)
      : new Vector3(x / view.scale, -y / view.scale, 0).applyQuaternion(
          view.orientation.clone().invert(),
        );
  const hitAt = (x, y) => {
    if (view.photo) return view.photo.hitAt(x, y);
    const radius = clamp(60 * view.scale, 25, 100);
    let best,
      score = Infinity;
    for (const marker of view.hits) {
      const dist = Math.hypot(x - marker.x, y - marker.y);
      // Prefer the nearer side where surfaces overlap in an oblique view.
      const rank = dist - marker.z * view.scale * 0.08;
      if (dist < radius && rank < score) {
        best = { ...marker, dist };
        score = rank;
      }
    }
    return best;
  };

  function press(hand, e) {
    const d = local(hand.x - hand.x0, hand.y - hand.y0);
    const p = e.pointerType === "pen" ? clamp(e.pressure * 1.7, 0.2, 1.4) : 1;
    api.grip(hand.side, hand.point, d.x, d.y, d.z - p * view.settings.pressure);
  }
  function lift(hand, tap = false) {
    if (hand.kind === "glass") view.glass.end(hand, tap);
    if (hand.kind === "contact") api.release_control(hand.side);
    if (hand.kind === "move") api.release_control(2);
  }
  function release(id, tap = false) {
    const hand = touches.get(id);
    if (!hand) return;
    lift(hand, tap);
    touches.delete(id);
    if (pair) {
      pair = null;
      for (const contact of touches.values()) {
        contact.kind = view.photo ? "pan" : "orbit";
        contact.panX = view.panX;
        contact.panY = view.panY;
        contact.x0 = contact.x;
        contact.y0 = contact.y;
        contact.yaw = view.yaw;
        contact.pitch = view.pitch;
      }
    }
    if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
    if (!touches.size) delete el.dataset.holding;
  }
  view.cancelHands = () => {
    for (const id of [...touches.keys()]) release(id);
  };
  function cameraGesture() {
    const [a, b] = [...touches.values()];
    return { d: Math.max(8, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  el.addEventListener("pointerdown", (e) => {
    if (!view.settings || !view.scale || touches.size >= 2 || ![0, 1, 2].includes(e.button)) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top;
    const hit = hitAt(x, y);
    const tool = view.settings.tool;
    let kind = e.shiftKey || e.button === 2 ? "pan" : e.altKey || e.button === 1 ? "orbit" : tool;
    if (view.photo) {
      if (view.photo.editing && e.button === 0 && !e.shiftKey) kind = "align";
      else if (view.photo.mode === "original" || !["move", "touch"].includes(kind)) kind = "pan";
      else if (kind === "touch") kind = hit ? "contact" : "pan";
    } else if (kind === "touch") {
      if (view.glass?.hit(x, y, rect, true)) kind = "glass";
      else kind = hit ? "contact" : view.overBody(x, y) ? "move" : "orbit";
    }
    const hand = {
      kind,
      side: hit?.side,
      point: hit?.i,
      x,
      y,
      x0: x,
      y0: y,
      yaw: view.yaw,
      pitch: view.pitch,
      panX: view.panX,
      panY: view.panY,
      translation: view.translation.clone(),
    };
    if (kind === "align") {
      hand.adjust = view.photo.align(x, y);
      hand.initialFit = view.photo.grid.fit;
    }
    el.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, hand);
    el.dataset.holding = kind;
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      if (a.kind !== "contact" || b.kind !== "contact" || a.side === b.side) {
        if (a.kind === "align") view.photo.place(a.initialFit);
        for (const h of [a, b]) {
          lift(h);
          h.kind = "zoom";
        }
        pair = { ...cameraGesture(), zoom: view.zoom, panX: view.panX, panY: view.panY };
        return;
      }
    }
    if (kind === "glass") view.glass.begin(hand);
    if (kind === "align") hand.adjust(x, y);
    if (kind === "contact") {
      if (view.photo || (hit.dist < 16 && (view.settings.markers || view.settings.mode === "points")))
        view.onPoint(hit.i);
      press(hand, e);
    }
    if (kind === "move") api.move_body(...hand.translation.toArray());
  });
  el.addEventListener("pointermove", (e) => {
    if (!view.settings || !view.scale) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top;
    const hand = touches.get(e.pointerId);
    if (!hand) {
      const canPress = view.settings.tool === "touch" && (view.glass?.hit(x, y, rect) || hitAt(x, y));
      el.style.cursor = view.photo?.editing
        ? "crosshair"
        : canPress
          ? "pointer"
          : view.settings.tool === "move"
            ? "move"
            : "grab";
      return;
    }
    hand.x = x;
    hand.y = y;
    const dx = x - hand.x0,
      dy = y - hand.y0;
    if (pair) {
      const c = cameraGesture();
      zoomAt(view, c.d / pair.d, panelX(view, rect.width, pair.x), pair.y - rect.height / 2, pair);
      view.panX += c.x - pair.x;
      view.panY += c.y - pair.y;
    } else if (hand.kind === "align") hand.adjust(x, y);
    else if (hand.kind === "glass") view.glass.drag(hand, dx, dy);
    else if (hand.kind === "contact") press(hand, e);
    else if (hand.kind === "move") {
      const offset = local(dx, dy).add(hand.translation);
      api.move_body(...offset.toArray());
    } else if (hand.kind === "pan") {
      view.panX = hand.panX + dx;
      view.panY = hand.panY + dy;
    } else {
      view.yaw = hand.yaw + dx * 0.009;
      view.pitch = hand.pitch + dy * 0.006;
    }
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
    el.addEventListener(name, (e) => release(e.pointerId, name === "pointerup"));
  el.addEventListener("contextmenu", (e) => e.preventDefault());
  window.addEventListener("blur", view.cancelHands);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) view.cancelHands();
  });
  el.addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      if (!view.settings) return;
      zoomAt(
        view,
        Math.exp(-e.deltaY * 0.001),
        panelX(view, rect.width, e.clientX - rect.left),
        e.clientY - rect.top - rect.height / 2,
      );
    },
    { passive: false },
  );
  el.addEventListener("keydown", (e) => {
    if ((view.photo?.editing || view.photo?.mode === "original") && ["j", "J", "k", "K"].includes(e.key))
      return;
    if (e.shiftKey && !view.photo && e.key.startsWith("Arrow")) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
      const dy = Number(e.key === "ArrowUp") - Number(e.key === "ArrowDown");
      if (view.glass?.nudge(dx * 10, dy * 10)) {
        e.preventDefault();
        return;
      }
    }
    if (view.photo && e.key.startsWith("Arrow")) {
      const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
      const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
      if (view.photo.editing) {
        const { fit } = view.photo.grid;
        const { w, h } = view.photo.rect;
        view.photo.place({ ...fit, x: clamp(fit.x + dx / w, 0, 1), y: clamp(fit.y + dy / h, 0, 1) });
      } else {
        view.panX += dx * 16;
        view.panY += dy * 16;
      }
    } else if (e.key === "ArrowLeft") view.yaw -= 0.1;
    else if (e.key === "ArrowRight") view.yaw += 0.1;
    else if (e.key === "ArrowUp") view.pitch -= 0.1;
    else if (e.key === "ArrowDown") view.pitch += 0.1;
    else if (e.key === "+" || e.key === "=") zoomAt(view, 1.1);
    else if (e.key === "-") zoomAt(view, 1 / 1.1);
    else if (["Home", "r", "R"].includes(e.key)) view.home();
    else if (["g", "G"].includes(e.key) && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey)
      view.glass?.toggle();
    else if (["j", "J"].includes(e.key)) api.impulse(0);
    else if (["k", "K"].includes(e.key)) api.impulse(1);
    else return;
    e.preventDefault();
  });
}

export function attachPad(api, pad, settings) {
  let active;
  function update(e) {
    const rect = pad.getBoundingClientRect();
    const x = clamp((e.clientX - rect.left) / rect.width - 0.5, -0.5, 0.5);
    const y = clamp((e.clientY - rect.top) / rect.height - 0.5, -0.5, 0.5);
    pad.style.setProperty("--px", 50 + 100 * x + "%");
    pad.style.setProperty("--py", 50 + 100 * y + "%");
    api.move_body(x * 144 * settings.sensitivity, -y * 144 * settings.sensitivity, 0);
  }
  pad.onpointerdown = (e) => {
    if (e.button !== 0 || active != null) return;
    active = e.pointerId;
    pad.setPointerCapture(active);
    update(e);
  };
  pad.onpointermove = (e) => {
    if (active === e.pointerId) update(e);
  };
  function release() {
    if (active == null) return;
    active = null;
    api.release_control(2);
    pad.style.removeProperty("--px");
    pad.style.removeProperty("--py");
  }
  pad.onlostpointercapture = pad.onpointerup = pad.onpointercancel = release;
  window.addEventListener("blur", release);
  pad.onclick = (e) => {
    if (e.detail === 0) api.impulse(0);
  };
  return release;
}
