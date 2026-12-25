// Rims that follow the token's own art (Marshal 0.19.0, Table Dock 0.16.0 carries the same file). The review pages light a
// token by laying a tinted, additive copy of its picture over it or just behind it; their tokens are opaque discs, so that
// reads as a rim. Real tokens are mostly top-down art on a transparent ground, where the same copy shows as a flat tinted
// shape through the gaps. On the canvas a light copy of a real token is drawn instead from an outline of the art: its
// alpha grown a few pixels, softened, minus the art itself, so only a glow round the edge shows and the inside of the art
// (and the middle of any hole in it) stays clear. Worked out on the CPU, at a small size, and kept for
// the next cast (rimTake): reading the picture back from the graphics card costs 10 to 80 ms.

/** The outline's working size (the longer side, in pixels), how far it grows past the art and how soft it is. */
export const RIM = Object.freeze({ size: 128, radius: 5, soft: 3 });

const maxPass = (src, dst, W, H, r, horizontal) => {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let m = 0;
    for (let d = -r; d <= r; d++) {
      const xx = horizontal ? x + d : x, yy = horizontal ? y : y + d;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const v = src[yy * W + xx]; if (v > m) m = v;
    }
    dst[y * W + x] = m;
  }
};
const boxPass = (src, dst, W, H, r, horizontal) => {
  const n = 2 * r + 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let d = -r; d <= r; d++) {
      const xx = horizontal ? x + d : x, yy = horizontal ? y : y + d;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      s += src[yy * W + xx];
    }
    dst[y * W + x] = s / n;
  }
};

/**
 * Pure. alpha: the art's alpha, w*h values 0-255, row by row. Returns { alpha, width, height, pad }: the outline's alpha
 * (0-255) on a canvas grown by pad on every side, zero wherever the art is solid and in the middle of any wide hole.
 */
export function outlineAlpha(alpha, w, h, r = RIM.radius, soft = RIM.soft) {
  const pad = r + soft, W = w + 2 * pad, H = h + 2 * pad, N = W * H;
  const art = new Float32Array(N), a = new Float32Array(N), b = new Float32Array(N);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) art[(y + pad) * W + x + pad] = (alpha[y * w + x] ?? 0) / 255;
  maxPass(art, a, W, H, r, true); maxPass(a, b, W, H, r, false);
  if (soft > 0) { boxPass(b, a, W, H, soft, true); boxPass(a, b, W, H, soft, false); }
  const out = new Uint8ClampedArray(N);
  for (let i = 0; i < N; i++) out[i] = Math.round(255 * Math.max(0, b[i] - art[i]));
  return { alpha: out, width: W, height: H, pad };
}

/**
 * 0.42.1: the picture's pixels at w x h straight from the loaded image, or null when it is not a plain still one (a video, a
 * picture packed in a sheet, one the browser will not let us read). Asking the graphics card for them made the whole
 * screen wait for it, about 30 ms a token as a fight began.
 */
export function pixelsOf(tex, w, h) {
  const base = tex?.baseTexture, src = base?.resource?.source, f = tex?.frame;
  const still = [globalThis.HTMLImageElement, globalThis.ImageBitmap, globalThis.HTMLCanvasElement].some((K) => K && src instanceof K);
  if (!still || !f || tex.trim || tex.rotate || tex.orig && (tex.orig.width !== f.width || tex.orig.height !== f.height)) return null;
  try {
    const c = document.createElement("canvas"), r = base.resolution || 1; c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high";
    g.drawImage(src, f.x * r, f.y * r, f.width * r, f.height * r, 0, 0, w, h);
    return g.getImageData(0, 0, w, h).data;
  } catch { return null; }
}

/**
 * The outline of a token's picture as a texture the looks can use in place of the picture: same logical size plus the
 * glow's margin, so a copy scaled like the token lines up with it. Nothing (an empty texture) when it cannot be worked out,
 * never the solid picture.
 */
export function rimTexture(tex) {
  const R = globalThis.canvas?.app?.renderer, P = globalThis.PIXI;
  const tw = Number(tex?.width) || 0, th = Number(tex?.height) || 0;
  if (!R?.extract?.pixels || !P?.RenderTexture?.create || !tw || !th || typeof document === "undefined") return P?.Texture?.EMPTY ?? null;
  let rt = null, spr = null;
  try {
    const f = Math.min(1, RIM.size / Math.max(tw, th)), w = Math.max(1, Math.round(tw * f)), h = Math.max(1, Math.round(th * f));
    let px = pixelsOf(tex, w, h);
    if (!px) {
      rt = P.RenderTexture.create({ width: w, height: h, resolution: 1 });
      spr = new P.Sprite(tex); spr.width = w; spr.height = h;
      R.render(spr, { renderTexture: rt, clear: true });
      px = R.extract.pixels(rt);
    }
    const al = new Uint8ClampedArray(w * h);
    for (let i = 0; i < w * h; i++) al[i] = px[i * 4 + 3];
    const o = outlineAlpha(al, w, h);
    const c = document.createElement("canvas"); c.width = o.width; c.height = o.height;
    const g = c.getContext("2d"), img = g.createImageData(o.width, o.height);
    for (let i = 0; i < o.alpha.length; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = o.alpha[i]; }
    g.putImageData(img, 0, 0);
    // resolution f: the small canvas stands for the picture at full size, so the copy keeps the token's scale.
    return P.Texture.from(c, { resolution: f });
  } catch (err) {
    console.warn("rim | outline failed, drawing no rim:", err);
    return P.Texture.EMPTY;
  } finally {
    try { spr?.destroy(); rt?.destroy(true); } catch { /* gone */ }
  }
}

/** Outlines kept between casts: a token's picture -> { rim, used: how many scenes show it now }. The oldest idle ones go first. */
const kept = new Map(), KEEP = 48;
/** The outline of a picture for one scene; give it back with rimGive when the scene ends. make: rimTexture (tests pass their own). */
export function rimTake(tex, make = rimTexture) {
  let e = kept.get(tex);
  if (e?.rim?.baseTexture?.destroyed || e?.rim?.destroyed) { kept.delete(tex); e = null; }
  if (e) kept.delete(tex);
  else {
    const rim = make(tex);
    if (!rim || rim === globalThis.PIXI?.Texture?.EMPTY) return rim;   // it could not be worked out now: tried again next time
    e = { rim, used: 0 };
  }
  e.used++; kept.set(tex, e);   // at the end: the last one used goes last
  for (const [k, o] of kept) { if (kept.size <= KEEP) break; if (!o.used) { kept.delete(k); o.rim.destroy(true); } }
  return e.rim;
}
export function rimGive(tex) { const e = kept.get(tex); if (e?.used) e.used--; }
export const rimsKept = () => kept.size;
