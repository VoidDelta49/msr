// Dimensions are metres unless the parameter names specify millimetres or inches.
export function createBikeParts({ THREE, mk, cyl, box, tube, cone, rod, tyre, wheelFaces, controls, materials: m }) {
  function wheel({ rimInches, widthMm, aspect, spokes, plates }) {
    const rim = rimInches * .0254 / 2, width = widthMm / 1000, section = width * aspect / 100;
    const group = new THREE.Group(), scale = tyre(group, rim + section / 2, section / 2, width, 32);
    wheelFaces(group, { rim, lip: .009, n: spokes, w: .018, to: .155, y: rim * .55,
      r0: .043, r1: rim, sc: 'R', hub: .046, hc: 'R', sx: [-1, 1], sr: rim - .003, sw: .003, plates }, scale);
    return group;
  }

  function fork(steer, slider, { usd, span, radius, travel, length }) {
    for (const sign of [-1, 1]) {
      const x = sign * span / 2, outer = radius + .007;
      mk(cyl(usd ? outer : radius, usd ? outer : radius, length - travel, 12), usd ? m.black : m.chrome, steer, x, -(length - travel) / 2, 0);
      mk(cyl(usd ? radius : outer, usd ? radius : outer, travel + .085, 12), usd ? m.chrome : m.alu, slider, x, (travel + .085) / 2, 0);
      mk(cyl(.034, .032, .042, 10), m.black, slider, x, .013, 0, 0, 0, Math.PI / 2);
    }
    for (const y of [-.111, .006]) mk(box(span + .047, .023, .069), m.alu, steer, 0, y, 0);
  }

  function caliper(parent, x, radius) {
    const y = radius * .56, z = radius * .78;
    tube([x, y - .033, z + .014], [x, y + .037, z - .023], .025, m.cal, parent, 8);
    for (const offset of [-.02, .02]) mk(cyl(.015, .015, .038, 10), m.cal, parent, x, y + offset, z - offset / 2, 0, 0, Math.PI / 2);
  }

  function shock(parent, lower, upper, { link } = {}) {
    const neck = lower.map((v, i) => v + (upper[i] - v) * .43);
    tube(neck, upper, .026, m.black, parent, 10);
    rod(lower, upper, .011, m.chrome);
    if (link) tube(lower, link, .021, m.alu, parent);
  }

  function chain(swing, hub, x, radius) {
    mk(cyl(radius, radius, .009, 28), m.metal, hub, x, 0, 0, 0, 0, Math.PI / 2);
    for (const sign of [-1, 1]) tube([x, sign * radius * .57, -.49], [x, sign * radius, .5], .006, m.metal, swing, 5);
  }

  function muffler(group, inlet, shoulder, outlet, radius, finish) {
    cone(inlet, shoulder, radius * .50, radius, finish, group, 8);
    cone(shoulder, outlet, radius, radius * .72, finish, group, 8);
    const end = outlet.map((v, i) => v + (v - shoulder[i]) * .08);
    cone(outlet, end, radius * .68, radius * .52, m.black, group, 8);
  }

  function mirrors(parent, mount, head) {
    for (const side of [-1, 1]) {
      const [x, y, z] = head;
      tube([side * mount[0], mount[1], mount[2]], [side * x, y, z], .01, m.black, parent);
      mk(box(.099, .043, .053), m.black, parent, side * x, y, z, -.14, side * .18, side * .14);
      mk(box(.074, .024, .005), m.glass, parent, side * x, y, z + .029, -.14, side * .18, side * .14);
    }
  }

  return { wheel, fork, caliper, shock, chain, muffler, mirrors, controls };
}
