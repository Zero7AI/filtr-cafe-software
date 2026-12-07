# FILTR AI Listening Mode — Google Drive Upload Setup

This guide connects the Android app's **7-Tap AI Listening Mode** to your Google Drive folder (`FILTR_AI_Listening_Recordings`, ID: `1GS7YiL3xt18Q1DCN3WmheKwKf-6NrtDB`) via a lightweight Google Apps Script resumable upload bridge.

## 1. Deploy the Apps Script Web App
1. Open [script.google.com](https://script.google.com) signed in as **`admin@zero7.space`** and create a **New Project** (e.g., `FILTR AI Listening Upload Bridge`).
2. Paste the contents of [`apps_script_ai_listening_upload.gs`](./apps_script_ai_listening_upload.gs) into `Code.gs` and save.
3. Click **Deploy -> New deployment -> Web app**:
   - **Execute as**: `Me (admin@zero7.space)`
   - **Who has access**: `Anyone`
   - Authorize the Drive permission prompt when asked, then copy the generated **Web app URL** (`https://script.google.com/macros/s/.../exec`).

## 2. Configure the Android App
Set the Web App URL in **either** place:
- **In-App Settings (Recommended for existing installs):** Open **Settings -> Sync & Database Settings -> AI Listening Drive Upload URL**, paste the Web App URL, and tap **Save**.
- **Build-Time `.env`:** Add `AI_LISTENING_UPLOAD_URL=https://script.google.com/macros/s/.../exec` to `.env` before building the APK.

## 3. Using AI Listening Mode on the POS
1. Switch to **Admin** mode and go to the **New Order (Billing)** tab.
2. **Tap the floating Mic button 7 times rapidly** to enter AI Listening Mode and grant the screen-capture permission.
3. Navigate anywhere in the app while speaking your update requests — every tap and drag renders a disappearing red/orange marker in the recording.
4. Tap the **same bottom-right floating Stop button** to finish. The MP4 is saved locally first and uploaded in 2 MB chunks directly to `FILTR_AI_Listening_Recordings` in Google Drive (and retained locally for retry if offline).
5. Processed recordings are moved automatically into `FILTR_AI_Listening_Recordings/processed` (`10G1LeJLV1NXA4nkAUNjqGcwe6q4NRCxz`).
