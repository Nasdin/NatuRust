// The colour of the window, the overhead sky and the opposite wall
// belongs to one set. All colours below are sRGB, powers are linear.
export const lights = {
  window: {
    name: "Window",
    key: [0xfff2e7, 2.64],
    fill: [0xd3e7ff, 0.51],
    rim: [0xc6e0ff, 2.74],
    sky: 0xe3efff,
    floor: 0xe5b8a3,
    ambient: 1.45,
    sourceSize: 0.014,
    // The out-of-focus sweep and the patch lit by the key.
    wall: 0x223340,
    spill: 0x97b3bd,
  },
  softbox: {
    name: "Softbox",
    key: [0xfff8f4, 2.32],
    fill: [0xfff0e3, 0.79],
    rim: [0xe6deff, 2.22],
    sky: 0xf3f0ff,
    floor: 0xe8d6c7,
    ambient: 1.68,
    sourceSize: 0.028,
    wall: 0x20232b,
    spill: 0x88818a,
  },
  sunset: {
    name: "Sunset",
    key: [0xffc38e, 3.04],
    fill: [0x9fcfff, 0.74],
    rim: [0xffcf97, 3.3],
    sky: 0xb3d3ff,
    floor: 0xe59984,
    ambient: 1.18,
    sourceSize: 0.006,
    wall: 0x272039,
    spill: 0xe69a68,
  },
};
export const lightingDefaults = Object.freeze({
  lightRig: "sunset",
  lightDirection: -32,
  elevation: 29,
  exposure: 0,
  scatter: 1,
  detail: 1,
  lens: true,
  sweep: false,
});

export function lightFor(name) {
  return Object.hasOwn(lights, name) ? lights[name] : lights[lightingDefaults.lightRig];
}

// Run independently of the motion clock, including on a held pose.
// A preset guide starts at the selected angle and loops after five
// seconds. A recorded take already contains the evaluated angles.
export function lightingAt(settings, seconds) {
  if (!settings.sweep) return settings;
  const start = settings.lightDirection;
  const limit = Math.max(69, Math.abs(start));
  const phase = Math.asin(start / limit) + seconds * ((2 * Math.PI) / 5);
  return { ...settings, lightDirection: limit * Math.sin(phase) };
}

export function readLights(query) {
  const light = query.get("light");
  const options = { ...lightingDefaults, lens: query.get("lens") !== "0" };
  if (Object.hasOwn(lights, light)) options.lightRig = light;
  options.sweep = query.get("sweep") === "1";
  for (const [name, min, max, step] of [
    ["lightDirection", -180, 180, 1],
    ["elevation", -30, 90, 1],
    ["exposure", -1.5, 1.5, 0.05],
    ["scatter", 0, 1.5, 0.05],
    ["detail", 0, 1.5, 0.05],
  ]) {
    const text = query.get(name);
    const value = Number(text);
    if (text?.trim() && value >= min && value <= max)
      options[name] = Number((Math.round(value / step) * step).toFixed(2));
  }
  return options;
}

export function shotLighting(settings) {
  const { lightRig, lightDirection, elevation, exposure, scatter, detail, lens, sweep } = {
    ...lightingDefaults,
    ...settings,
  };
  return (
    [
      lightFor(lightRig).name +
        " light at " +
        Math.round(lightDirection) +
        "° and " +
        elevation +
        "° elevation" +
        (sweep ? " with a five-second sweep" : ""),
      "scattering " + Math.round(scatter * 100) + "%",
      "surface detail " + Math.round(detail * 100) + "%",
      "exposure " + exposure + " EV",
      "camera finish " + (lens ? "on" : "off"),
    ].join(", ") + "."
  );
}
