# Car Thing setup on Windows

## Identify your unit

Bring the Car Thing, a USB-C **data** cable, your Windows PC, and your iPhone. The original Car Thing model is **YX5H6679**. Look for the model marking on the back. [Spotify Car Thing manual](https://documents.cdn.ifixit.com/JAXvRZkdchKhj3mT.pdf)

1. Plug it into a direct USB port on the PC normally. Note the screen it settles on. A BridgeThing launcher means you can go to pairing. If it shows **Car Thing is discontinued and no longer operational** after powering up on the original car adapter, the unit has booted Spotify's stock software. On other firmware, record the version shown in its settings if available.
2. In Windows, right-click **Start** and open **Device Manager**. Check for a change when you unplug and reconnect it once. You can also compare the output of this read-only PowerShell command before and after connection.

   ```powershell
   pnputil /enum-devices /connected /bus USB
   ```

3. If both the screen and device list stay unchanged, try another data cable and a different direct USB port. A cable that charges your phone can still lack data wires. Some firmware boots normally without presenting a useful Windows USB interface, so record what the screen shows.

A full firmware reinstallation can erase settings and pairing. Keep any trusted backup you already have and note the installed version first. The discontinued original Spotify service remains unavailable even if the original image boots. I found no manufacturer-supported route from stock firmware to BridgeThing. Roadline's installation process starts with an already compatible BridgeThing device.

## Pair the iPhone

1. On an iPhone running iOS 18 or later, install **TestFlight** from the App Store. Open the [BridgeThing TestFlight invitation](https://testflight.apple.com/join/PJHyDqZn) on the phone. Tap **Accept** or **Install** when offered.
2. Turn on Bluetooth. If the phone doesn't see the device, open **Settings → Bluetooth → Make Discoverable** on the Car Thing.
3. Open the iPhone companion app. Pick the displayed Car Thing name and follow the pairing prompts.
4. Choose Spotify as the music provider and complete sign-in in the companion. Open Spotify, start a track, and confirm BridgeThing shows its title and can pause and resume it. Audio should play through your phone's selected output.
5. Use **Open BridgeThing on reconnect** in BridgeThing's device settings if you want it to open the iPhone app when the unit powers up. With it disabled, iOS controls the timing of background reconnects. Test with the phone locked. [Pairing](https://bridgething.com/docs/getting-started/) · [Reconnect setting](https://bridgething.com/docs/faq/)

BridgeThing's stable release reviewed was **0.17.1 + image 0.2.6**. On a unit already running BridgeThing, use its companion for ordinary firmware updates and take note of any error before retrying. The upstream releases describe dual-slot rollback. [BridgeThing releases](https://bridgething.com/releases/)

## Install or update Roadline

1. Open PowerShell in the project folder and run `npm install` and `npm run build`.
2. Run `node scripts/make-catalog.mjs https://your-host.example/roadline/` with the real HTTPS directory you control. You can pass your release repository URL as a second argument. The command writes `dist/catalog.json`, copies `dist/roadline-icon.svg`, and calculates the app ZIP's hash. Publish the catalog, icon, and ZIP together. BridgeThing expects `Access-Control-Allow-Origin: *` for the catalog and ZIP.
3. In the BridgeThing companion, add the catalog URL as an app source and install **Roadline**. Open it from the device launcher.
4. To update the app, keep its manifest ID and source and increment the version in `manifest.json`, `package.json`, and `web/src/model.js`. Rebuild and update the catalog. [BridgeThing publishing guide](https://bridgething.com/docs/publishing-apps/)

## Test on the bench before mounting

| Test | Expected result |
| --- | --- |
| Screen and touch | Tap the moon beside Settings to toggle the black theme. On Now Playing, swipe left for the next track and right to restart or play the previous track. |
| Dial and Back | The physical Back button opens Library from Now Playing and returns to Now Playing from Library or Queue. Turn the dial to scroll horizontally through playlist covers, vertically through tracks in a playlist or Queue, and to adjust volume on Now Playing. Press the dial to open a playlist or play the highlighted track. After starting a playlist track, skip forward to check that playback stays in the playlist. |
| Presets | Tap all four buttons. Hold a button to assign a highlighted item or current named context, then restart and confirm it persists. |
| Locked iPhone and restart | Turn the Car Thing off and back on with the iPhone locked. Repeat with the companion in the background and the car audio connected. |
| Connection and Spotify session loss | Drop the Bluetooth or network connection briefly. The display should clear live artwork and track data. Restore the connection and confirm the latest track appears. Complete a fresh Spotify sign-in in the companion if needed. |
| Brightness and microphone | Test automatic brightness in BridgeThing. In Roadline, open Settings and select Voice control. Say "next track" once listening starts, then tap again to finish. Test "show queue" to check Roadline's voice navigation. |
| Car audio | While parked, test play, pause, skip, and unplugging the Car Thing. Audio should stay on the iPhone or car route. |

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| **Use Adapter** screen when connected to a PC | The screen confirms the device is getting power. To check whether it boots normally, use the included USB-A to USB-C cable and original car adapter in a working 12 V outlet while parked. Check Device Manager with the Car Thing connected directly to Windows to verify USB detection. [Spotify power instructions](https://documents.cdn.ifixit.com/JAXvRZkdchKhj3mT.pdf#page=11) |
| Phone won't pair | Enable Bluetooth, foreground the companion app, and make the Car Thing discoverable. If the bond is stuck, forget it on both devices and pair again. |
| Stale or missing title | Start a track in Spotify and verify BridgeThing's own player. Roadline reads the same service. |
| Dial doesn't change volume | Play a song through the iPhone speaker and test the dial on Now Playing. Then repeat with your car connected. The car may control the volume on its own audio route. |
| Wrong hardware buttons | The current mapping consumes arrows or wheel events, Enter, F1–F4 and common Back keys. The actual events from your device's firmware still need checking. |
| App installation fails | Check the HTTPS source, cross-origin header, ZIP checksum, and installed BridgeThing version. |
| Simulator won't load | Open `dist/Roadline-Simulator.html` in Chrome or Edge. If using the development server, keep the terminal running and open the URL it prints. Set `$env:ROADLINE_PORT=4181` before restarting if port 4180 is occupied. |
