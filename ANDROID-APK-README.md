# Vela Android APK build

This project packages the existing Vela React app in a Capacitor Android shell.

- Android app label: **Vela**
- Android application ID: `com.vela.assistant`
- Live app/backend origin: `https://l-t-r-o-n.netlify.app`
- APK output name in GitHub Actions: download the `Vela-APK` artifact; the file inside is `app-debug.apk`.

## Build the APK for free with GitHub Actions

1. Upload the contents of this ZIP to the root of your GitHub repository (the repository should contain `package.json`, `src/`, `netlify/`, and `capacitor.config.ts` at its top level).
2. Commit/push the files to the `main` branch.
3. In GitHub, open **Actions** → **Build Vela Android APK** → **Run workflow**.
4. Wait for the workflow to finish successfully.
5. Open the completed run and download the **Vela-APK** artifact. Extract `app-debug.apk` and install it on your Android phone. If Android asks, allow installation from that file manager/browser.

The workflow builds a debug-signed APK, which is installable for testing and personal use. It is not a Play Store release-signed APK.

## Important notes

- The Android shell loads the live Netlify site, so the deployed site and `/api/*` backend must remain available. Website changes deployed to Netlify will appear in the app without rebuilding the APK.
- This project archive does not contain Netlify secrets. Do not put Anthropic/API keys in the Android app; they belong in Netlify's server-side environment.
- The app uses the browser Web Speech API. Microphone permission is declared for Android, but speech recognition support can vary by Android System WebView version/device. Typing remains available if voice recognition is not exposed by the WebView.
- The GitHub Actions workflow must be enabled for the repository. No signing passwords or paid Android build service are required for this debug APK.
