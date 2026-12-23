# ISR app (iPhone + Android)

Hybrid app: a [Capacitor](https://capacitorjs.com) shell that opens https://ibizastardustradio.com, plus the native
parts a website can't do on a phone. It replaces the RadioKing app in both stores (Dragan, 18.12.2026), so it uses the
existing store listings:

- Google Play: `com.icreo.ibizastardustradio1` (Dragan's Play Console account)
- App Store: app id 6444895307 (Dragan's Apple Developer account). **The bundle id still has to be copied from
  App Store Connect** into `ios/App/App.xcodeproj/project.pbxproj` (`PRODUCT_BUNDLE_IDENTIFIER`, now a placeholder).

## What is native
- **Push messages** (Firebase Cloud Messaging, project `isr-chat`; iPhone through Apple's push service):
  `../app-bridge.js` asks for permission on first start, lists the device in Firestore `appDevices/{token}`, and
  makes the website's Follow button and the Mission Control community notifications use the native token.
  Senders: `scripts/notify_followers.py`, `scripts/community_push.py`, message format in `scripts/app_push.py`.
- **Radio in the background**: iPhone `UIBackgroundModes audio` + `AVAudioSession .playback` (AppDelegate.swift),
  lock screen player from `navigator.mediaSession` (index.html). Android: `ListeningService` (foreground service with
  a "Now playing" notification and Pause button), started by the site's player through the `IsrAudio` plugin.
- Offline page (`www/offline.html`), app icon, splash screen.

Every change to the website is in the app right away. Only changes in this folder need a new store version.

## Still to do before the first store version
1. Firebase console → project `isr-chat` → add Android app `com.icreo.ibizastardustradio1` and the iOS app (bundle id
   from App Store Connect). `google-services.json` → GitHub secret `GOOGLE_SERVICES_JSON`;
   `GoogleService-Info.plist` → `ios/App/App/`.
2. Apple Developer → Keys → APNs key (.p8) → Firebase → Cloud Messaging → Apple app configuration.
3. App icon + splash from the ISR logo (`npx @capacitor/assets generate`).
4. Android `versionCode` higher than RadioKing's last one (Play Console → App bundle explorer). Signing: Play App
   Signing stays; a new upload key is registered in Play Console (Setup → App integrity → Upload key reset).
5. iOS build + TestFlight through a macOS GitHub runner or Codemagic (no Mac of Dragan's needed).

## Build locally
```
cd app && npm ci && npx cap sync      # Node 24+
npx cap open android                  # Android Studio
npx cap open ios                      # Xcode (Mac)
```
Test APK without a computer: GitHub → Actions → "ISR app (Android test build)" → Artifacts.
