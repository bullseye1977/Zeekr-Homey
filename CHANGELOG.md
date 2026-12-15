# Changelog

All notable changes to the unofficial Zeekr app for Homey are recorded here. This is a
non-commercial, community proof of concept and is not affiliated with Zeekr.

## [0.1.15] - 2026-12-15

### Changed
- Use the standard thermostat modes for `thermostat_mode` (instead of a restricted Off/Heat/Cool
  list), so Homey is more likely to render the native thermostat dial with its heating/cooling
  colour rather than a plain selector.

## [0.1.14] - 2026-12-15

### Added
- **Coloured climate dial.** Added a `thermostat_mode` capability so the temperature dial shows the
  climate state at a glance: warm (orange/red) while heating, blue while cooling, grey when off.
  Heating vs cooling is inferred from the target versus the cabin temperature. The mode is also
  tappable (Off / Heating / Cooling) to control the car's climate directly from the dial.

## [0.1.13] - 2026-12-15

### Fixed
- **Climate temperature from a flow was ignored** (issue #1). A decimal temperature entered in a
  locale that uses a comma (e.g. `21,5`) arrived as a string and was parsed as `NaN`, so the action
  silently fell back to the last-used temperature. Flow numbers are now parsed locale-tolerantly
  (comma or dot), and the configured value is only replaced by a fallback when it is genuinely
  absent.
- **"Set temperature" now sticks.** Setting the target temperature from a flow while climate is off
  now stores the value, so the next climate start uses it (previously it could keep the old value).

## [0.1.12] - 2026-12-12

### Removed
- Temporary climate-block diagnostic capability (`zeekr_debug`) and its code. It confirmed the
  car's cloud carries an `exteriorTemp` field but always leaves it empty (while `interiorTemp`
  is populated), so no outside-temperature capability is added — the car does not report it.

## [0.1.11] - 2026-12-12

### Changed
- Temporary climate-block diagnostic reordered so the outside-temperature value is shown first
  (previously the field-name list filled the debug readout and hid the actual value). Used to
  confirm whether the car's cloud reports an exterior temperature.

### Added (0.1.9)
- **Location capability (`zeekr_location`).** The car's GPS position ("lat,lon") is now exposed as a
  device value and as a token on the `status_updated` trigger, so an ABRP live-data link keeps its
  position while driving.

## [0.1.7] - 2026-12-11

### Added
- **Adaptive polling.** While the car is in use (driving or charging) the app now refreshes every
  1 minute, and falls back to the configured interval (default 5 min) when parked. Keeps Homey and
  an ABRP live-data link fresh during a trip without constant polling while parked.

## [0.1.6] - 2026-12-07

### Added
- **More one-tap device buttons:** open frunk, open/close charge lid, start/stop charging, and
  flash lights. (Flow actions for these remain available too.)

## [0.1.5] - 2026-12-07

### Added
- **One-tap buttons on the device page** for opening the tailgate and opening / closing / venting
  the windows, so you no longer need a flow for these. The existing flow actions stay available too.

## [0.1.4] - 2026-12-07

### Removed
- The temporary "Debug (temp)" tile and the "Outside temperature" tile. The Zeekr cloud does not
  report an outside temperature for this vehicle (the official OpenZeekr app does not show one
  either), so the tile only ever showed "-". For temperature-based flows, use a weather app or an
  outdoor sensor in Homey instead. Both tiles are also removed from already-paired devices on update.

## [0.1.3] - 2026-12-07

### Changed
- **New original app icon and device image** — a minimalist EV-car-with-charge-bolt badge. It is an
  independent design, deliberately not based on any car manufacturer's logo or trademark.

## [0.1.2] - 2026-12-07

### Added
- **More controls (flow actions):** open windows (next to close/vent), open/close sunroof and
  sunshade, open the frunk (front trunk), open/close the charge lid, cabin ventilation on/off, and
  fridge on/off (with a target temperature). Availability depends on your model.
- **More read-outs (device tiles):** tyre pressure, time-to-full while charging, and a dedicated
  "charging cable connected" value.

### Note
- Some commands are model- or market-gated (the car may refuse them, or only in a certain state).
  Tyre values are shown as reported by the car; the unit/scale may vary per model.

## [0.1.1] - 2026-12-07

### Fixed
- **Sign-in works again (Zeekr login outage of 2 December 2026).** Zeekr's user-center gateway
  started rejecting the old app identity, so logging in failed with an internal "user check" error.
  The app now presents a current app version (1.6.0) and a real device name (`Pixel 7`) instead of
  the old version and the emulator placeholder the gateway began blocking. Mirrors the fix in
  OpenZeekr 0.3.1. **If your sign-in stopped working, update to this version.**

## [0.1.0] - 2026-11-18

### Added
- First release — a Homey Pro (2023) app that controls and reads out a Zeekr car over the Zeekr
  cloud, ported from [OpenZeekr](https://github.com/borconi/openzeekr) (MIT).
- **Vehicle device:** battery %, range, charging state + charging power (kW), locked/unlocked,
  doors/trunk/windows open, interior & exterior temperature, odometer, with automatic status
  polling (interval configurable, default 5 min).
- **Flow actions:** start climate (preheat/cool with temperature + duration), defrost, seat
  heating/ventilation per seat, steering-wheel heating, start/stop charging, set charge limit,
  battery preconditioning, windows, tailgate, lights/horn, sentry mode, refresh status.
- **Flow triggers:** charging started/stopped, cable connected/disconnected, climate on/off,
  range changed, status updated, command failed.
- **Flow conditions:** is charging, cable connected, climate on, battery above/below X %,
  range above/below X km.
- **Settings page** for the Zeekr account and the six app keys, with a "Test login" button.
- **`tools/extract-keys.js`** — extracts the six required keys from the official OpenZeekr
  release APK (no root or Frida).

[0.1.1]: https://github.com/bullseye1977/Zeekr-Homey/releases/tag/v0.1.1
[0.1.0]: https://github.com/bullseye1977/Zeekr-Homey/releases/tag/v0.1.0

[0.1.2]: https://github.com/bullseye1977/Zeekr-Homey/releases/tag/v0.1.2
[0.1.3]: https://github.com/bullseye1977/Zeekr-Homey/releases/tag/v0.1.3
[0.1.4]: https://github.com/bullseye1977/Zeekr-Homey/releases/tag/v0.1.4
[0.1.5]: https://github.com/bullseye1977/Zeekr-Homey/releases/tag/v0.1.5
[0.1.6]: https://github.com/bullseye1977/Zeekr-Homey/releases/tag/v0.1.6
[0.1.7]: https://github.com/bullseye1977/Zeekr-Homey/releases/tag/v0.1.7
[0.1.9]: https://github.com/bullseye1977/Zeekr-Homey/releases/tag/v0.1.9
