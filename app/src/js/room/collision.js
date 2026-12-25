// Misma geometría que `server/src/world.rs`: el cliente predice su movimiento con ella
// y el servidor lo valida. Las medidas llegan del servidor en `WELCOME.world`.

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function resolve(world, x, y) {
  const { floor, sofa, player_radius: r } = world;
  x = clamp(x, floor.x + r, floor.x + floor.w - r);
  y = clamp(y, floor.y + r, floor.y + floor.h - r);

  const [left, right] = [sofa.x - r, sofa.x + sofa.w + r];
  const [top, bottom] = [sofa.y - r, sofa.y + sofa.h + r];
  if (x > left && x < right && y > top && y < bottom) {
    const gaps = [x - left, right - x, y - top, bottom - y];
    const nearest = gaps.indexOf(Math.min(...gaps));
    if (nearest === 0) x = left;
    else if (nearest === 1) x = right;
    else if (nearest === 2) y = top;
    else y = bottom;
  }
  return { x, y };
}

/** Avanza en pasos cortos para resbalar por los bordes sin atravesarlos. */
export function sweep(world, from, dx, dy) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 8));
  let point = { x: from.x, y: from.y };
  for (let i = 0; i < steps; i++) {
    point = resolve(world, point.x + dx / steps, point.y + dy / steps);
  }
  return point;
}
