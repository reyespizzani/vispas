export const FONT = 'ui-rounded, "SF Pro Rounded", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';

export const COLORS = {
  night: "#0F172A",
  cream: "#F6EDDD",
  mustard: "#E0A53B",
  terracotta: "#C2553D",
  wine: "#7A2E3A",
  live: "#E5383B",
  voice: "#22B07D",
};

const cache = new Map();

/** Mezcla un color hacia negro (`amount` < 0) o blanco (`amount` > 0). */
export function shade(hex, amount) {
  const id = hex + amount;
  let result = cache.get(id);
  if (!result) {
    const target = amount < 0 ? 0 : 255;
    const k = Math.abs(amount);
    const channel = (i) => {
      const value = parseInt(hex.slice(i, i + 2), 16);
      return Math.round(value + (target - value) * k);
    };
    result = `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
    cache.set(id, result);
  }
  return result;
}

export function roundRect(ctx, x, y, w, h, radius, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function ellipse(ctx, x, y, rx, ry, fill) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}
