// Independent of the solver's contact approximations. Work on posed
// triangles in millimetres, after skinning. A shared seam may touch.
// Coplanar overlap, containment and contact between samples are out of scope.
import { Box3, Ray, Triangle, Vector3 } from "three";

const ray = new Ray(),
  point = new Vector3(),
  bary = new Vector3();
const epsilon = 1e-4;
function pierces(a, b, triangle) {
  ray.origin.copy(a);
  ray.direction.subVectors(b, a);
  const length = ray.direction.length();
  if (length < 1e-7) return false;
  ray.direction.divideScalar(length);
  if (!ray.intersectTriangle(triangle.a, triangle.b, triangle.c, false, point)) return false;
  const t = point.distanceTo(a) / length;
  if (t <= epsilon || t >= 1 - epsilon || !triangle.getBarycoord(point, bary)) return false;
  return Math.min(bary.x, bary.y, bary.z) > epsilon;
}

function intersects(a, b) {
  const through = ({ a, b, c }, t) => pierces(a, b, t) || pierces(b, c, t) || pierces(c, a, t);
  return through(a, b) || through(b, a);
}

// Only index the clothing. A large body triangle can cover several bins.
// All positive tests still require actual two-sided triangle crossings.
function cells({ min, max }, visit) {
  const bin = (x) => Math.floor(x / 13);
  for (let x = bin(min.x); x <= bin(max.x); x++)
    for (let y = bin(min.y); y <= bin(max.y); y++)
      for (let z = bin(min.z); z <= bin(max.z); z++) visit((x * 1024 + y) * 1024 + z);
}

export function checkCloth(actor, frame) {
  const { mesh, sleeves, corset, straps } = actor.garment;
  const worldToRibs = actor.chest.clone().invert();
  const grid = new Map(),
    box = new Box3();
  const seam = sleeves?.connections[0].start;
  const bounds = new Box3();
  const scan = (surface, part) => {
    const transform = worldToRibs.clone().multiply(surface.matrixWorld);
    const vertices = Array.from({ length: surface.geometry.attributes.position.count }, (_, i) => {
      const v = surface.getVertexPosition(i, new Vector3()).applyMatrix4(transform);
      if (!Number.isFinite(v.x + v.y + v.z))
        throw new Error(`Frame ${frame}, non-finite ${part} vertex ${i}`);
      return v;
    });
    const index = surface.geometry.index.array;
    const skin = part === "skin";
    const triangle = new Triangle();
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i],
        b = index[i + 1],
        c = index[i + 2];
      triangle.a = vertices[a];
      triangle.b = vertices[b];
      triangle.c = vertices[c];
      box.makeEmpty().expandByPoint(triangle.a).expandByPoint(triangle.b).expandByPoint(triangle.c);
      if (skin && !bounds.intersectsBox(box)) continue;
      const name = part === "sleeve" && a >= seam ? "insert" : part;
      // The straps are intentionally stitched into the bodice and inserts.
      const item = skin
        ? null
        : {
            name,
            triangle: new Triangle(triangle.a, triangle.b, triangle.c),
            box: box.clone(),
            id: i / 3,
          };
      if (!skin) bounds.union(box);
      cells(box, (key) => {
        let bucket = grid.get(key);
        if (!bucket) {
          if (skin) return;
          grid.set(key, (bucket = []));
        }
        for (const other of bucket) {
          if (other.name === name || (!skin && name === "strap") || !box.intersectsBox(other.box))
            continue;
          if (intersects(triangle, other.triangle))
            throw new Error(
              `Frame ${frame}, ${name} triangle ${i / 3} crosses ${other.name} triangle ${other.id}`,
            );
        }
        if (item) bucket.push(item);
      });
    }
  };
  scan(mesh, "bodice");
  if (sleeves) scan(sleeves.mesh, "sleeve");
  if (corset) scan(corset.mesh, "corset");
  scan(straps.mesh, "strap");
  scan(actor.mesh, "skin");
}
