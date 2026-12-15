import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { getBytes } from "../editor/pixooPackage.js";
import { readConfig, encodeItem } from "../editor/pixooConfig.js";
import { decodePixooImage } from "../editor/pixooImage.js";

// The editable source never travels over the device / cloud path.
export function outputDesign(row, types) {
  const items = row.config.ItemList.filter((i) => !i.hidden).map((i) => {
    const { hidden, locked, group, ...native } = i;
    return native;
  });
  const slots = new Set(items.map((i) => types.get(i.type)?.slot).filter(Number.isInteger));
  const parts = Object.fromEntries(Object.entries(row.parts || {}).filter(([slot]) => slots.has(+slot)));
  const config = { ...row.config, ItemList: items };
  if (row.bgHidden) config.DeviceImageUrl = "";
  return {
    name: row.name,
    config,
    parts,
    background: row.bgHidden ? null : row.background,
    appPreview: row.appPreview,
    uploads: row.uploads,
  };
}

const limit = 96 * 1024 * 1024;
function check(value) {
  if (!value) throw new Error("Invalid PIXOO64 Studio project");
}
const infoKeys = ["info", "itemId", "previewText", "group"];
function metadata(item) {
  const fields = { locked: Boolean(item.locked), hidden: Boolean(item.hidden) };
  for (const k of infoKeys) if (typeof item[k] === "string") fields[k] = item[k].slice(0, 2048);
  return fields;
}
export async function saveProject(row) {
  const entries = {};
  const assets = {};
  const add = async (key, asset) => {
    if (!asset) return;
    const data = await getBytes(asset);
    entries["assets/" + key] = data;
    assets[key] = {
      name: asset.name || key,
      native: Boolean(asset.file || asset.native),
      mime: asset.blob?.type,
    };
  };
  await add("background", row.background);
  await add("cover", row.appPreview);
  for (const [slot, asset] of Object.entries(row.parts || {})) await add("part-" + slot, asset);
  for (const [key, asset] of Object.entries(row.originals || {})) await add("original-" + key, asset);
  const layers = row.config.ItemList.map(metadata);
  const config = { ...row.config, ItemList: row.config.ItemList.map(encodeItem) };
  entries["studio.json"] = strToU8(
    JSON.stringify({
      version: 1,
      product: "PIXOO64 Studio",
      name: row.name,
      config,
      layers,
      assets,
      bgHidden: !!row.bgHidden,
      bgLocked: !!row.bgLocked,
    }),
  );
  if (Object.values(entries).reduce((n, a) => n + a.length, 0) > limit) throw new Error("Project > 96 MiB");
  const result = zipSync(entries, { level: 1 });
  check(result.length <= limit);
  return result;
}

export function openProject(bytes) {
  check(bytes.length <= limit);
  let size = 0;
  const files = unzipSync(bytes, {
    filter({ name, originalSize }) {
      if (!/^(studio\.json|assets\/(cover|(original-)?(background|part-\d{1,3})))$/.test(name)) return false;
      size += originalSize;
      check(size <= limit);
      return true;
    },
  });
  check(files["studio.json"]);
  const source = JSON.parse(strFromU8(files["studio.json"]));
  check(source.product === "PIXOO64 Studio" && source.version === 1 && typeof source.name === "string");
  const config = readConfig(source.config);
  check(config.ItemList.length <= 4096 && source.layers?.length === config.ItemList.length);
  config.ItemList.forEach((item, i) => Object.assign(item, metadata(source.layers[i])));
  const row = {
    name: source.name.slice(0, 128),
    config,
    parts: {},
    originals: {},
    bgLocked: !!source.bgLocked,
    bgHidden: !!source.bgHidden,
  };
  for (const [key, desc] of Object.entries(source.assets)) {
    const bin = files["assets/" + key];
    check(bin && typeof desc.name === "string");
    if (key === "cover") check(/^image\/(png|jpeg|gif|webp)$/.test(desc.mime));
    else decodePixooImage(bin);
    const asset = {
      name: desc.name,
      native: !!desc.native,
      blob: new Blob([bin], {
        type: key === "cover" ? desc.mime : "application/octet-stream",
      }),
    };
    if (key.startsWith("original-")) row.originals[key.slice(9)] = asset;
    else if (key === "background") row.background = asset;
    else if (key === "cover") row.appPreview = asset;
    else row.parts[key.slice(5)] = asset;
  }
  return row;
}

export function bounds(items) {
  const x = Math.min(...items.map((i) => i.x)),
    y = Math.min(...items.map((i) => i.y));
  return {
    x,
    y,
    w: Math.max(...items.map((i) => i.x + i.w)) - x,
    h: Math.max(...items.map((i) => i.y + i.h)) - y,
  };
}
export function arrange(items, action) {
  if (!items.length) return;
  const axis = action[0],
    dim = axis === "x" ? "w" : "h";
  const box = items.length > 1 ? bounds(items) : { x: 0, y: 0, w: 64, h: 64 };
  if (action.endsWith("spread")) {
    if (items.length < 3) return;
    const sorted = [...items].sort((a, b) => a[axis] - b[axis]);
    const gap = (box[dim] - items.reduce((n, i) => n + i[dim], 0)) / (items.length - 1);
    let at = box[axis];
    for (const item of sorted) {
      item[axis] = Math.round(at);
      at += gap + item[dim];
    }
    return;
  }
  const factor = { start: 0, mid: 0.5, end: 1 }[action.slice(1)];
  for (const item of items) item[axis] = Math.round(box[axis] + (box[dim] - item[dim]) * factor);
}

export function snapDelta(box, other, axis, delta) {
  const dim = axis === "x" ? "w" : "h";
  const edges = (i) => [i[axis], i[axis] + i[dim], i[axis] + Math.round(i[dim] / 2)];
  const targets = [0, 32, 64, ...other.flatMap(edges)];
  let best = 2,
    guide = null;
  for (const start of edges(box))
    for (const t of targets) {
      const diff = t - start - delta;
      if (Math.abs(diff) < Math.abs(best)) {
        best = diff;
        guide = t;
      }
    }
  return { delta: guide == null ? delta : delta + best, guide };
}

export function constrainMove(items, dx, dy) {
  // Clamp a selection as a unit. Clamping each layer separately distorts the layout at the display edge.
  for (const i of items) {
    dx = Math.max(Math.min(0, 1 - i.w - i.x), Math.min(dx, Math.max(0, 63 - i.x)));
    dy = Math.max(Math.min(0, 1 - i.h - i.y), Math.min(dy, Math.max(0, 63 - i.y)));
  }
  return { dx, dy };
}

export function paintLine(put, a, b) {
  const n = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), 1);
  for (let i = 0; i <= n; i++)
    put(Math.round(a.x + ((b.x - a.x) * i) / n), Math.round(a.y + ((b.y - a.y) * i) / n));
}
export function flood(rgb, width, height, x, y, color) {
  const todo = [y * 64 + x],
    old = rgb.slice(todo[0] * 3, todo[0] * 3 + 3);
  if (old.every((v, i) => v === color[i])) return;
  while (todo.length) {
    const pos = todo.pop(),
      off = pos * 3;
    if (!old.every((v, i) => v === rgb[off + i])) continue;
    rgb.set(color, off);
    if (pos % 64 > 0) todo.push(pos - 1);
    if ((pos % 64) + 1 < width) todo.push(pos + 1);
    if (pos >= 64) todo.push(pos - 64);
    if (pos + 64 < 64 * height) todo.push(pos + 64);
  }
}
