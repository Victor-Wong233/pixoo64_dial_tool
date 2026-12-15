import { node, icon, skyline } from "./ui.js";
import { word } from "../i18n/studio.js";
import { getLocaleCode, t } from "../i18n/index.js";
import { listWatchfaces, upsert, removeWatchface } from "../editor/localWatchfacesStore.js";
import { fetchFirmware } from "../editor/pixooAssets.js";
import { readConfig } from "../editor/pixooConfig.js";
import { scenes, sceneDesign } from "./scenes.js";

const el = (id) => document.getElementById(id);
const tints = [
  "#f5c8b7",
  "#a4dcd8",
  "#cfc3f7",
  "#c3deb5",
  "#afd9f0",
  "#d5c8fa",
  "#f8c5dc",
  "#b8d2f7",
  "#f2d6b5",
];
const names = ["落日电台", "极光山谷", "午夜街区", "森林小屋", "海边假日", "星际信号", "樱花季"];
const scenesZhTW = ["落日電台", "極光山谷", "午夜街區", "森林小屋", "海邊假日", "星際信號", "櫻花季"];
const title = (i) =>
  (getLocaleCode() === "zh-CN" ? names : getLocaleCode() === "zh-TW" ? scenesZhTW : scenes)[i];
const aspect = (id) => String(id).toLocaleLowerCase();
const cache = new Map();
export function createLibrary({
  catalog,
  protect,
  add,
  open,
  askName,
  designName,
  statusLabel,
  thumbnail,
  connection,
  onlineList,
  review,
  selectedDevice,
}) {
  let page = "home";
  const gallery = [
    ...scenes.map((_, i) => ({
      id: "scene-" + i,
      name: () => title(i),
      load: async () => ({ ...sceneDesign(i), name: title(i) }),
    })),
    ...catalog.templates.map((item) => ({
      id: item.id,
      name: () => t("pixoo.watchface") + " #" + item.id,
      load: async () => ({
        name: t("pixoo.watchface") + " #" + item.id,
        config: readConfig(await (await fetchFirmware(item.config)).json()),
        background: item.background ? { file: item.background, name: item.background } : null,
        parts: Object.fromEntries(
          Object.entries(item.images).map(([slot, file]) => [slot, { file, name: file }]),
        ),
      }),
    })),
  ];
  const observe = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries)
        if (isIntersecting) {
          observe.unobserve(target);
          protect(target.renderThumb)();
        }
    },
    { rootMargin: "120px" },
  );
  async function use(template) {
    const source = await template.load();
    await add(source, source.name);
  }
  function card(name, source, id, index, action) {
    const tile = node("article", "tile");
    const b = node("button", "art");
    b.title = name;
    b.setAttribute("aria-label", name);
    b.style.setProperty("--tint", tints[index % tints.length]);
    const img = node("img");
    img.alt = "";
    b.append(img);
    const hover = node("span", "open-arrow");
    hover.append(icon("ArrowUpRight"));
    b.append(hover);
    const footer = node("div", "card-bottom");
    const label = node("button", "tile-name", name);
    label.title = name;
    b.addEventListener("click", protect(action));
    label.addEventListener("click", protect(action));
    footer.append(label);
    tile.append(b, footer);
    const cached = cache.get(id);
    if (typeof source === "string" && source) img.src = source;
    else if (cached) img.src = cached;
    else {
      img.renderThumb = async () => {
        const url = await thumbnail(await source());
        cache.set(id, url);
        img.src = url;
      };
      observe.observe(img);
    }
    return tile;
  }
  function recentList() {
    return listWatchfaces();
  }
  function renderPublishing(rows, match) {
    const list = el("publication-list");
    list.replaceChildren();
    const refresh = el("refresh-published");
    refresh.hidden = !selectedDevice()?.deviceId;
    refresh.title = t("lan.review.refresh");
    refresh.setAttribute("aria-label", refresh.title);
    const remote = onlineList();
    const ids = new Set(rows.map((r) => r.config.ClockId));
    const states = new Map(remote.map((c) => [c.ClockId, c.Status]));
    const detached = remote
      .filter((c) => !ids.has(c.ClockId))
      .map((c) => ({
        name: String(c.Name || c.ClockName || t("pixoo.watchface") + " #" + c.ClockId),
        config: { ClockId: c.ClockId },
      }));
    const entries = [...rows, ...detached].filter((r) =>
      match([r.name, r.config.ClockId, statusLabel(r)].join(" ")),
    );
    if (!entries.length) return false;
    const filters = node("div", "row filters");
    const results = node("div", "publication-results");
    const statesPresent = new Set(entries.map(statusLabel));
    function update(selected) {
      for (const b of filters.children) b.setAttribute("aria-pressed", String(b.dataset.status === selected));
      results.replaceChildren();
      for (const row of entries) {
        const state = statusLabel(row);
        if (selected && state !== selected) continue;
        const id = row.config.ClockId;
        const record = node("article", "publication");
        const mark = node("div", "pub-avatar");
        if (row.thumbnail) {
          const img = node("img");
          img.alt = "";
          img.src = row.thumbnail;
          mark.append(img);
        } else mark.append(icon(row.id ? "Layers" : "Cloud"));
        const info = node("div", "pub-title");
        info.append(node("strong", "", designName(row)), node("small", "", "ClockId " + id));
        const badge = node("span", "pub-status", state);
        badge.dataset.status = states.has(id) ? String(states.get(id)) : "local";
        const actions = node("div", "row pub-actions");
        if (states.has(id) || row.uploads?.[selectedDevice()?.deviceId]) {
          const history = node("button", "secondary", t("ui.btn.lanReviewHistory"));
          history.onclick = protect(() => review(row));
          actions.append(history);
        }
        if (row.id) {
          const publish = node("button", "primary", word("publish"));
          publish.append(icon("ArrowUpRight"));
          publish.onclick = protect(() => open(structuredClone(row), true));
          actions.append(publish);
        }
        record.append(mark, info, badge, actions);
        results.append(record);
      }
    }
    if (statesPresent.size > 1) {
      for (const state of ["", ...statesPresent]) {
        const count = state ? entries.filter((r) => statusLabel(r) === state).length : entries.length;
        const b = node("button", "", (state || word("all")) + " · " + count);
        b.dataset.status = state;
        b.onclick = () => update(state);
        filters.append(b);
      }
      list.append(filters);
    }
    update("");
    list.append(results);
    return true;
  }
  function render() {
    if (document.body.dataset.screen !== "home") return;
    observe.disconnect();
    const search = aspect(el("find").value.trim());
    const match = (s) => aspect(s).includes(search);
    const rows = recentList();
    const filtered = rows.filter((r) => match(designName(r) + " " + r.config.ClockId));
    const templates = gallery.filter((t) => match(t.name()));
    const home = page === "home";
    const publishing = page === "publishing";
    const showProjects = !publishing && (!!search || page !== "templates") && filtered.length > 0;
    const showTemplates = !publishing && (!!search || home || page === "templates") && templates.length > 0;
    for (const item of document.querySelectorAll("#routes button"))
      item.setAttribute("aria-current", String(page === item.dataset.route));
    el("feed-title").textContent = search ? word("search") : word(page);
    el("feature").hidden = !home || !!search || !!rows.length;
    el("publish-context").hidden = page !== "publishing";
    el("device-label").textContent = connection();
    el("connection").textContent = connection();
    el("project-section").hidden = !showProjects;
    el("template-section").hidden = !showTemplates;
    el("publication-list").hidden = !publishing;
    el("empty").hidden = showProjects || showTemplates || (publishing && renderPublishing(rows, match));
    for (const line of document.querySelectorAll(".section-line")) line.hidden = !home && !search;
    const p = el("local-watchface-list"),
      grid = el("template-list"),
      rail = el("rail-recent");
    p.replaceChildren();
    grid.replaceChildren();
    rail.replaceChildren();
    if (rows.length) rail.append(node("span", "muted", word("recent")));
    for (const row of rows.slice(0, 4)) {
      const b = node("button", "quick-row");
      const img = node("img");
      img.alt = "";
      if (row.thumbnail) img.src = row.thumbnail;
      b.append(img, node("span", "", designName(row)));
      b.addEventListener(
        "click",
        protect(() => open(structuredClone(row))),
      );
      rail.append(b);
    }
    if (showProjects)
      for (const [i, row] of (home && !search ? filtered.slice(0, 4) : filtered).entries()) {
        const tile = card(designName(row), row.thumbnail || (() => row), row.id, i, () =>
          open(structuredClone(row)),
        );
        const meta = node("div", "tile-meta");
        const date = new Date(row.updatedAt).toLocaleString(getLocaleCode(), {
          dateStyle: "short",
          timeStyle: "short",
        });
        meta.textContent = date;
        const menu = node("details", "tile-menu");
        const summary = node("summary");
        summary.append(icon("Ellipsis"));
        summary.setAttribute("aria-label", word("settings"));
        const panel = node("div", "tile-drop");
        function entry(label, glyph, action) {
          const b = node("button", "", label);
          b.prepend(icon(glyph));
          panel.append(b);
          b.addEventListener(
            "click",
            protect(async () => {
              menu.open = false;
              await action();
            }),
          );
        }
        entry(t("pixoo.rename"), "PencilLine", async () => {
          const name = await askName(t("pixoo.rename"), designName(row));
          if (name) {
            await upsert({ ...row, name, updatedAt: Date.now() });
            render();
          }
        });
        entry(t("localWatch.duplicateBtn"), "Copy", () =>
          add(structuredClone(row), t("pixoo.copyOf", { name: designName(row) })),
        );
        entry(t("ui.btn.del"), "Trash2", async () => {
          if (!confirm(t("localWatch.confirmDelete", { name: designName(row) }))) return;
          await removeWatchface(row.id);
          render();
        });
        menu.append(summary, panel);
        tile.lastChild.append(menu);
        tile.append(meta);
        p.append(tile);
      }
    if (showTemplates)
      for (const [i, templ] of templates.entries()) {
        const tile = card(templ.name(), templ.load, templ.id, i, () => use(templ));
        tile.dataset.template = templ.id;
        tile.lastChild.append(node("small", "", String(templ.id).startsWith("scene") ? "Studio" : "Divoom"));
        grid.append(tile);
      }
  }
  function route(name = "home") {
    page = name;
    el("find").value = "";
    el("feed").scrollTop = 0;
    render();
  }
  el("pick-feature").onclick = protect(() => use(gallery[0]));
  for (const nav of document.querySelectorAll("[data-route]")) nav.onclick = () => route(nav.dataset.route);
  el("find").oninput = render;
  document.addEventListener("click", (ev) => {
    for (const menu of document.querySelectorAll(".tile-menu[open]"))
      if (!menu.contains(ev.target)) menu.open = false;
  });
  skyline(el("panorama"));
  return { render, route, recentList };
}
