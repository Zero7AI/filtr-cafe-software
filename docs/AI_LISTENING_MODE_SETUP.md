# FILTR AI Listening Mode — Google Drive Upload Setup

The Android app's **AI Listening Mode** (Top-Bar Mic or 7-Tap Mic) and the Web Admin Portal's **AI Feedback** recorder are pre-configured to upload recordings directly to `admin@zero7.space`'s Google Drive folder hierarchy:

- **Google Drive Path:** `My Drive / FILTR_COFFEE / application / FILTR_AI_Listening_Recordings`
  - `FILTR_COFFEE` ID: `1Vnnfb53iC4OKh2p7TVX4YXeZ8ow7A67w`
  - `application` ID: `19ya48U574goehDsk6DKA7MAf9DAQNg1e`
  - `FILTR_AI_Listening_Recordings` (Inbox) ID: `1GS7YiL3xt18Q1DCN3WmheKwKf-6NrtDB`
  - `processed` ID: `10G1LeJLV1NXA4nkAUNjqGcwe6q4NRCxz`
- **Default Deployed Web App URL:**
  `https://script.google.com/macros/s/AKfycbxXjg6POvBPOO4wyN3t-o_V79B4tvWhgKlZTUQjI81oHakLjFEc-IFck6h5GCRs_ZPiEg/exec`

## Overriding the URL (Optional)
- **Android:** **Settings → Sync & Database Settings → AI Listening Drive Upload URL** (defaults automatically to the deployed Web App URL above).
- **Web Admin Portal:** Click the gear icon next to **AI Feedback** in the top bar (or set `NEXT_PUBLIC_AI_LISTENING_UPLOAD_URL`).

## Using AI Listening Mode
1. **Android:** Tap the **Mic** icon in the top bar (or tap the floating Mic button **7 times** on New Order), grant screen capture, navigate & speak, then tap **Stop**. Any pending recordings can also be retried from **Settings → Retry Pending Uploads**.
2. **Web / Laptop:** Click **AI Feedback** in the top bar (or use the **Mobile App View** page in the left sidebar), navigate & speak, then click **Stop & Save**.
