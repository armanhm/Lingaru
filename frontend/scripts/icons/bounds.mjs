// Geometric extent of icon nodes, for the padding check in icons.test.mjs.
//
// Paths: every end point and every control point (a safe over-approximation
// of a Bezier curve, which stays inside its control points' hull), and the
// true extent of each arc. Arcs with an x-axis rotation are not used by the
// set and are refused.

const COUNTS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const TAU = 2 * Math.PI;
const mod = (a, n) => ((a % n) + n) % n;

function tokens(d) {
  return d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
}

// End point and extremes of an elliptical arc (SVG 1.1, appendix F.6.5).
function arcPoints(x1, y1, rx, ry, rotation, large, sweep, x2, y2) {
  if (rotation !== 0) throw new Error('arcs with an x-axis rotation are not supported');
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return [[x2, y2]];
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const lambda = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx;
  const den = rx * rx * dy * dy + ry * ry * dx * dx;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * dy) / ry;
  const cyp = (-coef * ry * dx) / rx;
  const cx = cxp + (x1 + x2) / 2;
  const cy = cyp + (y1 + y2) / 2;
  const start = Math.atan2((dy - cyp) / ry, (dx - cxp) / rx);
  const end = Math.atan2((-dy - cyp) / ry, (-dx - cxp) / rx);
  const span = sweep ? mod(end - start, TAU) : mod(start - end, TAU);
  const points = [[x2, y2]];
  for (const angle of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
    const along = sweep ? mod(angle - start, TAU) : mod(start - angle, TAU);
    if (along <= span) points.push([cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]);
  }
  return points;
}

export function pathPoints(d) {
  const list = tokens(d);
  const points = [];
  let x = 0, y = 0, startX = 0, startY = 0;
  let lastControl = null; // [x, y, 'c' | 'q'] of the previous curve command
  let i = 0;
  let command = null;
  while (i < list.length) {
    if (/[a-zA-Z]/.test(list[i])) command = list[i++];
    else if (command === null) throw new Error(`path must start with a command: ${d}`);
    const lower = command.toLowerCase();
    const relative = command === lower;
    const n = COUNTS[lower];
    if (n === undefined) throw new Error(`unknown path command ${command}`);
    const args = list.slice(i, i + n).map(Number);
    if (args.length < n || args.some(Number.isNaN)) throw new Error(`bad arguments for ${command} in ${d}`);
    i += n;
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    let control = null;
    switch (lower) {
      case 'm':
        x = ox + args[0]; y = oy + args[1];
        startX = x; startY = y;
        points.push([x, y]);
        // Further pairs after a move are lines.
        command = relative ? 'l' : 'L';
        break;
      case 'l':
        x = ox + args[0]; y = oy + args[1];
        points.push([x, y]);
        break;
      case 'h':
        x = ox + args[0];
        points.push([x, y]);
        break;
      case 'v':
        y = oy + args[0];
        points.push([x, y]);
        break;
      case 'c': {
        const c1 = [ox + args[0], oy + args[1]];
        const c2 = [ox + args[2], oy + args[3]];
        x = ox + args[4]; y = oy + args[5];
        points.push(c1, c2, [x, y]);
        control = [...c2, 'c'];
        break;
      }
      case 's': {
        const c1 = lastControl?.[2] === 'c' ? [2 * x - lastControl[0], 2 * y - lastControl[1]] : [x, y];
        const c2 = [ox + args[0], oy + args[1]];
        x = ox + args[2]; y = oy + args[3];
        points.push(c1, c2, [x, y]);
        control = [...c2, 'c'];
        break;
      }
      case 'q': {
        const c1 = [ox + args[0], oy + args[1]];
        x = ox + args[2]; y = oy + args[3];
        points.push(c1, [x, y]);
        control = [...c1, 'q'];
        break;
      }
      case 't': {
        const c1 = lastControl?.[2] === 'q' ? [2 * x - lastControl[0], 2 * y - lastControl[1]] : [x, y];
        x = ox + args[0]; y = oy + args[1];
        points.push(c1, [x, y]);
        control = [...c1, 'q'];
        break;
      }
      case 'a': {
        const [rx, ry, rotation, large, sweep] = args;
        const tx = ox + args[5];
        const ty = oy + args[6];
        points.push(...arcPoints(x, y, rx, ry, rotation, large, sweep, tx, ty));
        x = tx; y = ty;
        break;
      }
      case 'z':
        x = startX; y = startY;
        break;
    }
    lastControl = control;
  }
  return points;
}

export function nodePoints(tag, a) {
  switch (tag) {
    case 'path':
      return pathPoints(a.d);
    case 'circle':
      return [[a.cx - a.r, a.cy - a.r], [a.cx + a.r, a.cy + a.r]];
    case 'rect':
      return [[a.x, a.y], [a.x + a.width, a.y + a.height]];
    case 'line':
      return [[a.x1, a.y1], [a.x2, a.y2]];
    default:
      throw new Error(`unknown tag ${tag}`);
  }
}

// The points of an icon that fall outside the drawing area (1 to 23 on
// each axis: the 24 grid less 1 unit of padding).
export function outsideGrid(nodes, min = 1, max = 23) {
  const eps = 1e-9;
  return nodes
    .flatMap(([tag, a]) => nodePoints(tag, a))
    .filter(([x, y]) => [x, y].some((v) => v < min - eps || v > max + eps));
}
