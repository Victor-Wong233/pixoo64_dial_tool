import {
  createElement,
  ChevronLeft,
  PencilLine,
  CheckCheck,
  Undo2,
  Redo2,
  Search,
  PanelsTopLeft,
  Download,
  MonitorPlay,
  Settings2,
  House,
  LayoutGrid,
  FolderClosed,
  CloudUpload,
  MonitorSmartphone,
  ChevronRight,
  Import,
  Plus,
  ArrowUpRight,
  Radio,
  ArrowRight,
  FolderOpen,
  Layers,
  ArrowUp,
  ArrowDown,
  Group,
  Copy,
  Trash2,
  Minus,
  Grid3x3,
  Magnet,
  Maximize,
  X,
  SlidersHorizontal,
  Square,
  Keyboard,
  PanelRight,
  PanelLeftClose,
  PanelRightClose,
  Save,
  FileArchive,
  FileCode,
  Image,
  Info,
  Play,
  RefreshCw,
  Repeat,
  Clipboard,
  Monitor,
  Sun,
  Moon,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  MousePointer2,
  Hand,
  Pencil,
  Eraser,
  Pipette,
  PaintBucket,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  Ungroup,
  Clock3,
  Type,
  Cloud,
  Ellipsis,
} from "lucide";
import { word } from "../i18n/studio.js";
const icons = {
  ChevronLeft,
  PencilLine,
  CheckCheck,
  Undo2,
  Redo2,
  Search,
  PanelsTopLeft,
  Download,
  MonitorPlay,
  Settings2,
  House,
  LayoutGrid,
  FolderClosed,
  CloudUpload,
  MonitorSmartphone,
  ChevronRight,
  Import,
  Plus,
  ArrowUpRight,
  Radio,
  ArrowRight,
  FolderOpen,
  Layers,
  ArrowUp,
  ArrowDown,
  Group,
  Copy,
  Trash2,
  Minus,
  Grid3x3,
  Magnet,
  Maximize,
  X,
  SlidersHorizontal,
  Square,
  Keyboard,
  PanelRight,
  PanelLeftClose,
  PanelRightClose,
  Save,
  FileArchive,
  FileCode,
  Image,
  Info,
  Play,
  RefreshCw,
  Repeat,
  Clipboard,
  Monitor,
  Sun,
  Moon,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  MousePointer2,
  Hand,
  Pencil,
  Eraser,
  Pipette,
  PaintBucket,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  Ungroup,
  Clock3,
  Type,
  Cloud,
  Ellipsis,
};
export function icon(name) {
  const svg = createElement(icons[name]);
  svg.setAttribute("aria-hidden", "true");
  return svg;
}
export function node(tag, cls, label) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (label !== undefined) e.textContent = label;
  return e;
}
export function tip(btn, label) {
  btn.title = label;
  btn.setAttribute("aria-label", label);
  return btn;
}
export function tool(name, label, action) {
  const b = node("button", "icon-button");
  b.type = "button";
  tip(b, label);
  b.append(icon(name));
  b.addEventListener("click", action);
  return b;
}
export function translateShell() {
  for (const e of document.querySelectorAll("[data-word]")) {
    if (e instanceof HTMLInputElement) {
      e.placeholder = word(e.dataset.word);
      tip(e, e.placeholder);
    } else e.textContent = word(e.dataset.word);
  }
  for (const e of document.querySelectorAll("[data-icon]")) {
    e.querySelector(":scope>svg")?.remove();
    e.prepend(icon(e.dataset.icon));
  }
  for (const e of document.querySelectorAll("[data-tip]")) tip(e, word(e.dataset.tip));
}

// A deterministic 480 × 100 pixel panorama for the start page.
export function skyline(canvas) {
  const c = canvas.getContext("2d"),
    w = canvas.width,
    h = canvas.height;
  const sky = c.createLinearGradient(0, 0, 0, h);
  ["#211642", "#503898", "#cf75c0", "#ffa88e", "#ffd088"].forEach((col, i) => sky.addColorStop(i / 4, col));
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  let seed = 326;
  const rand = (n) => {
    seed = (seed * 16807) % 2147483647;
    return Math.floor((n * seed) / 2147483647);
  };
  function box(x, y, a, b, color) {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), a, b);
  }
  for (let i = 0; i < 125; i++) {
    const x = rand(w),
      y = rand(54);
    box(x, y, 1, 1, "#fffe");
    if (i % 13 === 0) {
      box(x - 1, y, 3, 1, "#fffb");
      box(x, y - 1, 1, 3, "#fffb");
    }
  }
  for (let y = -18; y <= 18; y++) {
    const d = Math.round(Math.sqrt(324 - y * y));
    if (y > 6 && y % 4 === 0) continue;
    box(357 - d, 46 + y, 2 * d + 1, 1, y < 2 ? "#fff9c7" : "#ffd59b");
  }
  for (let j = 0; j < 20; j++) {
    const x = rand(w),
      y = 32 + rand(34);
    for (let i = 0; i < 3; i++) box(x + rand(12), y - i, rand(28) + 4, 1, "#ffe1d958");
  }
  for (let k = 0; k < 3; k++) {
    for (let x = 0; x < w; x += 2) {
      const y = 59 + k * 7 + Math.sin(x / 14 + k * 3) * 4 + Math.cos(x / 28 + 1) * 6 + rand(3);
      box(x, y, 2, 50, ["#a35f9e", "#713e8d", "#50337a"][k]);
    }
  }
  box(0, 79, w, 24, "#513677");
  for (let i = 0; i < 710; i++) box(rand(w), 79 + rand(22), rand(10) + 1, 1, i % 2 ? "#b467b5" : "#382963");
  for (let i = 0; i < 60; i++)
    box(340 + rand(33), 79 + rand(22), rand(9) + 1, 1, i % 3 ? "#ffc980" : "#ffeed8");
  for (let k = 0; k < 2; k++) {
    for (let x = 0; x < w; x += 8 + rand(5)) {
      if (Math.abs(x - 356) < 31 + rand(9) + k * 18) continue;
      const width = 9 + rand(8),
        y = 38 + rand(33) + k * 17,
        col = k ? "#1c163d" : "#3c2667";
      box(x, y, width, 68, col);
      box(x + 3, y - 3, 5, 3, col);
      if (rand(3) === 0) {
        box(x + 3, y - 11, 1, 11, col);
        box(x + 3, y - 11, 1, 1, "#ffba90");
      }
      for (let u = x + 2; u < x + width - 1; u += 3)
        for (let v = y + 3; v < h; v += 4)
          if (rand(3) === 1) box(u, v, 2, 2, ["#ffcf9c", "#ec93ba", "#977eee"][rand(3)]);
    }
  }
  for (let i = 0; i < 4; i++) {
    const x = 318 + rand(25),
      y = 18 + rand(12);
    box(x, y, 1, 1, "#281947");
    box(x + 1, y + 1, 2, 1, "#281947");
    box(x + 3, y, 1, 1, "#281947");
  }
}
