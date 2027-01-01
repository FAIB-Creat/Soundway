<div align="center">

<img src="assets/soundway_logo.png" alt="Soundway Logo" width="128" height="128" />

# Soundway

**Aplikasi pemutar musik modern berkonsep *Obsidian Liquid* — ringan, hemat kuota & baterai, dengan Dynamic Island pintar.**

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Android%20%7C%20Desktop%20%7C%20iOS-0A0A0C.svg)](#fitur-utama)

</div>

---

## Fitur Utama

- **Obsidian Liquid UI (True OLED Black)** — Desain gelap orisinal `#050507` / `#0A0A0C` dengan aksen monokrom silver dan permukaan *glass* adaptif yang nyaman di mata dan hemat daya layar AMOLED.
- **Dynamic Island Pintar (`DeviceIslandDetector.kt`)** — Otomatis mendeteksi kapsul bawaan HP (**Xiaomi HyperOS**, **Realme Mini Capsule**, **OPPO Fluid Cloud**, **Samsung Now Bar**, **vivo/iQOO Atomic Island**, **OnePlus Live Alerts**) dan membaca posisi `DisplayCutout` kamera depan agar tidak dobel atau menutupi layar.
- **Auto-Hide Saat Main Game (`GameModeDetector.kt`)** — Otomatis menyembunyikan overlay Dynamic Island ketika game dibuka, sementara musik tetap berjalan lancar di latar belakang.
- **Audio Engine Media3 (Anti-Pause & Ringan)** — Mendukung pemutaran latar belakang, notifikasi media & layar kunci, cache audio offline, serta manajemen baterai ringan.
- **Hemat Data & Kualitas Adaptif** — Pilihan kualitas streaming efisien (Opus/AAC) dan cache offline agar penggunaan kuota tetap minim tanpa mengorbankan kejernihan suara.
- **Smart Queue & Lirik Tersinkronisasi** — Antrean pintar yang menyesuaikan genre/vibe lagu sebelumnya serta dukungan lirik sinkron real-time.
- **Multi-Source & Viral Discovery** — Beranda dinamis dengan lagu-lagu viral terkini dan pencarian lengkap.

## Struktur Proyek

| Modul | Deskripsi |
| --- | --- |
| `androidApp` | Aplikasi Android native (Jetpack Compose + Media3) & fitur `com.soundway.features` |
| `shared` | Logika, model, jaringan, UI bersama, dan katalog string (`values/strings.xml`) |
| `desktopApp` | Klien desktop (JVM) |
| `iosApp` | Klien iOS |
| `opusDecoder` | Decoder audio libopus ringan |

## Build Android via GitHub Actions

1. Buka tab **Actions** di repository GitHub ini.
2. Pilih workflow **`build-android.yml`** atau **`release.yml`**.
3. Klik **Run workflow** pada branch `main`.

## Lisensi

Proyek ini dirilis di bawah lisensi **GPL-3.0**. Lihat file [LICENSE](LICENSE) untuk detail lengkap.
