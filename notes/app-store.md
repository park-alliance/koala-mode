# App Store launch and native iOS features

Sign in with Apple is in `sign-in-setup.md`; Delete account is in `tools.md`.

- App Store launch (Dec 21 plan, "Koala Mode App Store launch plan" doc,
  https://claude.ai/artifact/22Cd1BiGdfQB2q1WJwMBQD): wrap with Capacitor 8
  (files bundled, not the Pages URL), custom HealthKit plugin (bodyweight
  read/write, workout + nutrition write), add Delete account and Sign in
  with Apple, privacy.html + support.html, TestFlight, then submit. Needs
  Joseph's Mac/Xcode 26 and Apple accounts. Web prep shipped (Dec 21):
  Delete account + Account section on Tools > Data, Sign in with Apple
  (hidden until set up in Firebase), privacy.html / support.html. Theme swap
  waits: Joseph wants to keep the Christmas theme for now
- Native iOS features after launch (Dec 21 plan, "Koala Mode: Apple Health
  and iOS features plan" doc, https://claude.ai/artifact/D5jmoyQA8f1yCBJA4u2wAW;
  mockups in project files, previews/ios-features): v1.1 = rest timer as a
  Live Activity + AlarmKit alarm (Lock Screen, Dynamic Island, Watch) and a
  Start rest control; v1.2 = workout Live Activity, 4 widgets, Siri actions,
  live HealthKit session; Watch app later. Native-only, needs the Mac
- Listing draft and gap check (Dec 22, doc "Koala Mode App Store listing",
  linked from the App Store thread). What changed since the Dec 21 plan:
  Capacitor 9 is current (needs Xcode 27, Node 24, iOS 16+), uploads must use
  the iOS 27 SDK from April 2027, the age rating will be 9+ (calorie tracking
  and exercise count as "Health or Wellness Topics"), and Apple wants a real
  email, phone or address on the support page, so GitHub issues alone may not
  pass. Build with the iOS 27.0 SDK: 27.1 adds required iPhone Duo screenshots
  from April 2027
- Before submitting, in this repo: drop "The iPhone app (coming later)" from
  privacy.html, set `APPLE_SIGN_IN_ENABLED`, bundle the Firebase scripts, swap
  the sign-in popups for native ones, a 1024 px icon with no transparency or cap
- Store screenshots: `scripts/store-screenshots/shoot.js` takes all six in both
  iPhone sizes from the current app with made-up data (`demo-data.js`), no
  sign-in or network. Rerun it after a design change; the options are at the top
  of the file. If a tap target moved, fix that picture's steps in `SHOTS`. It
  hides the Christmas header and cap unless given `--seasonal`. Take the final
  set on a Mac so the text is in Apple's font. No koala art in the captions:
  Joseph is drawing his own
