# Pixoo64 Studio

A desktop release candidate based on [Divoom's PIXOO64 Watchface Editor](https://github.com/DivoomDevelop/pixoo64_dial_tool). This fork keeps the original PIXOO64 protocols, device fonts, offline resources, 18 interface languages and Divoom publishing service. Creation and editing work locally. This version has no generative AI service, hosted template feed or collaborative cloud storage.

## Candidate builds

[Windows and macOS build runs](https://github.com/Victor-Wong233/pixoo64_dial_tool/actions/workflows/desktop-test-release.yml) provide test artifacts after successful checks. Download the Windows x64 installer or portable executable, or the DMG for Apple silicon or Intel. Windows builds are unsigned. The Mac apps use ad-hoc signing without Apple notarization. CI does not publish a release.

The desktop app uses the **Pixoo64 Studio** profile and a distinct installer ID so it can coexist with the original editor. To transfer an existing design, export a ZIP in the original editor and use **Import** in Studio. Keep a separate copy of the original ZIP. Studio can also open native CFG with its BIN assets. Existing records on the same browser origin use the original IndexedDB store. For release testing, see the [Chinese handoff](STUDIO-QA.md).

## Run or build from source

Use Node.js 24 and npm. The GitHub Actions workflow verifies Windows and Mac builds. The default Mac jobs use Intel hosts and cross-build the Apple silicon image. Enable native_arm64 under Run workflow to test launching the DMG app on Apple silicon when runner capacity is available.

| Task | Command |
| --- | --- |
| Install dependencies | `npm ci` |
| Run the desktop app | `npm run desktop:start` |
| Run the browser editor | `npm run dev` |
| Run the automated tests | `npm test` |
| Build the Windows x64 installer | `npm run desktop:make:win` |
| Build the Windows x64 portable executable | `npm run desktop:make:portable` |
| Build the Apple silicon DMG | `npm run desktop:make:mac -- --arm64` |
| Build the Intel Mac DMG | `npm run desktop:make:mac -- --x64` |

Packages are written to `out/`. The LAN and online workflows are available in the desktop app.

## Design workflow

1. Start with one of seven Studio scenes or nine bundled firmware templates (625, 212, 144, 122, 128, 126, 132, 108 and 178). The home page switches to recent projects when designs are available. Automatic reopening can be enabled under Settings. Work saves locally.
2. Select a layer in the list or on the canvas. Shift-click to extend the selection, Alt-click to isolate one group member. Drag handles to resize a box, use the arrow keys for one pixel or Shift + arrow for eight pixels. Alignment uses the canvas for one layer and the selection bounds for several. Distribution uses the gaps between three or more elements. Text uses actual device font sizes. Dynamic data may use sample values.
3. Use V for selection, H or Space-drag for panning, B for pencil, E for eraser, I for sampling the active image and G for contiguous fill. Paint on an unlocked still background or a single-frame image slot. Black is transparent on image slots. Items sharing one slot share the edited asset. Multi-frame playback and import remain available. Pixel editing is limited to still images.
4. Use Ctrl or Command with G to group or ungroup, D to duplicate, C/V to copy and paste within a project, and Z or Shift+Z for undo or redo. The editor keeps up to 60 states in the current session. Use the layout menu to combine the panels, collapse either panel or focus on the canvas. Press 0 to fit and Esc to exit preview.
5. To change ClockId or request settings, use the settings button in Properties. Use **Export** to save a portable project, device ZIP, CFG or 64 × 64 preview PNG.

| Format | Purpose |
| --- | --- |
| `.pixoo` | Editable, versioned ZIP with studio.json, hidden and locked layers, groups, preview text, all local image slots, background, pre-paint image assets and manual cover. Import creates a separate project. A conflicting ClockId is reassigned. Device tokens, online history, app preferences and session undo history stay off the file. |
| Device ZIP v1 | Visible firmware layers and their referenced assets, compatible with the original editor. |
| CFG | Native comma-separated ItemList records for the visible layers. Image binaries must be supplied separately. |
| PNG | Current flattened preview at native pixel size. |

Keep project files private if external data source URLs contain sensitive parameters. Device ZIP and CFG also retain configured external request URLs.

## Preview on a PIXOO64

Local preview works offline. For LAN preview, use the desktop app and connect to the same network as the device. Discover a PIXOO64 or set up a manual address for a single frame. Hardware 90 and 92 require a DeviceToken. Live mode sends changes and stops when you leave the project or change devices. Loop playback is offered for a supported desktop bridge, hardware 90, 92 or 96, and a visible background with 2–59 frames at a uniform 50–2000 ms interval. Loop preview renders the design into a short sequence. Device firmware may vary.

## Create, update, and share online

- Refresh LAN devices and select a PIXOO64 that reports a DeviceId.
- **Create New Watchface** saves the first online version and asks the selected device to switch to it. Online ClockIds use the 60001–69999 range. When necessary, the editor allocates an available ID after confirmation. A new watchface is private by default. Select the sharing option to submit it for review.
- **Update Online Watchface** uploads edits to a watchface that already has an online version and accepts a note describing the changes. If the device is displaying that watchface, the editor requests a reload. **Apply Watchface Configuration** updates the configuration and switches the device. Both actions are disabled when the editor detects no changes since the last upload. **Review History** shows review status and comments from Divoom.
- The editor uses the current canvas as the app preview by default. A custom preview must be square and at most 500 × 500 pixels. The editor generates a 60 × 60 JPG for the device and reports any elements that are missing a required image before allowing creation or upload.

## External data sources

In the Properties settings, set the request URL and interval. The description is saved in both `DescCn` and `DescEn`.

- An HTTP or HTTPS URL configures firmware application type 33. The minimum request interval is 10 seconds.
- Enter `localrequest` to configure firmware application type 32 and accept LAN data from the `ScreenList[0].DispData` string array in `Device/UpdatePCParaInfo`.

The editor's request help shows the supported elements and payload examples. The CFG, ZIP, and online upload all carry the request settings.
