# Changelog

## 0.9.1

- Redraw the Settings gear and optically align the Now Playing title with the playlist or album and artist.
- Press the dial to finish voice capture immediately. Handle BridgeThing’s display intents as they arrive.
- Recognize more parking phrases and add an assignable one-press Save parking preset. Sync saved spots to the iPhone in the background.

## 0.9.0

- Show listening, the recognized phrase, and the result in Roadline’s voice panel.
- Use voice for playback, shuffle, volume, Spotify search, named music, Roadline shortcuts, and saving parking.
- Assign push-to-talk to a hardware preset or use it from Roadline’s Settings.

## 0.8.6

- Show a Now Playing screenshot on the BridgeThing store card and app page.
- Show only this release’s notes in BridgeThing. The full changelog is available in the Roadline repository.

## 0.8.5

- Clear touchscreen button focus after tapping so pressing the dial does not highlight that button.
- Return to the playlist browser when pressing Back from a playlist.
- Enlarge the Now Playing buttons and thicken the playback progress bar.

## 0.8.4

- Turn Shuffle green when Spotify reports it is on and keep the dot in sync with playback.
- Apply live track updates and refresh playback on reconnect to recover from stale Now Playing information.

## 0.8.3

- Keep the selected parking section visible and show the saved ramp details in the confirmation.
- Increase song title, artist, row, and artwork sizes in playlists and Queue.

## 0.8.2

- Press Preset 4, then press the dial to save parking. Roadline returns to the previous screen after saving.
- Enlarge the Parking controls and use soft highlights for focused buttons.
- Update the store description and include a version history in the release notes.

## 0.8.1

- Move Parking to physical Preset 4. Keep existing custom preset assignments.
- Highlight the selected playlist card or track row with a subdued fill.
- Use Spotify track artwork inside playlists and enable jumping to a track by tapping it in Queue.

## 0.8.0

- Open Parking directly from Now Playing. Save a GPS pin or ramp level and section, then view the spot in Roadline's iPhone settings.
- Remove built-in directions, map tiles, destination search, and Stadia Maps setup.

## 0.7.0

- Start a Roadline route from the BridgeThing iPhone app. Show clearer turn arrows and GPS status on the Car Thing.
- Save a parked location with quick controls for ramp level and section. View the saved spot in Roadline's iPhone settings.
- Move playlist or album above the song title and artist below. Enlarge the transport controls and show a dot under active Shuffle.
- Show available covers in the queue and playlist tracks. Fetch upcoming covers early and keep the last cover visible while the next one loads.
- Select the first item when opening Queue. Use smaller dial volume steps when the connected output reports its volume and supports absolute control.

## 0.6.0

- Add a live Maps screen with place search, visual driving directions, ETA, and remaining trip time and distance.
- Recalculate directions after a missed turn using the iPhone's GPS. Navigation continues when returning to Now Playing.
- Use a personal Stadia Maps key from the BridgeThing companion for live maps and routes. The simulator includes a sample trip with a missed-turn control.

## 0.5.1

- Enlarge Messages banners, with room for three lines of the preview.
- Play a short message alert through BridgeThing when the companion supports a tone or speech.
- Move the caller's name and avatar to the left and use larger call controls and duration on the right.

## 0.5.0

- Show incoming calls with the caller's name and Accept and Decline buttons. Show the duration and an End call button during an ongoing call.
- Display dismissible iPhone Messages banners while Roadline is open. Turn them off in Settings.

## 0.4.2

- Show the playlist name below the track title when playing from a Spotify playlist. Use the album name when no playlist name is available.

## 0.4.1

- Center the Now Playing artwork and track details above the playback controls. Float the dark-mode and Settings buttons in the corner.

## 0.4.0

- Browse Spotify playlists in a single horizontal row of covers, with Spotify order, A–Z, and Z–A sorting. Open a playlist to scroll and play its tracks in order.
- Scroll Queue with the dial and use Back to return to Now Playing. The dial controls volume on Now Playing.
- Swipe left or right on Now Playing to use the next or previous track controls. Toggle the black theme with the moon next to Settings.

## 0.3.1

- Keep only Settings in the Now Playing header and place Queue after Next Track. Move push-to-talk into Settings.
- Use the physical Back button to switch between Now Playing and Library. The dial scrolls Library and controls volume on Now Playing and Queue.

## 0.3.0

- Put the cover on the left, with artist, track, and album on the right and four transport controls below.
- Tint Now Playing from the artwork and add an optional black Night Mode.
- Match BridgeThing's library request and error formats, allow slower responses, and show actionable errors.
- Add BridgeThing voice capture and display intents through the microphone button.

## 0.2.0

- Simplified Now Playing with larger track text, artwork, and icon controls. Presets are available from the hardware buttons and Settings.
- Open saved Spotify playlists directly and browse Liked Songs, albums, artists, and podcasts. Open a collection to play an individual track in context.
- Send dial turns through BridgeThing's relative volume controls even when Spotify does not report a volume percentage.

## 0.1.0

- Added an offline browser simulator with an 800 × 480 display, simulated dial and preset buttons, and connection scenarios.
- Added Now Playing, library browsing and search, Liked Songs, recent tracks, queue controls, and playback device selection.
- Added configurable presets, Driving Mode, accent and motion preferences, brightness controls, and a paused-state clock.
- Added the BridgeThing device adapter and Windows setup and packaging instructions.
- Physical playback, buttons, microphone, and power-cycle behavior still need a bench test.
