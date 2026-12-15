import { makeItem, newConfig } from "../editor/pixooConfig.js";
import { encodePixooImage } from "../editor/pixooImage.js";

export const scenes = [
  "Sunset FM",
  "Northern Lights",
  "Midnight City",
  "Cabin",
  "Coastline",
  "Orbit",
  "Sakura",
];
export function sceneDesign(id) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  art(canvas, id);
  const rgba = canvas.getContext("2d").getImageData(0, 0, 64, 64).data;
  const rgb = new Uint8Array(64 * 64 * 3);
  for (let j = 0; j < rgb.length; j++) rgb[j] = rgba[j + Math.floor(j / 3)];
  const blob = new Blob([encodePixooImage([{ rgb, delay: 100 }])], { type: "application/octet-stream" });
  const config = newConfig(20001);
  config.ItemList = [makeItem({ y: 7, h: 12, font: 90, front: "#fffdf1", back: palettes[id][7] })];
  return { name: scenes[id], background: { name: scenes[id] + ".bin", blob, native: true }, config, parts: {} };
}
const palettes = [
  ["#49265f", "#b44575", "#ff7964", "#ffb75c", "#fff5a3", "#b24958", "#682653", "#251738", "#ffb358"],
  ["#081f39", "#135272", "#24a29e", "#9ef9d9", "#cbfdec", "#297483", "#0b4757", "#062331", "#82ffdc"],
  ["#120f42", "#3a2375", "#793cb1", "#fa72b9", "#ffc3e8", "#53348a", "#30185b", "#110e35", "#33effb"],
  ["#153549", "#28726c", "#7dc77a", "#ffdb80", "#ffe991", "#568242", "#205244", "#0b3231", "#ffdd72"],
  ["#174794", "#248eda", "#65ccf4", "#fbf6cd", "#fffbd6", "#2686c6", "#12518f", "#132852", "#b0f7ff"],
  ["#120c31", "#282260", "#53459c", "#b586ea", "#ffe9b2", "#6352b1", "#403474", "#171337", "#f695dc"],
  ["#7c306c", "#c25d8c", "#fc90af", "#ffd7bf", "#fff8de", "#b05585", "#783361", "#361c45", "#ffb4cf"],
];
function art(canvas, id) {
  const c = canvas.getContext("2d"),
    p = palettes[id] || palettes[0];
  function rect(x, y, w, h, col) {
    c.fillStyle = col;
    c.fillRect(Math.round(x), Math.round(y), w, h);
  }
  function circle(x, y, r, col) {
    for (let y0 = -r; y0 <= r; y0++) {
      let d = Math.round(Math.sqrt(r * r - y0 * y0));
      rect(x - d, y + y0, d * 2 + 1, 1, col);
    }
  }
  let seed = id + 611;
  function rnd() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  rect(0, 0, 64, 64, "#11141b");
  {
    const g = c.createLinearGradient(0, 0, 0, 44);
    [0, 1, 2, 3].forEach((k) => g.addColorStop(k / 3, p[k]));
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 34; i++) {
      const sx = rnd() * 64,
        sy = rnd() * 30;
      if (sx < 11 || sx > 52 || sy < 5 || sy > 21) rect(sx, sy, 1, 1, "#fff9");
    }
    if (id === 1) {
      for (let x = 0; x < 64; x++) {
        let a = 27 + Math.sin(x * 0.17) * 4;
        rect(x, a - 12, 1, 12, "#58efb533");
        rect(x, a - 2, 1, 2, "#74ffd586");
      }
    }
    circle(id === 0 ? 34 : 45, id === 5 ? 32 : 35, id === 0 ? 10 : 8, p[4]);
    if (id === 5) {
      for (let x = 29; x < 63; x++) rect(x, 44 - x * 0.28, 2, 2, p[8]);
    } else for (let j = 0; j < 10; j++) rect(rnd() * 60, 24 + rnd() * 14, Math.ceil(rnd() * 12), 1, "#fff6");
    for (let k = 0; k < 2; k++)
      for (let x = 0; x < 64; x++) {
        let y = 39 + k * 4 + Math.sin(x * 0.19 + id + k * 2) * 3 + rnd() * 1.8;
        if (id === 1 || id === 3) y -= Math.max(0, 10 - Math.abs(x - 12 - k * 8));
        rect(x, y, 1, 64, p[k + 5]);
      }
    if (id === 0 || id === 4 || id === 1) {
      rect(0, 44, 64, 20, p[6]);
      for (let i = 0; i < 100; i++) rect(rnd() * 64, 44 + rnd() * 20, Math.ceil(4 * rnd()), 1, p[5]);
      for (let j = 0; j < 19; j++)
        rect((id === 0 ? 34 : 45) - rnd() * 7, j + 44, Math.ceil(rnd() * 10), 1, j % 3 ? p[8] : p[4]);
    }
    if (id === 2 || id === 0) {
      for (let x = 0; x < 64; x += 5) {
        if (id === 0 && x >= 15 && x < 50) continue;
        let h = Math.floor(10 + rnd() * 17);
        rect(x, 64 - h, 5, h, p[7]);
        rect(x + 2, 62 - h, 1, 2, p[7]);
        for (let j = 66 - h; j < 64; j += 3)
          for (let i = 1; i < 5; i += 2) if (rnd() < 0.48) rect(x + i, j, 1, 2, rnd() < 0.5 ? p[8] : p[4]);
      }
      if (id === 2) {
        rect(40, 28, 2, 22, p[7]);
        rect(39, 35, 4, 4, p[8]);
        rect(41, 25, 1, 2, p[4]);
      }
    }
    if (id === 3 || id === 1 || id === 6) {
      for (let x = 0; x < 64; x += 3) {
        if (x > 18 && x < 48) continue;
        let h = Math.floor(10 + rnd() * 18);
        for (let i = 0; i < h; i++) {
          let w = Math.floor(i * 0.17);
          rect(x - w, 64 - h + i, 1 + w * 2, 1, p[7]);
        }
        if (id === 6) {
          circle(x, 64 - h, 5, p[5]);
          circle(x - 1, 62 - h, 4, p[8]);
        }
      }
      if (id === 3) {
        rect(23, 48, 19, 13, p[7]);
        for (let i = 0; i < 12; i++) rect(32 - i, 38 + i, 1 + i * 2, 1, p[6]);
        rect(27, 50, 4, 5, p[8]);
        rect(34, 50, 4, 5, p[8]);
        rect(36, 38, 3, 6, p[7]);
      }
    }
    if (id === 4) {
      for (let j = 0; j < 14; j++) rect(21 - j * 0.55, 33 + j, 1 + Math.floor(j * 0.55), 1, "#fff9e8");
      rect(14, 48, 15, 2, p[7]);
      rect(16, 50, 11, 1, p[7]);
    }
    for (let x = 0; x < 64; x++) rect(x, Math.min(63, 61 + Math.sin(x * 0.2) * 2 - rnd() * 2), 1, 9, p[7]);
  }
}
