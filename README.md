# MOONDROP MM3A Sound-Tuning Tool (Desktop)

A standalone Windows desktop application (`.exe` / `Setup.exe`) for **MOONDROP MM3A** (and compatible FreeDSP Pro devices), modeled closely after the official [MOONDROP Sound-Tuning Tool](https://hub.moondroplab.tech/) with expanded desktop-only power features.

![Connection Screen](docs/screenshots/01-connect.png)

## Features

- **Native USB HID Support (No Extra Drivers)** — Connects directly to MOONDROP MM3A (`VID 0x35D8 · PID 0x012E`, Report `0x4B`) via Electron WebHID.
- **Virtual MM3A Demo Mode** — Test and explore every feature offline without hardware connected.
- **Official Hardware Presets** — One-click switching between **Monitor**, **Music**, **Movie**, and **Game** stored in MM3A DSP firmware.
- **8-Band Interactive Parametric EQ** —
  - Real-time frequency response graph (`20 Hz – 20 kHz`, `-24 dB to +18 dB`) with draggable nodes, scroll-wheel Q adjustment, and double-click bypass.
  - Supports **Peaking**, **Low Shelf**, **High Shelf**, **Low Pass**, **High Pass**, and **Bypass**.
  - **Master dB Volume Boost (`-12 dB` to `+12 dB`)** with instant `+3 / +6 / +9 / +12 dB` presets, real-time **Peak / Clipping meter**, and **Quick Tone Sliders** (`Bass 90Hz`, `Mids / Vocal`, `Treble 8kHz`).
  - **Target Curve Overlays** (`Harman Speaker`, `Flat 0dB`, `Warm`, `V-Shape`) directly on the DSP graph.
  - **Auto Anti-Clip Pre-Gain**, **Undo / Redo** (`Ctrl+Z` / `Ctrl+Y`), **A/B Comparison**, **Live RAM Apply**, and **Save to Flash** (`Ctrl+S`).
- **Speaker & Channel Audio Test** — Built-in **Sine Tone Generator** (`20 Hz – 20 kHz`), **Pink/White Noise**, **Log Sweep**, and **Left / Right / Stereo** routing tester.
- **Custom Presets & Curated Studio Library** — Save unlimited local presets with miniature frequency-response previews, plus 16 built-in room/genre presets (Desk Bounce Fix, Near-Wall Cut, Late Night, FPS Footsteps, etc.).
- **Import / Export, Backup & Room Calibration** —
  - Import & export **Equalizer APO / AutoEQ (`ParametricEQ.txt`)**, **GraphicEQ (127-band)**, **JSON**, and compact **`mm3a:...` share codes**.
  - **Full Workspace Backup & Restore** (`.json`), **REW measurement overlays**, **AutoEQ Target Matcher** (fits 8 bands automatically to Harman / Flat / Warm / V-Shape), **Stash EQ Snapshots**, **EQ Help Guide**, and **Speaker Room Calibration Wizard**.
- **Full Hardware Control Panel (MM3A + All FreeDSP Devices)** —
  - **Swap L/R Channels**, **Auto Sleep**, **Prompt Tone** toggle & volume (`0–100`), **Factory Reset Flash**, and **Raw HID Protocol Console** with built-in **Protocol Test & Stability Ping**.
  - Extended DAC/DSP controls: **DAC Offset / Global Gain**, **Digital Gain Boost (`0–15 dB`)**, **DAC Filter**, **Amp Gain Level**, and **Status LED**.
- **Multi-Language & Themes** — English, **עברית (RTL)**, and 简体中文, with Dark/Light modes and 6 accent colors.

## Screenshots

| Parametric EQ (Dark) | Custom Presets & Library |
|---|---|
| ![Parametric EQ](docs/screenshots/03-parametric-eq.png) | ![Custom Presets](docs/screenshots/04-custom-presets.png) |

| Configs, Import/Export & Calibration | Hebrew RTL Support |
|---|---|
| ![Configs & I/O](docs/screenshots/05-configs-io.png) | ![Hebrew RTL](docs/screenshots/06-hebrew-rtl.png) |

## Download & Install

Download the latest Windows installer from the [**Releases**](../../releases) page:
- `MOONDROP-MM3A-Tuner-<version>-x64-Setup.exe` — Standard Windows Installer (Start Menu & Desktop shortcuts)
- `MOONDROP-MM3A-Tuner-<version>-x64-Portable.exe` — Portable executable (no installation required)

## Build from Source

```bash
npm install
npm run start       # Run in development mode
npm run dist        # Build Windows Setup.exe and Portable .exe into dist/
npm run screenshots # Re-generate screenshots into docs/screenshots/
```

## Protocol Documentation

See [docs/PROTOCOL.md](docs/PROTOCOL.md) for the complete MM3A HID wire protocol specification.

## License

MIT
