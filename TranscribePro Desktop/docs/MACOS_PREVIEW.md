# Apple Silicon macOS preview

Live two-way call audio is pending Mac hardware testing.

The preview targets Apple Silicon with macOS 14 or later. To build it, use an
Apple Silicon Mac with Node.js 22, Xcode Command Line Tools and `pkg-config`.
Run `npm ci` and `npm run dist:mac` from the desktop project directory. The
DMG goes to `release/mac-arm64/`. The GitHub Actions workflow **Apple Silicon
Desktop Preview** can also build a test artifact on a macOS arm64 runner.
The preview is ad hoc signed. Public distribution requires Developer ID signing
and notarization.

## Set up the call

Install **BlackHole 2ch** and **BlackHole 16ch** from the
[BlackHole project](https://github.com/ExistentialAudio/BlackHole). Grant
TranscribePro and the call app access to the microphone in System Settings.

| Audio path | TranscribePro | Call app |
|---|---|---|
| Their speech into TranscribePro | Listen input: BlackHole 16ch | Speaker: a Multi-Output Device containing BlackHole 16ch and headphones |
| Your French translation into the call | Physical microphone in, BlackHole 2ch out | Microphone: BlackHole 2ch |

Create the Multi-Output Device in Audio MIDI Setup and select it as the call
app's speaker. For calls in apps that follow the system output, select it as
the system output. Keep BlackHole 2ch separate from the Multi-Output Device.
Use headphones to prevent the physical microphone from picking up the call.

## Verify on a Mac

1. Start **Listen** and have a remote participant speak. Confirm the captions
   follow the participant's speech.
2. Set **Speak** to Chinese → French and select Edge or Google for TTS. Start
   speaking with the physical microphone. Use a longer sentence to verify
   that French playback starts before the synthesis stream finishes.
3. Have the remote participant confirm they can hear French. Verify you hear
   the participant through your headphones and that the headphones stay
   silent during local French playback. Confirm the green check appears when
   the sentence plays to completion.
4. With the Mac speaker still available, remove the BlackHole 2ch route
   and confirm the app reports the missing device or fails that sentence
   while the speaker stays silent.

GitHub Actions checks the bundled Python, speech pipeline and DMG integrity.
Real call audio, permissions and device routing require a Mac with both virtual
devices and a second call participant.
