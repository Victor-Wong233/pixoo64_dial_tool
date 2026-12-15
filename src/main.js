import "./studio/studio.css";
import "./studio/fields.css";
import { icon, tool, node, tip, translateShell } from "./studio/ui.js";
import { word } from "./i18n/studio.js";
import { createLibrary } from "./studio/library.js";
import {
  outputDesign,
  saveProject,
  openProject,
  bounds,
  arrange,
  snapDelta,
  constrainMove,
  paintLine,
  flood,
} from "./studio/project.js";
import { version as editorVersion } from "../package.json";
import { setupUpdates } from "./updateUi.js";
import {
  BUNDLED_STARTER_WATCHFACE_ID,
  getLastActiveId,
  initializeWatchfacesStore,
  listWatchfaces,
  newWatchfaceId,
  setLastActiveId,
  upsert,
} from "./editor/localWatchfacesStore.js";
import { fetchFirmware, loadLocalAsset } from "./editor/pixooAssets.js";
import {
  FIRST_LOCAL_CLOCK_ID,
  MAX_CLOCK_ID,
  SCREEN_SIZE,
  makeItem,
  newConfig,
  readExternalRequest,
  readUserMessage,
  setExternalRequest,
  setUserMessage,
  writeConfig,
} from "./editor/pixooConfig.js";
import { decodePixooImage, encodePixooImage } from "./editor/pixooImage.js";
import { imageFrameRule, imageMinimumSize } from "./editor/pixooImageRules.js";
import { createPreviewLoader, previewScene } from "./editor/pixooPreview.js";
import { transformItem } from "./editor/pixooTransform.js";
import { getBytes, jsonBytes, makeArchive, openDesignFiles } from "./editor/pixooPackage.js";
import { createOnlineUi } from "./editor/pixooOnlineUi.js";
import { renderPixooRequestHelp } from "./editor/pixooRequestHelp.js";
import {
  getLanguage,
  getLocaleCode,
  LANGUAGE_OPTIONS,
  lookup,
  resolveInitialLanguage,
  setLanguage,
  t,
} from "./i18n/index.js";
import { editorLabels } from "./i18n/editor.js";
import { displayNamesEn } from "./i18n/astro.js";

const el = (id) => document.getElementById(id);
const canvas = el("watchface-canvas");
const stage = el("preview-stage");
const surface = el("preview-surface");
const selectionBox = el("item-selection");
let twelveHour = localStorage.getItem("pixoo64-hours") === "12";
const button = (label, action, className = "btn-ghost") => {
  const node = document.createElement("button");
  node.type = "button";
  node.className = className;
  node.textContent = label;
  node.addEventListener("click", protect(action));
  return node;
};

let catalog;
let types = new Map();
let loadScene;
let design;
let library;
let selection = -1;
let prepared = null;
let generation = 0;

let previewStart = performance.now();
let drag;
let previewUrl = "";
let devices = [];
const selectedDevice = () => devices.find((record) => record.ip === el("select-lan-device").value);
const online = createOnlineUi({
  el,
  t,
  selectedDevice,
  activeDesign: () => design,
  types: () => types,
  localClockIds: () => listWatchfaces().map((row) => row.config.ClockId),
  save: async (row) => {
    if (row === design) {
      renderWorkspace();
      await persist(false);
    } else await upsert(structuredClone(row));
  },
  updateLibrary: renderLibrary,
  status,
  snapshot: async (row) => snapshot(row, await loadScene(row)),
  showMissingAssets: (indices) => {
    const items = indices.map((index) => {
      const item = design.config.ItemList[index];
      return "#" + index + " " + (item.info || displayName(item.type));
    });
    selectItem(indices[0]);
    status(t("pixoo.missingElementFiles", { items: items.join(" · ") }), true);
    el("item-image-file")?.focus();
  },
  selectOnline: async (device, id, onlyIfCurrent) => {
    const token = el("lan-token").value.trim();
    const result = await window.pixoo64.selectClock(device.ip, device.hardware, token, id, onlyIfCurrent);
    if (!onlyIfCurrent) {
      status(result.confirmed ? t("lan.success.setClockSelectId", { id }) : t("lan.dialog.title") + " · " + id);
    }
  },
});

const isEditing = () => document.body.dataset.screen === "edit";
const renderHome = () => library?.render();
function renderLibrary() {
  renderHome();
  deviceState();
}
let toastTimer;
function status(message, error = false) {
  const output = el("workspace-status");
  clearTimeout(toastTimer);
  if (message)
    toastTimer = setTimeout(
      () => {
        output.hidden = true;
      },
      error ? 9000 : 3400,
    );
  output.hidden = !message;
  output.textContent = message;
  output.classList.toggle("workspace-error", error);
}

function protect(action) {
  return async (...args) => {
    try {
      await action(...args);
    } catch (error) {
      status(error.message || String(error), true);
    }
  };
}

function renderDeviceList() {
  const select = el("select-lan-device");
  const active = select.value;
  select.replaceChildren(new Option(t("pixoo.selectDevice"), ""));
  for (const device of devices) {
    select.add(new Option(device.name + " · " + device.hardware + " · " + device.ip, device.ip));
  }
  select.add(new Option(t("pixoo.manualDevice"), "__settings__"));
  select.value = devices.some((device) => device.ip === active) ? active : "";
}

const renderUpdates = setupUpdates(el, getLocaleCode);

function applyLanguage() {
  document.documentElement.lang = getLocaleCode();
  for (const [id, key] of Object.entries(editorLabels)) {
    const label = el(id);
    if (label && !label.dataset.word && !label.dataset.tip) label.textContent = t(key);
  }
  translateShell();
  document.title = "Pixoo64 Studio";
  el("about-version-line").textContent = "Pixoo64 Studio · " + editorVersion;
  el("txt-request-url").placeholder = "https://example.com/watchface.json · localrequest";
  el("select-lang").value = getLanguage();
  renderDeviceList();
  el("preview-hours").replaceChildren(new Option("24 h", "24"), new Option("12 h", "12"));
  el("preview-hours").value = twelveHour ? "12" : "24";
  renderUpdates();
  renderTools();
  renderLibrary();
  renderWorkspace();
}
const starterNames = new Set([
  "PIXOO64 入门表盘",
  "PIXOO64 Starter",
  ...LANGUAGE_OPTIONS.map(({ locale }) => "PIXOO64 · " + lookup(locale, "pixoo.starter")),
]);

function designName(row) {
  if (row.id === BUNDLED_STARTER_WATCHFACE_ID && starterNames.has(row.name))
    return "PIXOO64 · " + t("pixoo.starter");
  return row.name;
}

function displayName(type) {
  const meta = types.get(type);
  if (!meta) return t("ui.sec.items") + " #" + type;
  const label = getLocaleCode().startsWith("zh")
    ? meta.label
    : displayNamesEn[type] || meta.name.replace(/_/g, " ").toLowerCase();
  return label + " (" + type + ")";
}

function clockIdForNewDesign() {
  const ids = new Set(listWatchfaces().map((row) => row.config.ClockId));
  let id = FIRST_LOCAL_CLOCK_ID;
  while (ids.has(id)) id++;
  return id;
}

let zoomFit = true,
  pan = { x: 0, y: 0 };
let selected = new Set();
let toolName = "select",
  ink = "#ff7766",
  stroke = null,
  hand = null,
  spaceDown = false;
let history = [],
  cursor = -1;
let live,
  sending = false;
const prefs = { merge: false, left: true, right: true, grid: false, snap: true };
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem("pixoo-studio-layout") || "{}"));
} catch {}
const items = () => design?.config.ItemList || [];
const members = () => [...selected].map((i) => items()[i]).filter(Boolean);
const movable = () => members().filter((i) => !i.locked && !i.hidden);
const pressed = (id, flag) => el(id).setAttribute("aria-pressed", String(!!flag));
const focusMode = () => document.body.classList.contains("focused");
const previewing = () => document.body.classList.contains("previewing");
function applyLayout() {
  const layout = el("main-layout"),
    layers = el("layer-panel");
  if (prefs.merge) el("merged").append(layers);
  else layout.prepend(layers);
  layout.classList.toggle("merged-layout", prefs.merge);
  layout.classList.toggle("no-left", !prefs.left);
  layout.classList.toggle("no-right", !prefs.right);
  pressed("combined", prefs.merge);
  pressed("collapse-left", prefs.left);
  pressed("collapse-right", prefs.right);
  pressed("snap", prefs.snap);
  pressed("grid", prefs.grid);
  pressed("immersive", focusMode());
  pressed("focus", focusMode());
  el("grid-lines").hidden = !prefs.grid;
  localStorage.setItem("pixoo-studio-layout", JSON.stringify(prefs));
  applySize();
}
function applySize() {
  const range = el("input-zoom");
  if (zoomFit) {
    const area = Math.min(stage.clientWidth - 58, stage.clientHeight - 48);
    range.value = String(Math.max(100, Math.floor(area / 16) * 25));
    pan = { x: 0, y: 0 };
  }
  const size = (64 * Number(range.value)) / 100;
  el("txt-zoom").textContent = range.value + "%";
  canvas.style.width = canvas.style.height = size + "px";
  surface.style.transform = "translate(" + pan.x + "px," + pan.y + "px)";
}
function drawCanvas() {
  if (!isEditing() || !design) return;
  previewScene(
    canvas,
    design,
    stroke?.scene || prepared,
    new Date(),
    performance.now() - previewStart,
    !getLocaleCode().startsWith("zh"),
    twelveHour,
  );
  el("actual-size").getContext("2d").drawImage(canvas, 0, 0);
}
function positionBox(box, item) {
  const pct = (v) => (v / 64) * 100 + "%";
  Object.assign(box.style, { left: pct(item.x), top: pct(item.y), width: pct(item.w), height: pct(item.h) });
}
function redraw() {
  drawCanvas();
  const active = movable();
  selectionBox.hidden = !active.length || !["select", "hand"].includes(toolName);
  const outlines = el("outlines");
  outlines.replaceChildren();
  if (selectionBox.hidden) return;
  positionBox(selectionBox, bounds(active));
  selectionBox.classList.toggle("multi", active.length > 1);
  if (active.length > 1)
    for (const item of active) {
      const box = node("div", "outline");
      positionBox(box, item);
      outlines.append(box);
    }
}
async function prepare() {
  if (!design || !loadScene) return;
  const token = ++generation;
  const scene = await loadScene(design);
  if (token !== generation) return;
  prepared = scene;
  if (scene.errors.length) {
    status([...new Set(scene.errors)].join(", "), true);
  }
  refreshAssetPreviews();
  redraw();
}

async function addDesign(value, name, keepClockId = false) {
  const config = structuredClone(value?.config || newConfig(clockIdForNewDesign()));
  if (!keepClockId) config.ClockId = clockIdForNewDesign();
  const next = {
    ...value,
    uploads: {},
    id: newWatchfaceId(),
    name,
    config,
    updatedAt: Date.now(),
    thumbnail: "",
  };
  await upsert(next);
  await showDesign(structuredClone(next));
  await persist(false);
}
function askName(title, initial) {
  const dialog = el("local-save-named-dialog");
  const input = el("local-save-named-input");
  el("local-save-named-title").textContent = title;
  el("local-save-named-body").hidden = true;
  el("local-save-named-later").hidden = true;
  el("local-save-named-cancel").hidden = false;
  input.value = initial || "";
  dialog.showModal();
  input.select();
  return new Promise((resolve) => {
    let value = "";
    const submit = () => {
      if (!input.value.trim()) {
        input.focus();
        return;
      }
      value = input.value.trim();
      dialog.close();
    };
    const close = () => dialog.close();
    const keydown = (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        submit();
      }
    };
    el("local-save-named-submit").addEventListener("click", submit);
    el("local-save-named-cancel").addEventListener("click", close);
    input.addEventListener("keydown", keydown);
    dialog.addEventListener(
      "close",
      () => {
        el("local-save-named-submit").removeEventListener("click", submit);
        el("local-save-named-cancel").removeEventListener("click", close);
        input.removeEventListener("keydown", keydown);
        resolve(value);
      },
      { once: true },
    );
  });
}

function snapshot(row = design, scene = prepared) {
  const copy = document.createElement("canvas");
  copy.width = copy.height = SCREEN_SIZE;
  previewScene(
    copy,
    row,
    scene,
    new Date(),
    performance.now() - previewStart,
    !getLocaleCode().startsWith("zh"),
    twelveHour,
  );
  return copy;
}

function historyButtons() {
  el("undo").disabled = cursor < 1;
  el("redo").disabled = cursor >= history.length - 1;
}
function record() {
  history.splice(cursor + 1);
  history.push(structuredClone(design));
  if (history.length > 60) history.shift();
  cursor = history.length - 1;
  historyButtons();
}
async function persist(edit = true) {
  if (!design) return;
  const target = design;
  target.updatedAt = Date.now();
  if (edit) record();
  online.designChanged();
  if (prepared) {
    target.thumbnail = snapshot().toDataURL("image/png");
    if (!target.appPreview?.blob) refreshAppPreview(target.thumbnail);
  }
  el("saved").hidden = true;
  await upsert(structuredClone(target));
  if (target === design) {
    el("saved").hidden = false;
    el("saved").title = word("saved");
    deviceState();
  }
  renderHome();
}
async function travel(n) {
  if (!history[cursor + n] || stroke || drag) return;
  const previous = design;
  cursor += n;
  design = structuredClone(history[cursor]);
  design.uploads = previous.uploads;
  if (
    previous.uploads &&
    Object.values(previous.uploads).some((entry) => entry.clockId === previous.config.ClockId)
  )
    design.config.ClockId = previous.config.ClockId;
  selected.clear();
  selection = -1;
  toolName = "select";
  prepared = null;
  renderWorkspace();
  renderTools();
  historyButtons();
  await prepare();
  await persist(false);
}
async function showDesign(row, publish = false) {
  stopLive();
  closeMenu();
  status("");
  design = row;
  document.body.dataset.screen = "edit";
  selection = row.config.ItemList.findIndex((i) => !i.hidden);
  selected = new Set(selection < 0 ? [] : [selection]);
  toolName = "select";
  history = [];
  cursor = -1;
  record();
  prepared = null;
  previewStart = performance.now();
  zoomFit = true;
  setLastActiveId(row.id);
  renderWorkspace();
  renderTools();
  applyLayout();
  redraw();
  await prepare();
  if (design !== row) return;
  deviceState();
  if (publish) showMenu("publish-pop", el("publish-menu"));
}
function goHome() {
  stopLive();
  closeMenu();
  status("");
  generation++;
  document.body.classList.remove("focused", "previewing");
  document.body.dataset.screen = "home";
  design = null;
  prepared = null;
  selection = -1;
  selected.clear();
  history = [];
  drag = stroke = hand = null;
  library.route();
  el("feed-title").focus({ preventScroll: true });
}

function choose(index, extend = false, single = false) {
  if (!extend) selected.clear();
  if (index >= 0) {
    const group = items()[index].group;
    const remove = extend && selected.has(index);
    items().forEach((item, i) => {
      if (i === index || (!single && group && group === item.group)) {
        if (remove) selected.delete(i);
        else selected.add(i);
      }
    });
  }
  selection = selected.has(index) ? index : ([...selected].at(-1) ?? -1);
}
function selectItem(index, extend, single) {
  choose(index, extend, single);
  toolName = "select";
  renderTools();
  renderItemList();
  renderItemEditor();
  redraw();
}
async function commit(reload = true) {
  if (reload) {
    prepared = null;
    await prepare();
  }
  renderWorkspace();
  redraw();
  await persist();
}
function renderItemList() {
  const list = el("item-list");
  list.replaceChildren();
  const all = items();
  el("txt-item-count").textContent = String(all.length);
  if (!design) return;
  for (let index = all.length - 1; index >= -1; index--) {
    const isBg = index === -1,
      item = all[index],
      row = node("li");
    row.classList.toggle("active", isBg ? selection < 0 : selected.has(index));
    const locked = isBg ? design.bgLocked : item.locked;
    const hidden = isBg ? design.bgHidden : item.hidden;
    const glyph = isBg
      ? "Image"
      : item.group
        ? "Group"
        : types.get(item.type)?.kind === "image"
          ? "Image"
          : item.type < 6
            ? "Clock3"
            : "Type";
    const name = isBg ? word("background") : item.info || displayName(item.type).replace(/ *\(\d+\)$/, "");
    const select = tool(glyph, name, (e) => selectItem(index, e.shiftKey || e.ctrlKey || e.metaKey, e.altKey));
    select.className = "layer-name";
    select.append(node("span", "", name));
    row.classList.toggle("dimmed", !!hidden);
    const toggle = (key) =>
      protect(async () => {
        if (isBg) design[key === "hidden" ? "bgHidden" : "bgLocked"] = !(key === "hidden" ? hidden : locked);
        else item[key] = !item[key];
        toolName = "select";
        renderTools();
        await commit(false);
      });
    row.append(
      select,
      tool(locked ? "Lock" : "LockOpen", word(locked ? "unlock" : "lock"), toggle("locked")),
      tool(hidden ? "EyeOff" : "Eye", word(hidden ? "show" : "hide"), toggle("hidden")),
    );
    list.append(row);
  }
  const none = !selected.size || members().some((i) => i.locked);
  el("btn-del-item").disabled = none;
  el("btn-dup-item").disabled = !selected.size;
  el("btn-item-up").disabled = none || Math.max(...selected) >= all.length - 1;
  el("btn-item-down").disabled = none || Math.min(...selected) <= 0;
  const grouped = members().some((i) => i.group);
  el("group").disabled = none || (!grouped && selected.size < 2);
  tip(el("group"), word(grouped ? "ungroup" : "group")).replaceChildren(icon(grouped ? "Ungroup" : "Group"));
  el("arrange").hidden = none || !movable().length;
  for (const b of el("arrange").children)
    b.disabled = b.dataset.align.endsWith("spread") && movable().length < 3;
}
function cloneLayers(list) {
  const groups = new Map();
  const { dx, dy } = constrainMove(list, 1, 1);
  return list.map((item) => {
    const key = item.group;
    if (key && !groups.has(key)) groups.set(key, newWatchfaceId());
    return { ...item, x: item.x + dx, y: item.y + dy, locked: false, group: groups.get(key) };
  });
}
async function layerCommand(op) {
  if (!design) return;
  const all = items(),
    list = members();
  if (op === "add") {
    all.push(makeItem({ x: 10, y: 10, w: 44, h: 10, font: 42, back: "#222244" }));
    choose(all.length - 1);
  } else if (op === "dup" && list.length) {
    const copies = cloneLayers(all.filter((i) => list.includes(i)));
    selection = all.length;
    all.push(...copies);
    selected = new Set(copies.map((_, k) => selection + k));
  } else {
    if (!list.length || list.some((i) => i.locked)) return;
    if (op === "delete") {
      design.config.ItemList = all.filter((i) => !list.includes(i));
      choose(Math.min(selection, items().length - 1));
    } else if (op === "group") {
      const group = list.some((i) => i.group) ? undefined : newWatchfaceId();
      list.forEach((i) => {
        i.group = group;
      });
    } else {
      const delta = op === "up" ? 1 : -1;
      const anchor = all[selection];
      for (const i of [...selected].sort((a, b) => delta * (b - a))) {
        const other = i + delta;
        if (all[other] && !list.includes(all[other])) [all[i], all[other]] = [all[other], all[i]];
      }
      selected = new Set(list.map((i) => all.indexOf(i)));
      selection = all.indexOf(anchor);
    }
  }
  toolName = "select";
  renderTools();
  await commit();
}
const toolKeys = {
  select: ["MousePointer2", "V"],
  hand: ["Hand", "H"],
  brush: ["Pencil", "B"],
  erase: ["Eraser", "E"],
  sample: ["Pipette", "I"],
  fill: ["PaintBucket", "G"],
};
function paintTarget() {
  if (!prepared || !design) return null;
  const item = items()[selection];
  if (item) {
    const slot = types.get(item.type)?.slot,
      part = prepared.parts[selection];
    if (
      slot == null ||
      !part ||
      item.hidden ||
      item.locked ||
      part.frames.length !== 1 ||
      item.w < 1 ||
      item.h < 1 ||
      item.w > 64 ||
      item.h > 64
    )
      return null;
    if (items().some((i) => i.locked && types.get(i.type)?.slot === slot)) return null;
    return {
      slot,
      asset: design.parts[slot],
      frame: part.frames[0],
      native: part.native,
      key: "part-" + slot,
      x: item.x,
      y: item.y,
      w: item.w,
      h: item.h,
    };
  }
  if (
    design.bgLocked ||
    design.bgHidden ||
    prepared.background?.length > 1 ||
    (design.background && !prepared.background?.length)
  )
    return null;
  return {
    key: "background",
    asset: design.background,
    frame: prepared.background?.[0],
    x: 0,
    y: 0,
    w: 64,
    h: 64,
  };
}
function setTool(next) {
  if (!["select", "hand"].includes(next) && !paintTarget()) {
    const before = selection,
      prior = new Set(selected);
    if (selection >= 0 && types.get(items()[selection].type)?.kind !== "image") choose(-1);
    if (!paintTarget()) {
      selection = before;
      selected = prior;
      status(word("static"), true);
      return;
    }
  }
  toolName = next;
  renderTools();
  renderItemList();
  renderItemEditor();
  redraw();
}
function paintPanel() {
  const options = el("paint-options");
  options.replaceChildren();
  options.hidden = ["select", "hand"].includes(toolName);
  if (options.hidden) return;
  const color = node("input");
  color.type = "color";
  color.value = ink;
  color.oninput = () => {
    ink = color.value;
    el("ink").value = ink;
    el("brush-color").textContent = ink.toUpperCase();
  };
  const label = node("label", "row");
  const code = node("span", "", ink.toUpperCase());
  code.id = "brush-color";
  label.append(color, code);
  options.append(label);
  const palette = node("div", "row palette");
  for (const hex of ["#ffffff", "#ffb960", "#ff656d", "#e675ff", "#8274ff", "#73d5ff", "#54f6b5", "#000000"]) {
    const b = button(
      "",
      () => {
        ink = hex;
        el("ink").value = ink;
        paintPanel();
      },
      "swatch",
    );
    tip(b, hex);
    b.style.backgroundColor = hex;
    palette.append(b);
  }
  options.append(palette);
  const target = paintTarget();
  if (!target) return;
  if (target.slot != null) {
    options.append(node("div", "hint", "#000000 = " + word("erase")));
    if (items().filter((i) => types.get(i.type)?.slot === target.slot).length > 1)
      options.append(node("div", "notice", word("shared")));
  }
  if (design.originals?.[target.key])
    options.append(
      button(word("restore"), async () => {
        const original = design.originals[target.key];
        if (target.slot == null) design.background = original;
        else design.parts[target.slot] = original;
        delete design.originals[target.key];
        await commit();
      }),
    );
}
function renderTools() {
  const bar = el("tools");
  bar.replaceChildren();
  surface.dataset.tool = toolName;
  for (const [name, [glyph, key]] of Object.entries(toolKeys)) {
    const b = tool(glyph, word(name) + "  ·  " + key, () => setTool(name));
    b.dataset.tool = name;
    b.setAttribute("aria-pressed", String(toolName === name));
    bar.append(b);
  }
  const mobileColor = node("input");
  mobileColor.type = "color";
  mobileColor.value = ink;
  mobileColor.id = "ink";
  tip(mobileColor, word("brush"));
  mobileColor.oninput = () => {
    ink = mobileColor.value;
    paintPanel();
  };
  bar.append(mobileColor);
  const align = el("arrange");
  align.replaceChildren();
  for (const [id, ico, label] of [
    ["xstart", "AlignStartVertical", "←"],
    ["xmid", "AlignCenterVertical", "↔"],
    ["xend", "AlignEndVertical", "→"],
    ["ystart", "AlignStartHorizontal", "↑"],
    ["ymid", "AlignCenterHorizontal", "↕"],
    ["yend", "AlignEndHorizontal", "↓"],
    ["xspread", "AlignHorizontalDistributeCenter", "X ⇹"],
    ["yspread", "AlignVerticalDistributeCenter", "Y ⇳"],
  ]) {
    const b = tool(
      ico,
      t("editor.align") + " " + label,
      protect(async () => {
        arrange(movable(), id);
        await commit(false);
      }),
    );
    b.dataset.align = id;
    align.append(b);
  }
  el("active-tool").textContent = word(toolName) + "  ·  " + toolKeys[toolName][1];
  const shortcuts = el("keys-pop");
  shortcuts.replaceChildren(node("strong", "", word("keys")));
  for (const [name, key] of [
    ...Object.entries(toolKeys).map(([n, [, k]]) => [n, k]),
    ["undo", "Ctrl / ⌘ Z"],
    ["redo", "⇧ Ctrl / ⌘ Z"],
    ["group", "Ctrl / ⌘ G"],
    ["copy", "Ctrl / ⌘ D"],
    ["focus", "Tab"],
    ["fit", "0"],
    ["source", "Ctrl / ⌘ S"],
  ]) {
    const line = node("div", "row", word(name));
    line.append(node("kbd", "", key));
    shortcuts.append(line);
  }
  paintPanel();
}
async function changeItem(item, key, value, reload) {
  if (design?.config.ItemList[selection] !== item) return;
  const minimum = imageMinimumSize(key === "type" ? value : item.type);
  if (minimum && key === "type") {
    item.w = Math.max(item.w, minimum.width);
    item.h = Math.max(item.h, minimum.height);
  }
  item[key] = value;
  if (key === "info") renderItemList();
  if (reload) {
    renderItemList();
    renderItemEditor();
  }
  if (reload) {
    refreshRequestFields();
    await prepare();
  }
  await persist();
  redraw();
}

function renderItemEditor() {
  const editor = el("item-editor");
  editor.replaceChildren();
  const layer = items()[selection];
  el("assets").hidden = selection >= 0;
  el("input-bg-file").disabled = !!design?.bgLocked;
  el("btn-clear-bg").disabled = !!design?.bgLocked || !design?.background;
  editor.inert = !!layer?.locked;
  paintPanel();
  if (!layer) return;
  const item = layer;
  const type = types.get(item.type);
  function field(key, label, options) {
    const row = el("tpl-editor-field").content.firstElementChild.cloneNode(true);
    row.querySelector(".k").textContent = label.replace(
      /\s*[（(](item_id|info|alig|align|sep|color_1|font|w|h)[)）]$/i,
      "",
    );
    let input = row.querySelector("input");
    if (options.values) {
      const select = document.createElement("select");
      for (const [value, name] of options.values) select.add(new Option(name, value));
      if (!Array.from(select.options).some((entry) => entry.value === String(item[key]))) {
        select.add(new Option(String(item[key]), item[key]));
      }
      input.replaceWith(select);
      input = select;
    } else {
      input.type = options.type || "text";
      if (options.type === "number") {
        input.min = Math.min(options.min, item[key]);
        input.max = Math.max(options.max, item[key]);
        input.step = 1;
      }
    }
    input.value = item[key] ?? "";
    input.dataset.key = key;
    row.classList.toggle("full", Boolean(options.full));
    input.addEventListener(
      "change",
      protect(async () => {
        if (!input.checkValidity() || (options.numeric && input.value === "")) {
          input.reportValidity();
          input.value = item[key];
          return;
        }
        if (
          key === "address" &&
          (/[,\x00-\x20]/.test(input.value.trim()) || new TextEncoder().encode(input.value.trim()).length > 51)
        ) {
          input.value = item[key];
          throw new Error(t("pixoo.invalidAddress"));
        }
        await changeItem(
          item,
          key,
          options.numeric ? Number(input.value) : input.value.trim(),
          Boolean(options.reload),
        );
      }),
    );
    if (options.type === "color") {
      const picker = document.createElement("div");
      picker.className = "color-palette-editor";
      const top = document.createElement("div");
      top.className = "color-picker-row";
      const hex = document.createElement("span");
      hex.className = "color-hex-value";
      const palette = document.createElement("div");
      palette.className = "color-swatch-list";
      const colors = [
        "#ffffff",
        "#000000",
        "#ff0000",
        "#00ff00",
        "#0000ff",
        "#ffff00",
        "#ff00ff",
        "#00ffff",
        "#ff8c00",
        "#8a2be2",
        "#00bcd4",
        "#8fd2ff",
        "#90ee90",
        "#ffd700",
        "#ffa7c4",
        "#7f8c8d",
        "#2c3e50",
        "#e74c3c",
      ];
      for (const value of colors) {
        const swatch = button(
          "",
          () => {
            input.value = value;
            input.dispatchEvent(new Event("input"));
            input.dispatchEvent(new Event("change"));
          },
          "color-swatch-btn",
        );
        swatch.title = value.toUpperCase();
        swatch.setAttribute("aria-label", swatch.title);
        swatch.style.backgroundColor = value;
        palette.append(swatch);
      }
      const update = () => {
        hex.textContent = input.value.toUpperCase();
        for (const swatch of palette.children)
          swatch.classList.toggle("active", swatch.title === hex.textContent);
      };
      input.classList.add("color-picker");
      input.addEventListener("input", update);
      input.replaceWith(picker);
      top.append(input, hex);
      picker.append(top, palette);
      update();
    } else if (options.slider) {
      const box = document.createElement("div");
      box.className = "sep-control-editor";
      const slider = document.createElement("input");
      slider.type = "range";
      slider.className = "sep-control-slider";
      slider.min = input.min;
      slider.max = input.max;
      slider.step = input.step;
      slider.value = input.value;
      slider.setAttribute("aria-label", label);
      slider.addEventListener("input", () => {
        input.value = slider.value;
      });
      slider.addEventListener("change", () => input.dispatchEvent(new Event("change")));
      input.addEventListener("input", () => {
        slider.value = input.value;
      });
      input.replaceWith(box);
      box.append(input, slider);
    }
    editor.append(row);
    return input;
  }

  const typeGroups = [
    ["clock", t("disp.cat.timeDate")],
    ["weather", t("disp.cat.weather")],
    ["network", t("disp.cat.appNet")],
    ["image", t("disp.cat.image")],
    ["text", t("disp.cat.text")],
  ];
  function groupFor({ name, kind }) {
    if (
      /^(WEATHER|TOMMOROW|AFTER_TOM|THREE_DAY|FOUR_DAY|TODAY|TEMP|WIND|VISIBILITY|NOISE_HUMI|SUNRISE|SUNSET|TIDAL)/.test(
        name,
      )
    )
      return "weather";
    if (/^(APP_|NET|RSS_|STOCK_|SPOTIFY_|DIVOOM_USER)/.test(name)) return "network";
    if (
      /^(CHINA_|SINGLE_WORLD_TIME|FIVE_MIN_|AM_PM_)|(?:^|_)(SECOND|MIN|HOUR|MONTH|MON|MDAY|DAY|WEEK|YEAR)(?:_|$)/.test(
        name,
      ) &&
      name !== "DAY_NIGHT_FLAG"
    )
      return "clock";
    return kind === "image" ? "image" : "text";
  }
  const choices = catalog.types.filter((meta) => meta.implemented);
  const sections = typeGroups.map(([value, name]) => ({
    value,
    name,
    types: choices.filter((meta) => groupFor(meta) === value),
  }));
  const withCount = (name, count) => name + " (" + count + ")";
  const picker = document.createElement("div");
  picker.className = "disp-picker-row editor-field full";
  const group = document.createElement("select");
  group.className = "disp-picker-category";
  group.add(new Option(withCount(t("pixoo.allItems"), choices.length), "all"));
  for (const { value, name, types } of sections) {
    if (types.length) group.add(new Option(withCount(name, types.length), value));
  }
  const display = document.createElement("select");
  display.id = "item-display-type";
  display.dataset.key = "type";
  display.className = "disp-picker-item";
  function listTypes() {
    group.title = group.selectedOptions[0]?.textContent || "";
    display.replaceChildren();
    const all = group.value === "all";
    for (const section of sections) {
      if (!section.types.length || (!all && section.value !== group.value)) continue;
      const options = section.types.map(({ id }) => new Option(displayName(id), id));
      if (all) {
        const optgroup = document.createElement("optgroup");
        optgroup.label = section.name;
        optgroup.append(...options);
        display.append(optgroup);
      } else {
        display.append(...options);
      }
    }
    if (all && !type?.implemented) {
      display.prepend(new Option(displayName(item.type) + " · " + t("disp.cat.currentValue"), item.type));
    }
    if (Array.from(display.options).some(({ value }) => value === String(item.type))) {
      display.value = item.type;
    } else {
      const placeholder = new Option(t("editor.dispPickItem"), "", true, true);
      placeholder.disabled = true;
      display.prepend(placeholder);
      display.value = "";
    }
    display.title = display.selectedOptions[0]?.textContent || "";
  }
  group.addEventListener("change", listTypes);
  display.addEventListener(
    "change",
    protect(() => {
      if (display.value !== "") return changeItem(item, "type", Number(display.value), true);
    }),
  );
  listTypes();
  for (const [select, title] of [
    [group, t("editor.dispPickCategory")],
    [display, t("help.element") + " (type)"],
  ]) {
    const label = el("tpl-editor-field").content.firstElementChild.cloneNode(true);
    label.querySelector(".k").textContent = title.replace(/\s*[（(]type[)）]$/i, "");
    label.querySelector("input").replaceWith(select);
    picker.append(label);
  }
  editor.append(picker);
  const num = (key, label, min, max) => field(key, label, { type: "number", min, max, numeric: true });
  num("x", "X", -63, 63);
  num("y", "Y", -63, 63);
  num("w", t("editor.w"), 0, 64);
  num("h", t("editor.h"), 0, 64);
  const image = type?.kind === "image";
  if (!image) {
    const fontInput = field("font", t("editor.font"), {
      values: catalog.fonts.map((font) => [
        font.id,
        "#" +
          font.id +
          " · " +
          font.width +
          "×" +
          font.height +
          " · " +
          (font.type ? t("pixoo.image") : t("pixoo.matrix")) +
          (font.asset ? "" : " · " + t("font.pending.reasonFileMissing")),
      ]),
      full: true,
      numeric: true,
      reload: true,
    });
    const font = catalog.fonts.find((entry) => entry.id === item.font);
    const charset = document.createElement("span");
    charset.id = "item-font-charset";
    charset.className = "font-charset";
    if (font?.type === 1 && font.charset) {
      const characters = font.charset.slice(0, font.glyphCount);
      charset.textContent =
        (font.asset ? t("pixoo.charset") : t("pixoo.configureCharset")) +
        " · " +
        Array.from(characters, (char) => (char === " " ? "␠" : char)).join(" ");
    } else if (font?.type === 0 && font.glyphCount) {
      const end = (font.glyphCount - 1).toString(16).toUpperCase().padStart(4, "0");
      charset.textContent = t("pixoo.fontRange", { range: "U+0000–U+" + end });
    } else {
      charset.textContent = t("font.select.noMeta");
    }
    const fontLabel = fontInput.previousElementSibling;
    fontLabel.id = "item-font-label";
    fontInput.setAttribute("aria-labelledby", fontLabel.id);
    fontInput.setAttribute("aria-describedby", charset.id);
    fontInput.after(charset);
    const text = field("previewText", t("editor.previewText"), { full: true });
    text.placeholder = t("pixoo.previewTextHint");
  }
  if (item.type >= 118 && item.type <= 123) {
    const hint = document.createElement("div");
    hint.className = "editor-field full asset-frame-rule";
    hint.textContent = t("pixoo.legacyRequest");
    editor.append(hint);
  }
  if (!image) {
    field("align", t("editor.align").replace("(alig)", "(align)"), {
      values: [
        [4, t("editor.align.left")],
        [5, t("editor.align.right")],
        [3, t("editor.align.center")],
        [0, t("pixoo.scroll")],
        [1, t("pixoo.singleLine")],
        [2, t("pixoo.multiline")],
        [6, t("pixoo.calendar")],
      ],
      numeric: true,
    });
    field("sep", t("editor.sep"), { type: "number", min: -16, max: 64, numeric: true, slider: true });
    field("front", t("editor.color1").replace(/\s*\(color_1\)/, ""), { type: "color" });
    field("back", t("pixoo.shadow"), { type: "color" });
  }
  if (type?.kind === "image" || item.imageId || item.address) {
    num("imageId", "ImageId", 0, 2147483647);
    field("address", t("pixoo.imageAddress"), { full: true });
    if (type?.kind === "image" && type.slot === undefined) {
      const rule = renderFrameHint(item.type);
      if (rule) editor.append(rule);
    }
  }
  if ([49, 56].includes(item.type)) {
    const row = document.createElement("label");
    row.className = "editor-field full";
    const label = document.createElement("span");
    label.className = "k";
    label.textContent = t("disp.cat.text");
    const text = document.createElement("textarea");
    text.value = readUserMessage(design.config);
    text.rows = 2;
    text.addEventListener(
      "change",
      protect(async () => {
        if (new TextEncoder().encode(text.value).length > 240) {
          text.value = readUserMessage(design.config);
          throw new Error(t("disp.cat.text") + " · 240 UTF-8 bytes (max)");
        }
        setUserMessage(design.config, text.value);
        redraw();
        await persist();
      }),
    );
    row.append(label, text);
    editor.append(row);
  }
  if (type?.slot !== undefined) renderPartPicker(editor, item.type, type.slot);
  field("itemId", t("editor.itemId"), { full: true });
  field("info", t("editor.info"), { full: true });
}

function renderFrameHint(type, asset) {
  const rule = imageFrameRule(type);
  const minimum = imageMinimumSize(type);
  if (!rule && !minimum) return null;
  const hint = document.createElement("div");
  hint.className = "editor-field full asset-frame-rule";
  if (minimum) {
    const size = minimum.width + "×" + minimum.height;
    hint.textContent = t("pixoo.minImageSize", { size });
    return hint;
  }
  const order = rule.orderKey ? t(rule.orderKey) : "AM, PM";
  hint.textContent =
    t("editor.asset.ruleMultiple", { n: rule.multiple }) + " " + t("pixoo.frameOrder", { order });
  if (type === 68) {
    hint.textContent += " " + t("pixoo.shortSeconds");
  }
  if (asset) {
    const count = document.createElement("span");
    hint.append(count);
    void getBytes(asset)
      .then((bytes) => {
        const frames = decodePixooImage(bytes).frames.length;
        count.textContent = t("editor.asset.frameCount", { count: frames });
        if (frames % rule.multiple) {
          count.textContent +=
            " · " + t("editor.asset.validationFail", { rule: rule.multiple, actual: frames });
          count.className = "asset-frame-warning";
        }
      })
      .catch(() => {
        count.textContent = t("editor.asset.frameUnknown");
      });
  }
  return hint;
}

function renderPartPicker(editor, type, slot) {
  const box = document.createElement("div");
  box.className = "editor-field full asset-file-editor";
  const head = document.createElement("div");
  head.className = "asset-file-head";
  const title = document.createElement("span");
  title.className = "k";
  title.textContent = t("pixoo.image") + " · " + displayName(design.config.ItemList[selection].type);
  const asset = design.parts?.[slot];
  const sharedLock = items().some((i) => i.locked && types.get(i.type)?.slot === slot);
  const clear = button(t("editor.asset.clear"), async () => {
    delete design.parts[slot];
    if (design.originals) delete design.originals["part-" + slot];
    renderItemEditor();
    await prepare();
    await persist();
  });
  clear.disabled = !asset || sharedLock;
  head.append(title, clear);
  const hint = document.createElement("div");
  hint.className = "asset-pick-hint";
  hint.textContent = t("pixoo.assetFormats");
  const file = document.createElement("input");
  file.type = "file";
  file.accept = "image/*,.bin";
  file.id = "item-image-file";
  file.disabled = sharedLock;
  file.setAttribute("aria-label", hint.textContent);
  file.addEventListener(
    "change",
    protect(async () => {
      const selected = file.files[0];
      const target = design;
      if (!selected) return;
      const blob = await loadLocalAsset(selected);
      if (design !== target || items().some((i) => i.locked && types.get(i.type)?.slot === slot)) return;
      target.parts ||= {};
      if (target.originals) delete target.originals["part-" + slot];
      target.parts[slot] = { blob, name: selected.name, native: /\.bin$/i.test(selected.name) };
      renderItemEditor();
      await prepare();
      await persist();
    }),
  );
  function info(label, value) {
    const card = document.createElement("div");
    card.className = "asset-info-box";
    const caption = document.createElement("div");
    caption.className = "asset-info-title";
    caption.textContent = label;
    const body = document.createElement("div");
    body.className = "asset-info-body";
    body.textContent = value;
    card.append(caption, body);
    return card;
  }
  const grid = document.createElement("div");
  grid.className = "asset-info-grid";
  grid.append(
    info(t("editor.asset.fileInfoTitle"), asset?.name || t("editor.asset.empty")),
    info(t("editor.asset.ruleInfoTitle"), "BIN · " + slot),
  );
  box.append(head, hint, file);
  const frameHint = renderFrameHint(type, asset);
  if (frameHint) box.append(frameHint);
  box.append(grid);
  editor.append(box);
}

function refreshAssetPreviews() {
  const bg = el("bg-resource-preview");
  const frame = prepared?.background?.[0];
  if (frame) bg.src = frame.bitmap.toDataURL("image/png");
  else bg.removeAttribute("src");
  bg.hidden = !frame;
  refreshAppPreview();
}

function refreshAppPreview(automatic = design && prepared ? snapshot().toDataURL("image/png") : "") {
  const app = el("app-resource-preview");
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  const blob = design?.appPreview?.blob;
  previewUrl = blob ? URL.createObjectURL(blob) : "";
  const source = previewUrl || automatic;
  if (source) app.src = source;
  else app.removeAttribute("src");
  app.hidden = !source;
}

function refreshRequestFields() {
  const config = design?.config;
  const request = config ? readExternalRequest(config) : null;
  const url = el("txt-request-url");
  const time = el("txt-request-time");
  url.value = request?.url || "";
  time.value = request?.time || "";
  url.disabled = !config;
  time.disabled = !config || request.url === "localrequest";
}

function renderWorkspace() {
  online.buttons();
  refreshRequestFields();
  const config = design?.config;
  el("txt-clock-title").textContent = config ? designName(design) : "–";
  el("txt-clock-id").textContent = config?.ClockId || "–";
  el("clock-id-input").value = config?.ClockId || "";
  el("txt-bg-source-path").value = design?.background?.name || "";
  el("txt-app-preview-source-path").value = design?.appPreview?.name || "";
  el("txt-desc-user").value = config?.DescCn || config?.DescEn || "";
  for (const id of [
    "btn-export-cfg",
    "btn-export-package",
    "btn-preview-png",
    "clock-id-input",
    "input-bg-file",
    "input-app-preview-file",
    "txt-desc-user",
  ])
    el(id).disabled = !config;
  el("btn-clear-bg").disabled = !design?.background;
  el("btn-clear-app-preview").disabled = !design?.appPreview;
  refreshAssetPreviews();
  renderItemList();
  renderItemEditor();
  applySize();
}

async function changeAsset(property, input) {
  const file = input.files[0];
  input.value = "";
  const target = design;
  if (!file || !target) return;
  let blob;
  if (property === "background") blob = await loadLocalAsset(file);
  else {
    if (!/^image\/(?:png|jpe?g|webp|gif)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
      throw new Error(t("ui.label.appPreviewFile") + " · PNG / JPG / WebP / GIF ≤ 20 MiB");
    }
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    blob = file;
  }
  if (design !== target || (property === "background" && design.bgLocked)) return;
  design[property] = { blob, name: file.name };
  if (property === "background" && design.originals) delete design.originals.background;
  if (property === "background") design.config.DeviceImageUrl = "";
  renderWorkspace();
  await prepare();
  await persist();
}

function download(name, data, mime) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime }));
  const link = document.createElement("a");
  link.download = name;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function pointer(e) {
  const box = canvas.getBoundingClientRect();
  return { x: ((e.clientX - box.left) * 64) / box.width, y: ((e.clientY - box.top) * 64) / box.height };
}
function beginStroke(pos) {
  const dest = paintTarget();
  if (!dest) {
    status(word("static"), true);
    return;
  }
  const { w, h, x, y } = dest;
  if (pos.x < x || pos.y < y || pos.x >= x + w || pos.y >= y + h) return;
  const sheet = node("canvas");
  sheet.width = sheet.height = 64;
  const c = sheet.getContext("2d");
  c.imageSmoothingEnabled = false;
  const image = dest.frame?.bitmap;
  if (image) {
    if (dest.native && image.width >= w && image.height >= h) c.drawImage(image, 0, 0);
    else c.drawImage(image, 0, 0, w, h);
  }
  const pixels = c.getImageData(0, 0, 64, 64),
    rgb = new Uint8Array(12288);
  for (let i = 0; i < rgb.length; i++) rgb[i] = pixels.data[i + Math.floor(i / 3)];
  const frame = { bitmap: sheet, delay: 100 };
  const scene = { ...prepared, parts: [...prepared.parts] };
  if (dest.slot == null) scene.background = [frame];
  else scene.parts[selection] = { native: true, frames: [frame] };
  stroke = { dest, scene, sheet, rgb, pixels, owner: design };
  paint(pos);
}
function paint(pos) {
  const { dest, sheet, rgb, pixels, last } = stroke;
  const b = { x: Math.floor(pos.x - dest.x), y: Math.floor(pos.y - dest.y) };
  if (b.x < 0 || b.y < 0 || b.x >= dest.w || b.y >= dest.h) {
    stroke.last = null;
    return;
  }
  if (toolName === "sample") {
    const at = (b.y * 64 + b.x) * 3;
    ink = "#" + Array.from(rgb.slice(at, at + 3), (v) => v.toString(16).padStart(2, "0")).join("");
    stroke = null;
    setTool("brush");
    return;
  }
  const color = (toolName === "erase" ? "#000000" : ink)
    .slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16));
  if (toolName === "fill") {
    if (last) return;
    flood(rgb, dest.w, dest.h, b.x, b.y, color);
  } else paintLine((x, y) => rgb.set(color, (y * 64 + x) * 3), last || b, b);
  stroke.last = b;
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    pixels.data[j] = rgb[i];
    pixels.data[j + 1] = rgb[i + 1];
    pixels.data[j + 2] = rgb[i + 2];
    pixels.data[j + 3] = dest.slot != null && !rgb[i] && !rgb[i + 1] && !rgb[i + 2] ? 0 : 255;
  }
  sheet.getContext("2d").putImageData(pixels, 0, 0);
  drawCanvas();
}
async function finishStroke() {
  const { dest, rgb, owner } = stroke;
  stroke = null;
  if (owner !== design) return;
  const asset = {
    name: dest.key + ".bin",
    native: true,
    blob: new Blob([encodePixooImage([{ rgb, delay: 100 }])], { type: "application/octet-stream" }),
  };
  if (dest.asset) {
    design.originals ||= {};
    design.originals[dest.key] ??= dest.asset;
  }
  if (dest.slot == null) {
    design.background = asset;
    design.config.DeviceImageUrl = "";
  } else design.parts[dest.slot] = asset;
  await commit();
}
function zoom(step) {
  zoomFit = false;
  const range = el("input-zoom");
  range.value = String(+range.value + step);
  applySize();
}
function bindPointers() {
  for (const direction of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
    const handle = node("span");
    handle.dataset.handle = direction;
    handle.style.cursor = direction + "-resize";
    selectionBox.append(handle);
  }
  stage.addEventListener(
    "wheel",
    (e) => {
      if (previewing()) return;
      e.preventDefault();
      zoom(e.deltaY > 0 ? -50 : 50);
    },
    { passive: false },
  );
  stage.addEventListener("pointerdown", (e) => {
    if (!design || previewing() || drag || stroke || hand || e.button === 2) return;
    if (toolName === "hand" || spaceDown || e.button === 1) {
      zoomFit = false;
      hand = { x: e.clientX - pan.x, y: e.clientY - pan.y };
      stage.setPointerCapture(e.pointerId);
      return;
    }
    if (!surface.contains(e.target)) return;
    const origin = pointer(e);
    stage.setPointerCapture(e.pointerId);
    if (toolName !== "select") {
      beginStroke(origin);
      return;
    }
    const extend = e.shiftKey || e.ctrlKey || e.metaKey;
    if (!selectionBox.contains(e.target) || extend || e.altKey) {
      const found = items().findLastIndex(
        (i) =>
          !i.hidden &&
          !i.locked &&
          origin.x >= i.x &&
          origin.x < i.x + i.w &&
          origin.y >= i.y &&
          origin.y < i.y + i.h,
      );
      selectItem(found, extend, e.altKey);
      if (extend) return;
    }
    const group = movable();
    if (!group.length || members().some((i) => i.locked)) return;
    drag = {
      origin,
      group,
      box: bounds(group),
      starts: group.map((i) => ({ ...i })),
      handle: e.target.dataset.handle,
    };
  });
  stage.addEventListener("pointermove", (e) => {
    if (hand) {
      pan = { x: e.clientX - hand.x, y: e.clientY - hand.y };
      applySize();
      return;
    }
    const pos = pointer(e);
    if (stroke) {
      paint(pos);
      return;
    }
    if (!drag) return;
    const { group, starts, box, origin, handle } = drag;
    let dx = Math.round(pos.x - origin.x),
      dy = Math.round(pos.y - origin.y);
    if (!handle && prefs.snap && !e.altKey && (dx || dy)) {
      const others = items().filter((i) => !group.includes(i) && !i.hidden);
      const x = snapDelta(box, others, "x", dx),
        y = snapDelta(box, others, "y", dy);
      if (dx) dx = x.delta;
      if (dy) dy = y.delta;
      for (const [axis, guide] of [
        ["x", x.guide],
        ["y", y.guide],
      ]) {
        const line = el("guide-" + axis);
        line.hidden = guide == null;
        line.style[axis === "x" ? "left" : "top"] = (guide / 64) * 100 + "%";
      }
    }
    if (!handle && group.length > 1) ({ dx, dy } = constrainMove(starts, dx, dy));
    group.forEach((item, i) => Object.assign(item, transformItem(starts[i], handle, dx, dy)));
    const current = items()[selection];
    for (const key of ["x", "y", "w", "h"]) {
      const field = el("item-editor").querySelector('[data-key="' + key + '"]');
      if (field) field.value = current[key];
    }
    redraw();
  });
  const end = protect(async () => {
    hand = null;
    if (stroke) {
      await finishStroke();
      return;
    }
    if (!drag) return;
    const { group, starts } = drag;
    drag = null;
    el("guide-x").hidden = el("guide-y").hidden = true;
    if (group.some((item, i) => ["x", "y", "w", "h"].some((k) => item[k] !== starts[i][k]))) await persist();
  });
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) stage.addEventListener(ev, end);
}
function bindKeyboard() {
  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") spaceDown = false;
  });
  window.addEventListener("blur", () => {
    spaceDown = false;
  });
  document.addEventListener(
    "keydown",
    protect(async (e) => {
      if (e.isComposing || document.querySelector("dialog[open]") || el("main-layout").inert) return;
      if (e.key === "Escape") {
        if (document.querySelector(".pop:not([hidden])")) {
          closeMenu();
          return;
        }
        if (previewing() || focusMode()) {
          document.body.classList.remove("previewing", "focused");
          applyLayout();
          return;
        }
        if (isEditing()) setTool("select");
        else {
          el("find").value = "";
          el("find").blur();
          renderHome();
        }
        return;
      }
      if (e.target.closest("input,textarea,select,[contenteditable]")) return;
      const mod = e.ctrlKey || e.metaKey,
        k = e.key.toLowerCase();
      if (!isEditing()) {
        if (mod && k === "k") {
          e.preventDefault();
          el("find").focus();
        }
        return;
      }
      if (previewing() || stroke || drag || !design) return;
      if (mod) {
        const action = {
          s: "save-source",
          z: e.shiftKey ? "redo" : "undo",
          y: "redo",
          d: "btn-dup-item",
          g: "group",
        }[k];
        if (action) {
          e.preventDefault();
          el(action).click();
          return;
        }
        if (k === "a") {
          e.preventDefault();
          selected = new Set(items().map((x, i) => i));
          selection = items().length - 1;
          renderWorkspace();
          redraw();
        }
        if (k === "c" && selected.size) {
          e.preventDefault();
          copyBuffer = {
            design: design.id,
            items: structuredClone(items().filter((_, index) => selected.has(index))),
          };
        }
        if (k === "v" && copyBuffer?.design === design.id) {
          e.preventDefault();
          const copies = cloneLayers(copyBuffer.items);
          selection = items().length;
          items().push(...copies);
          selected = new Set(copies.map((_, i) => selection + i));
          await commit();
        }
        return;
      }
      if (k === "tab" && (!e.target.closest("button,summary,a") || focusMode())) {
        e.preventDefault();
        el("focus").click();
        return;
      }
      if (e.code === "Space" && (!e.target.closest("button") || !e.target.matches(":focus-visible"))) {
        spaceDown = true;
        e.preventDefault();
        return;
      }
      if (k === "delete" || k === "backspace") {
        e.preventDefault();
        el("btn-del-item").click();
        return;
      }
      if (k === "0") {
        el("txt-zoom").click();
        return;
      }
      if (k === "+" || k === "=") zoom(50);
      if (k === "-") zoom(-50);
      const dir = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
      if (dir && movable().length && !members().some((i) => i.locked)) {
        e.preventDefault();
        const n = e.shiftKey ? 8 : 1;
        const { dx, dy } = constrainMove(movable(), dir[0] * n, dir[1] * n);
        for (const item of movable()) Object.assign(item, transformItem(item, null, dx, dy));
        await commit(false);
        return;
      }
      const toolId = Object.keys(toolKeys).find((i) => toolKeys[i][1].toLowerCase() === k);
      if (toolId) setTool(toolId);
    }),
  );
}
let copyBuffer;

function closeMenu() {
  for (const pop of document.querySelectorAll(".pop")) pop.hidden = true;
  for (const btn of document.querySelectorAll("[data-pop]")) btn.setAttribute("aria-expanded", "false");
}
function showMenu(id, btn) {
  const popup = el(id),
    opening = popup.hidden;
  closeMenu();
  if (!opening) return;
  deviceState();
  popup.hidden = false;
  btn.setAttribute("aria-expanded", "true");
  const rect = btn.getBoundingClientRect();
  popup.style.left =
    Math.max(8, Math.min(innerWidth - popup.offsetWidth - 10, rect.right - popup.offsetWidth)) + "px";
  popup.style.top = Math.max(8, Math.min(innerHeight - popup.offsetHeight - 10, rect.bottom + 7)) + "px";
}
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("pixoo-studio-theme", theme);
  el("theme-toggle").replaceChildren(icon(theme === "light" ? "Moon" : "Sun"));
}
function bindShell() {
  setTheme(
    localStorage.getItem("pixoo-studio-theme") ||
      (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light"),
  );
  const click = (id, fn) => el(id).addEventListener("click", protect(fn));
  click("theme-toggle", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
  for (const b of document.querySelectorAll("[data-pop]")) {
    b.setAttribute("aria-controls", b.dataset.pop);
    b.onclick = () => showMenu(b.dataset.pop, b);
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-pop]")) return;
    if (!e.target.closest(".pop") || e.target.closest(".pop button:not(#btn-refresh-lan-devices)")) closeMenu();
  });
  window.addEventListener("resize", closeMenu);
  el("auto-resume").checked = localStorage.getItem("pixoo-resume") === "1";
  el("auto-resume").onchange = (e) => localStorage.setItem("pixoo-resume", e.target.checked ? "1" : "0");
  click("home-link", goHome);
  click("leave", goHome);
  click("about-alt", () => el("btn-about").click());
  click("rename-title", async () => {
    const name = await askName(t("pixoo.rename"), designName(design));
    if (name) {
      design.name = name;
      await commit(false);
    }
  });
  click("save-source", async () => {
    const source = structuredClone(design);
    const zip = await saveProject(source);
    download(source.name + ".pixoo", zip, "application/octet-stream");
  });
  click("undo", () => travel(-1));
  click("redo", () => travel(1));
  for (const [id, op] of [
    ["btn-add-item", "add"],
    ["btn-dup-item", "dup"],
    ["btn-item-up", "up"],
    ["btn-item-down", "down"],
    ["btn-del-item", "delete"],
    ["group", "group"],
  ]) {
    click(id, () => layerCommand(op));
  }
  for (const [id, key] of Object.entries({
    combined: "merge",
    "collapse-left": "left",
    "collapse-right": "right",
    grid: "grid",
    snap: "snap",
  })) {
    click(id, () => {
      prefs[key] = !prefs[key];
      if (key === "merge") {
        prefs.left = prefs.right = true;
      }
      if (key === "left" || key === "right") document.body.classList.remove("focused");
      applyLayout();
    });
  }
  click("project-options", () => {
    el("configuration").open = true;
    el("configuration").scrollIntoView({ block: "start" });
  });
  for (const id of ["focus", "immersive"])
    click(id, () => {
      document.body.classList.toggle("focused");
      applyLayout();
    });
  click("less", () => zoom(-50));
  click("more", () => zoom(50));
  click("txt-zoom", () => {
    zoomFit = true;
    applySize();
  });
  el("input-zoom").oninput = () => {
    zoomFit = false;
    applySize();
  };
  click("local-preview", () => {
    document.body.classList.add("previewing");
    zoomFit = true;
    applySize();
  });
  click("exit-preview", () => {
    document.body.classList.remove("previewing");
    applySize();
  });
  click("live-preview", () => (live ? stopLive() : startLive()));
  click("stop-live", stopLive);
  click("loop-preview", sendLoop);
  for (const id of [
    "select-lan-device",
    "btn-refresh-lan-devices",
    "btn-lan-show-current-clock",
    "btn-device-preview",
    "btn-lan-create-on-device",
    "btn-lan-share-watchface",
  ]) {
    el(id).addEventListener(id === "select-lan-device" ? "change" : "click", stopLive, true);
  }
  bindPointers();
  bindKeyboard();
}
let reviewed;
function review(row) {
  reviewed = row;
  return online.openReview(row);
}
function connection() {
  const dev = selectedDevice();
  return dev?.name || t("pixoo.selectDevice");
}
function canLoop(dev) {
  const frames = prepared?.background;
  return !!(
    window.pixoo64?.sendLoop &&
    [90, 92, 96].includes(dev?.hardware) &&
    !design?.bgHidden &&
    frames?.length >= 2 &&
    frames.length <= 59 &&
    frames[0].delay >= 50 &&
    frames[0].delay <= 2000 &&
    frames.every((f) => f.delay === frames[0].delay)
  );
}
function deviceState() {
  const dev = selectedDevice();
  const desktop = !!window.pixoo64?.sendPreview;
  el("btn-device-preview").hidden = !design || !desktop;
  el("lan-tools").hidden = !desktop;
  el("no-bridge").hidden = desktop;
  el("target-device").textContent = connection();
  el("refresh-published").hidden = !dev?.deviceId;
  el("online-state").textContent = !desktop ? word("desktop") : design ? online.libraryStatus(design) : "";
  el("live-preview").hidden = el("btn-lan-show-current-clock").hidden = !desktop || !dev;
  el("loop-preview").hidden = !canLoop(dev);
  el("stop-live").hidden = !live;
  pressed("live-preview", !!live);
  if (live) el("stop-live").textContent = "■  " + word("live") + " · " + dev?.name;
}
function frameRgb(canvas) {
  const data = canvas.getContext("2d").getImageData(0, 0, 64, 64).data;
  const rgb = new Uint8Array(12288);
  for (let i = 0; i < 12288; i++) rgb[i] = data[i + Math.floor(i / 3)];
  return rgb;
}
function stopLive() {
  clearTimeout(live?.timer);
  live = null;
  deviceState();
}
function checkToken(dev) {
  if (!dev) return false;
  if ([90, 92].includes(dev.hardware) && !el("lan-token").value.trim()) {
    el("manual-device").click();
    return false;
  }
  return true;
}
function startLive() {
  const dev = selectedDevice();
  if (!checkToken(dev)) return;
  const session = (live = { ip: dev.ip, project: design.id, failures: 0 });
  deviceState();
  const tick = async () => {
    if (live !== session) return;
    if (!isEditing() || design?.id !== session.project || selectedDevice()?.ip !== dev.ip) return stopLive();
    try {
      if (!sending && prepared) {
        const rgb = frameRgb(snapshot());
        if (!session.last || rgb.some((v, i) => v !== session.last[i])) {
          sending = true;
          try {
            const result = await window.pixoo64.sendPreview(
              dev.ip,
              rgb,
              dev.hardware,
              el("lan-token").value.trim(),
            );
            if (!result?.confirmed) throw new Error(t("pixoo.previewUnconfirmed"));
            session.last = rgb;
            session.failures = 0;
          } finally {
            sending = false;
          }
        }
      }
    } catch (error) {
      if (live === session && ++session.failures >= 5) {
        stopLive();
        status(error.message, true);
        return;
      }
    }
    if (live === session) session.timer = setTimeout(tick, session.failures ? 1200 : 350);
  };
  tick();
}
async function sendLoop() {
  const dev = selectedDevice();
  if (sending || !canLoop(dev) || !checkToken(dev)) return;
  stopLive();
  sending = true;
  try {
    const when = new Date(),
      delay = prepared.background[0].delay;
    const copy = node("canvas");
    copy.width = copy.height = 64;
    const frames = prepared.background.map((_, index) => {
      previewScene(copy, design, prepared, when, index * delay, !getLocaleCode().startsWith("zh"), twelveHour);
      return frameRgb(copy);
    });
    status(t("pixoo.previewSending"));
    const result = await window.pixoo64.sendLoop(
      dev.ip,
      frames,
      delay,
      dev.hardware,
      el("lan-token").value.trim(),
    );
    status(t(result?.confirmed ? "pixoo.previewAccepted" : "pixoo.previewUnconfirmed"));
  } finally {
    sending = false;
  }
}
function bind() {
  const language = el("select-lang");
  language.replaceChildren(...LANGUAGE_OPTIONS.map(({ label, value }) => new Option(label, value)));
  language.addEventListener("change", () => {
    setLanguage(language.value, localStorage);
    status("");
    applyLanguage();
  });
  const click = (id, action) => el(id).addEventListener("click", protect(action));
  const change = (id, action) => el(id).addEventListener("change", protect(action));
  click("btn-new-watchface", async () => {
    const name = await askName(t("ui.btn.newWatchface"), t("ui.btn.newWatchface"));
    if (name) await addDesign(null, name);
  });
  click("btn-import-watchface", () => el("input-import-watchface-json").click());
  change("input-import-watchface-json", async (event) => {
    const files = Array.from(event.target.files);
    event.target.value = "";
    if (!files.length) return;
    const project = files.length === 1 && /\.pixoo$/i.test(files[0].name);
    if (project && files[0].size > 96 * 1024 * 1024) throw new Error("Project > 96 MiB");
    const imported = project
      ? openProject(new Uint8Array(await files[0].arrayBuffer()))
      : await openDesignFiles(files, catalog);
    const unique = !listWatchfaces().some((row) => row.config.ClockId === imported.config.ClockId);
    await addDesign(imported, imported.name, !project || unique);
    status(t("localWatch.importBtn"));
  });
  change("input-bg-file", (event) => changeAsset("background", event.target));
  change("input-app-preview-file", (event) => changeAsset("appPreview", event.target));
  click("btn-clear-bg", async () => {
    design.background = null;
    if (design.originals) delete design.originals.background;
    design.config.DeviceImageUrl = "";
    await prepare();
    renderWorkspace();
    await persist();
  });
  click("btn-clear-app-preview", async () => {
    design.appPreview = null;
    renderWorkspace();
    await persist();
  });
  change("txt-desc-user", ({ target }) => {
    if (!design) return;
    design.config.DescCn = target.value;
    design.config.DescEn = target.value;
    return persist();
  });
  change("txt-request-url", async ({ target }) => {
    if (!design) return;
    try {
      setExternalRequest(design.config, target.value, readExternalRequest(design.config).time);
    } finally {
      refreshRequestFields();
    }
    await persist();
  });
  change("txt-request-time", async ({ target }) => {
    if (!design || !target.value || !target.checkValidity()) {
      target.reportValidity();
      refreshRequestFields();
      return;
    }
    const { url } = readExternalRequest(design.config);
    if (url) setExternalRequest(design.config, url, Number(target.value));
    else design.config.RequestTime = Number(target.value);
    await persist();
  });
  change("clock-id-input", async (event) => {
    const input = event.target;
    if (!input.value || !input.checkValidity()) {
      input.reportValidity();
      input.value = design.config.ClockId;
      return;
    }
    design.config.ClockId = Number(input.value);
    renderWorkspace();
    await persist();
  });
  const ip = el("lan-device-ip");
  const hardware = el("lan-hardware");
  const token = el("lan-token");
  const selector = el("select-lan-device");
  function syncLanFields() {
    const device = selectedDevice();
    const version = device?.hardware ?? Number(hardware.value);
    el("lan-manual-ip").hidden = Boolean(device);
    el("lan-hardware-switch").hidden = Boolean(device);
    el("lan-token-switch").hidden = version !== 90 && version !== 92;
  }
  function showDeviceSettings() {
    syncLanFields();
    if (!el("pixoo-device-dialog").open) el("pixoo-device-dialog").showModal();
  }
  click("manual-device", showDeviceSettings);
  if (window.pixoo64?.sendPreview) {
    ip.value = localStorage.getItem("pixoo64-device-ip") || "";
    const stored = Number(localStorage.getItem("pixoo64-device-hardware"));
    hardware.value = stored >= 90 && stored < 100 ? String(stored) : "96";
    change("select-lan-device", async () => {
      if (selector.value === "__settings__") {
        selector.value = devices.some((row) => row.ip === selector.dataset.lastDevice)
          ? selector.dataset.lastDevice
          : "";
        showDeviceSettings();
        return;
      }
      selector.dataset.lastDevice = selector.value;
      token.value = "";
      el("btn-lan-show-current-clock").hidden = !selectedDevice();
      syncLanFields();
      online.buttons();
      await online.refresh();
    });
    change("lan-hardware", () => {
      token.value = "";
      syncLanFields();
    });
    click("btn-refresh-lan-devices", async () => {
      const refresh = el("btn-refresh-lan-devices");
      refresh.disabled = true;
      status(t("lan.busy"));
      try {
        devices = await window.pixoo64.discover();
        renderDeviceList();
        if (!selector.value && devices.length === 1) selector.value = devices[0].ip;
        selector.dataset.lastDevice = selector.value;
        el("btn-lan-show-current-clock").hidden = !selectedDevice();
        syncLanFields();
        status(
          devices.length ? t("pixoo.selectDevice") + " (" + devices.length + ")" : t("pixoo.manualDevice"),
        );
        await online.refresh();
      } finally {
        refresh.disabled = false;
        deviceState();
      }
    });
    syncLanFields();
  } else {
    el("btn-refresh-lan-devices").disabled = true;
    selector.disabled = true;
  }
  click("btn-lan-copy-debug", async () => {
    const device = selectedDevice();
    await navigator.clipboard.writeText(
      JSON.stringify(
        {
          Product: "PIXOO64",
          DeviceId: device?.deviceId,
          Hardware: device?.hardware ?? Number(hardware.value),
          ClockId: design?.config.ClockId,
          ItemCount: design?.config.ItemList.length,
        },
        null,
        2,
      ),
    );
    status(t("lan.debug.copiedLog"));
  });
  click("btn-lan-share-watchface", () => online.upload());
  click("btn-lan-create-on-device", () => online.upload(true));
  click("btn-lan-review-history", () => review(design));
  click("lan-review-refresh", () => review(reviewed));
  el("lan-review-dialog").addEventListener("close", () => {
    reviewed = null;
  });
  click("refresh-published", () => online.refresh());
  click("lan-review-close", () => el("lan-review-dialog").close());
  click("lan-message-dialog-ok", () => el("lan-message-dialog").close());
  async function reloadFirmCatalog() {
    const response = await fetchFirmware("catalog.json");
    catalog = await response.json();
    types = new Map(catalog.types.map((type) => [type.id, type]));
    loadScene = createPreviewLoader(catalog);
    renderItemList();
    renderItemEditor();
    await prepare();
  }
  click("btn-sync-fonts", async () => {
    await reloadFirmCatalog();
    status(t("font.btn.sync") + " · " + catalog.fonts.length);
  });
  click("btn-sync-disp", async () => {
    await reloadFirmCatalog();
    const selectable = catalog.types.filter(({ implemented }) => implemented).length;
    status(t("disp.sync.done", { count: selectable }));
  });
  const previewButtons = [el("btn-lan-show-current-clock"), el("btn-device-preview")];
  async function sendDevicePreview() {
    if (!design || !prepared || !window.pixoo64?.sendPreview) return;
    const device = selectedDevice();
    const address = device?.ip ?? ip.value.trim();
    const version = device?.hardware ?? Number(hardware.value);
    const deviceToken = token.value.trim();
    if (!address) {
      showDeviceSettings();
      ip.focus();
      return;
    }
    if (!device && (!hardware.value || !hardware.checkValidity())) {
      hardware.reportValidity();
      return;
    }
    if ((version === 90 || version === 92) && !deviceToken) {
      showDeviceSettings();
      token.focus();
      return;
    }
    const rgba = snapshot().getContext("2d").getImageData(0, 0, SCREEN_SIZE, SCREEN_SIZE).data;
    const rgb = new Uint8Array(SCREEN_SIZE * SCREEN_SIZE * 3);
    for (let source = 0, target = 0; source < rgba.length; source += 4, target += 3) {
      rgb[target] = rgba[source];
      rgb[target + 1] = rgba[source + 1];
      rgb[target + 2] = rgba[source + 2];
    }
    previewButtons.forEach((button) => {
      button.disabled = true;
    });
    status(t("pixoo.previewSending"));
    try {
      const result = await window.pixoo64.sendPreview(address, rgb, version, deviceToken);
      localStorage.setItem("pixoo64-device-ip", address);
      localStorage.setItem("pixoo64-device-hardware", String(version));
      status(result.confirmed ? t("pixoo.previewAccepted") : t("pixoo.previewUnconfirmed"));
    } finally {
      previewButtons.forEach((button) => {
        button.disabled = false;
      });
    }
  }
  click("btn-lan-show-current-clock", sendDevicePreview);
  click("btn-device-preview", sendDevicePreview);
  click("btn-export-cfg", () => {
    const config = writeConfig(outputDesign(design, types).config);
    download(config.ClockId + ".cfg", jsonBytes(config), "application/json");
  });
  click("btn-export-package", async () => {
    const current = outputDesign(structuredClone(design), types);
    const zip = await makeArchive(current, catalog);
    download("PIXOO64-" + current.config.ClockId + ".zip", zip, "application/zip");
    status(t("localWatch.export.done", { count: 1 }));
  });
  click("btn-preview-png", () => {
    const id = design.config.ClockId;
    snapshot().toBlob((blob) => download("PIXOO64-" + id + ".png", blob, "image/png"));
  });
  click("btn-about", () => el("about-dialog").showModal());
  click("btn-request-help", () => {
    const dialog = el("request-help-dialog");
    renderPixooRequestHelp(dialog, types);
    dialog.showModal();
    dialog.querySelector(".request-help-content").scrollTop = 0;
  });
  change("preview-hours", ({ target }) => {
    twelveHour = target.value === "12";
    localStorage.setItem("pixoo64-hours", target.value);
    redraw();
    if (!design?.appPreview?.blob) refreshAppPreview();
  });
  new ResizeObserver(applySize).observe(stage);

  bindShell();
}
async function boot() {
  setLanguage(resolveInitialLanguage(localStorage, navigator.language), localStorage);
  el("clock-id-input").max = String(MAX_CLOCK_ID);
  catalog = await (await fetchFirmware("catalog.json")).json();
  types = new Map(catalog.types.map((type) => [type.id, type]));
  loadScene = createPreviewLoader(catalog);
  await initializeWatchfacesStore();
  library = createLibrary({
    catalog,
    protect,
    add: addDesign,
    open: showDesign,
    askName,
    designName,
    statusLabel: online.libraryStatus,
    connection,
    onlineList: online.onlineList,
    review,
    selectedDevice,
    thumbnail: async (source) => snapshot(source, await loadScene(source)).toDataURL("image/png"),
  });
  bind();
  applyLanguage();
  applyLayout();
  const active = library.recentList().find((row) => row.id === getLastActiveId());
  if (el("auto-resume").checked && getLastActiveId()) {
    if (active) {
      try {
        await showDesign(structuredClone(active));
      } catch (error) {
        goHome();
        status(error.message, true);
      }
    } else status(word("empty"), true);
  }
  new ResizeObserver(redraw).observe(canvas);
  new ResizeObserver(() => {
    if (isEditing() && zoomFit) applySize();
  }).observe(stage);
  setInterval(drawCanvas, 50);
}
void protect(boot)();
