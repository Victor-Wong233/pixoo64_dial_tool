import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { makeItem, newConfig } from "../src/editor/pixooConfig.js";
import { encodePixooImage } from "../src/editor/pixooImage.js";
import { getBytes, makeArchive, openDesignFiles } from "../src/editor/pixooPackage.js";
import { LANGUAGE_OPTIONS } from "../src/i18n/languages.js";
import { locales, studio } from "../src/i18n/studio.js";
import {
  arrange,
  bounds,
  constrainMove,
  flood,
  openProject,
  outputDesign,
  paintLine,
  saveProject,
  snapDelta,
} from "../src/studio/project.js";
import lan from "../desktop/pixooLan.cjs";

const catalog = JSON.parse(await readFile(new URL("../public/firmware/catalog.json", import.meta.url), "utf8"));
const types = new Map(catalog.types.map((t) => [t.id, t]));
const [one, two] = catalog.types
  .filter((t) => Number.isInteger(t.slot))
  .filter((t, i, list) => list.findIndex((o) => o.slot === t.slot) === i);
const frame = (value) => new Uint8Array(64 * 64 * 3).fill(value);
function asset(value) {
  const data = encodePixooImage([{ rgb: frame(value), delay: 150 }]);
  return { name: "art-" + value + ".bin", native: true, blob: new Blob([data]) };
}
function example() {
  const config = newConfig(21234);
  config.ItemList = [
    makeItem({ info: "Time", group: "a", locked: true, itemId: "main", previewText: "12:48" }),
    makeItem({ type: one.id, hidden: true, group: "a", w: 64, h: 64 }),
    makeItem({ type: two.id, w: 64, h: 64 }),
  ];
  return {
    id: "source-id",
    name: "日落",
    config,
    bgHidden: true,
    bgLocked: true,
    background: asset(1),
    originals: { background: asset(2), ["part-" + one.slot]: asset(3) },
    parts: { [one.slot]: asset(4), [two.slot]: asset(5) },
    uploads: { device: { digest: "private" } },
  };
}
test("Studio restores layers, assets and editable originals without device or upload state", async () => {
  const source = example();
  const file = await saveProject(source);
  const restored = openProject(file);
  assert.equal(restored.name, source.name);
  assert.equal(restored.config.ClockId, 21234);
  assert.ok(restored.bgHidden && restored.bgLocked);
  assert.deepEqual(restored.config.ItemList[0], { ...source.config.ItemList[0], hidden: false });
  assert.equal(restored.config.ItemList[1].group, "a");
  assert.equal(restored.config.ItemList[1].hidden, true);
  assert.equal(restored.id, undefined);
  assert.equal(restored.uploads, undefined);
  for (const key of Object.keys(source.originals))
    assert.deepEqual(await getBytes(restored.originals[key]), await getBytes(source.originals[key]));
  assert.deepEqual(await getBytes(restored.parts[one.slot]), await getBytes(source.parts[one.slot]));
  assert.deepEqual(await getBytes(restored.background), await getBytes(source.background));
});
test("Reject incompatible projects, missing files and corrupt image data", async () => {
  const entries = unzipSync(await saveProject(example()));
  const manifest = JSON.parse(strFromU8(entries["studio.json"]));
  const corrupt = (patch) =>
    zipSync({ ...entries, "studio.json": strToU8(JSON.stringify({ ...manifest, ...patch })) });
  assert.throws(() => openProject(corrupt({ version: 2 })));
  assert.throws(() => openProject(corrupt({ layers: [] })));
  assert.throws(() => openProject(zipSync({ ...entries, "assets/background": new Uint8Array(8) })));
  delete entries["assets/background"];
  assert.throws(() => openProject(zipSync(entries)));
});
test("Device ZIP v1 omits hidden content and preserves visible shared asset references", async () => {
  const source = example();
  source.config.DeviceImageUrl = "was-hidden.bin";
  const visible = outputDesign(source, types);
  assert.equal(visible.config.ItemList.length, 2);
  assert.deepEqual(Object.keys(visible.parts), [String(two.slot)]);
  assert.equal(visible.config.DeviceImageUrl, "");
  assert.equal(visible.config.ItemList[0].locked, undefined);
  assert.equal(visible.originals, undefined);
  const zip = await makeArchive(visible, catalog);
  const files = unzipSync(zip);
  assert.equal(JSON.parse(strFromU8(files["design.json"])).version, 1);
  assert.equal(Object.keys(files).filter((s) => s.startsWith("divoom/")).length, 1);
  const imported = await openDesignFiles([new File([zip], "legacy.zip")], catalog);
  assert.equal(imported.config.ItemList.length, 2);
  assert.equal(imported.config.ItemList[0].info, "Time");
  source.config.ItemList.push({ ...source.config.ItemList[1], hidden: false });
  assert.ok(outputDesign(source, types).parts[one.slot]);
  assert.equal(source.config.ItemList[1].hidden, true);
});
test("Alignment, distribution and snap work in whole display pixels", () => {
  const items = [
    { x: 0, y: 7, w: 6, h: 5 },
    { x: 12, y: 10, w: 10, h: 3 },
    { x: 36, y: 11, w: 3, h: 5 },
  ];
  assert.deepEqual(constrainMove(items, 50, -60), { dx: 27, dy: -11 });
  assert.deepEqual(bounds(items), { x: 0, y: 7, w: 39, h: 9 });
  arrange(items, "xspread");
  assert.deepEqual(
    items.map((i) => i.x),
    [0, 16, 36],
  );
  arrange(items, "yend");
  assert.deepEqual(
    items.map((i) => i.y + i.h),
    [16, 16, 16],
  );
  arrange([items[1]], "xmid");
  assert.equal(items[1].x, 27);
  assert.deepEqual(snapDelta(items[0], [], "x", 25), { delta: 26, guide: 32 });
  assert.deepEqual(snapDelta(items[0], [], "x", 14), { delta: 14, guide: null });
});
test("Pencil interpolates skipped events. Fill respects boundaries and 64-pixel storage stride", () => {
  const rgb = frame(0);
  paintLine((x, y) => (rgb[(y * 64 + x) * 3] = 255), { x: 3, y: 0 }, { x: 3, y: 5 });
  flood(rgb, 8, 6, 0, 0, [4, 5, 6]);
  flood(rgb, 8, 6, 0, 0, [4, 5, 6]);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      assert.equal(rgb[(y * 64 + x) * 3], y >= 6 || x > 3 ? 0 : x === 3 ? 255 : 4);
    }
});
test("Loop sends every frame in order, blocks unsupported devices and stops on rejection", async () => {
  const calls = [];
  const receive = async (url, { body }) => {
    calls.push(JSON.parse(body));
    return Response.json({ ReturnCode: 0 });
  };
  const ip = "192.168.28.42",
    frames = [frame(4), frame(7)];
  for (const [hw, parts, ms] of [
    [97, frames, 100],
    [96, [frames[0]], 100],
    [96, frames, 5],
    [96, Array(60).fill(frame(0)), 100],
    [96, [frame(0), new Uint8Array(4)], 100],
  ]) {
    await assert.rejects(lan.sendLoop(ip, parts, ms, hw, "", receive));
  }
  await assert.rejects(lan.sendLoop(ip, frames, 100, 90, "", receive), /DeviceToken/);
  assert.equal(calls.length, 0);
  assert.deepEqual(await lan.sendLoop(ip, frames, 100, 96, "", receive), { confirmed: true, count: 2 });
  assert.equal(calls[0].Command, "Draw/ResetHttpGifId");
  assert.deepEqual(
    calls.slice(1).map((c) => c.PicOffset),
    [0, 1],
  );
  assert.equal(Buffer.from(calls[2].PicData, "base64")[3], 7);
  let rejected = 0;
  await assert.rejects(
    lan.sendLoop(ip, frames, 150, 96, "", async () => {
      rejected++;
      return Response.json({ ReturnCode: 1 });
    }),
  );
  assert.equal(rejected, 1);
});
test("All new controls have text for every supported locale", () => {
  assert.deepEqual(new Set(locales), new Set(LANGUAGE_OPTIONS.map((i) => i.locale)));
  for (const [key, values] of Object.entries(studio)) {
    assert.equal(values.length, locales.length, key);
    assert.ok(
      values.every((s) => typeof s === "string" && s.trim()),
      key,
    );
  }
});
