# YouTube Force Hardware Codec (Disable AV1)

A lightweight, zero-dependency userscript for **Tampermonkey**, **Violentmonkey**, and **Greasemonkey** that forces YouTube to serve the best hardware-accelerated video codec supported by your laptop's GPU instead of CPU-heavy **AV1 (`av01`)**.

---

## 💻 Hardware Analysis for This Laptop

| Component | Specification |
| :--- | :--- |
| **GPU** | **Intel UHD Graphics 620** (Whiskey Lake-U GT2, Gen 9.5) |
| **VA-API Driver** | `intel-media-va-driver-non-free` (`iHD`) |
| **H.264 (AVC)** | ✅ **Hardware Decoded** (Baseline, Main, High up to 4K) |
| **VP8** | ✅ **Hardware Decoded** |
| **HEVC (H.265)** | ✅ **Hardware Decoded** (8-bit and 10-bit up to 4K) |
| **VP9** | ✅ **Hardware Decoded** (Profile 0 8-bit & Profile 2 10-bit HDR up to 4K @ 60fps) |
| **AV1 (`av01`)** | ❌ **No Hardware Decode** (Software CPU decode only) |

### Why AV1 Causes Issues on This Laptop
Intel did not introduce hardware ASIC decoders for AV1 until 11th Gen Tiger Lake (Gen 12 Xe). On 8th Gen Whiskey Lake (UHD 620), web browsers (like Firefox and Chrome) fall back to **software CPU decoding** (`libdav1d`). Software decoding AV1 streams (especially at 1080p60, 1440p, or 4K) causes:
- 50%–100% CPU core utilization
- Laptop fan spin-up and thermal throttling
- Dropped frames and video stuttering
- Severe battery drain

### Why VP9 is the Optimal Codec for YouTube
YouTube serves videos in AV1, VP9, and H.264:
- **AV1 (`av01`)**: No HW support on this laptop.
- **VP9 (`vp09`)**: **Fully hardware accelerated** on Intel UHD 620 up to 4K 60fps! YouTube provides full 1080p, 1440p (2K), and 2160p (4K) streams with high bitrates in VP9.
- **H.264 (`avc1`)**: Fully hardware accelerated, but YouTube caps H.264 at 1080p (no 1440p or 4K available in H.264).

By blocking `av01`, YouTube automatically serves hardware-accelerated **VP9** (or H.264), shifting 100% of the video decoding workload to the Intel GPU while your CPU stays idle and cool.

---

## ✨ Features

- **Automatic Best Hardware Codec Selection**: Blocks `av01` across all browser media APIs (`MediaSource.isTypeSupported`, `HTMLMediaElement.canPlayType`, and `navigator.mediaCapabilities.decodingInfo`).
- **Real-Time Codec Detection**: Intercepts MediaSource source buffers to detect and display the exact video codec YouTube is currently streaming.
- **Interactive UI**: Adds a sleek `[HW]` button directly into YouTube's player control bar (next to Settings).
- **Keyboard Shortcut**: Press `Alt + H` anywhere on YouTube to open the Hardware Codec Control modal.
- **Multiple Operational Modes**:
  1. **Best Hardware Codec (Recommended)**: Blocks AV1, enabling hardware-decoded VP9 (up to 4K 60fps) and H.264.
  2. **Force Pure H.264**: Blocks AV1 and VP9, restricting YouTube to pure H.264/AVC (1080p max) for lowest power consumption.
  3. **Force H.264 (30fps Cap)**: Blocks 60fps video streams for maximum battery conservation.
  4. **YouTube Default**: Disables blocking to allow native YouTube behavior.
- **SPA Resilient**: Works seamlessly across single-page application (SPA) navigations on YouTube without page reloads.

---

## 🚀 Installation

### Option 1: Direct Install in Tampermonkey (Recommended)
1. Install the **Tampermonkey** extension in your browser:
   - [Tampermonkey for Firefox](https://addons.mozilla.org/firefox/addon/tampermonkey/)
   - [Tampermonkey for Chrome](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)
2. Open the file [`youtube-force-hardware-codec.user.js`](./youtube-force-hardware-codec.user.js) in your browser, or:
   - Click the Tampermonkey icon in your browser toolbar -> **Create a new script**.
   - Copy the entire contents of [`youtube-force-hardware-codec.user.js`](./youtube-force-hardware-codec.user.js) and paste it into the editor.
   - Press `Ctrl + S` to save.

---

## 🔍 How to Verify Hardware Acceleration

### 1. YouTube Stats for Nerds
1. Open any YouTube video (e.g. 1080p or 4K).
2. Right-click the video player and select **Stats for nerds**.
3. Look at the **Codecs** line:
   - **Before**: `av01.0...` (Software CPU decoding)
   - **After**: `vp09.00...` or `avc1...` (Hardware decoding)

### 2. Verify with `intel_gpu_top`
Your laptop has `intel-gpu-tools` installed. Run the following command in a terminal:
```bash
sudo intel_gpu_top
```
While playing a YouTube video:
- The **Video** (and **VideoEnhance**) engine will show active utilization (e.g., 15%–35%).
- Your CPU core usage will drop from 60–100% down to under 10%.

---

## ⚙️ Configuration & Controls

- Click the **[HW]** button in the bottom right of the YouTube player (next to the gear icon), or press **`Alt + H`** on your keyboard.
- Select your desired mode and click **Save & Reload Video**.
- Settings persist across browser restarts in `localStorage`.
