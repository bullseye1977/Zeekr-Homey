'use strict';

const Homey = require('homey');
const { Commands } = require('../../lib/zeekr/commands');
const { parseStatus } = require('../../lib/zeekr/status');
const { LoggedInElsewhereError, ZeekrError } = require('../../lib/zeekr/ZeekrClient');

/** Re-read the status this long after a command, so Homey shows the car's new state. */
const REFRESH_AFTER_COMMAND_MS = [20 * 1000, 75 * 1000];

/**
 * Parse a flow/capability number tolerantly. A Homey `number` argument can arrive as a
 * locale-formatted string ("21,5"), which plain Number() turns into NaN — that previously made
 * the climate action silently fall back to the last-used temperature. Returns null when there is
 * genuinely no value, so callers can tell "absent" apart from a real 0.
 */
function toNum(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.').trim());
  return Number.isFinite(n) ? n : null;
}

class ZeekrDevice extends Homey.Device {
  async onInit() {
    this.vin = this.getData().id;
    this.timers = new Set();
    this.pollTimer = null;
    this.prev = null;

    // Add capabilities introduced after this device was paired, and drop ones that were removed.
    for (const cap of this.driver.manifest.capabilities) {
      if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
    }
    for (const cap of this.getCapabilities()) {
      if (!this.driver.manifest.capabilities.includes(cap)) await this.removeCapability(cap).catch(this.error);
    }
    if (this.getCapabilityValue('target_temperature') == null) {
      await this.setCapabilityValue('target_temperature', 21).catch(this.error);
    }

    this.registerCapabilityListener('locked', async (value) => {
      await this.run(value ? 'lock' : 'unlock', value ? 'lock' : 'unlock');
    });
    this.registerCapabilityListener('zeekr_climate', async (value) => {
      if (value) await this.climateOn(this.getCapabilityValue('target_temperature') || 21, this.getSetting('climate_duration') || 15);
      else await this.climateOff();
    });
    this.registerCapabilityListener('thermostat_mode', async (value) => {
      if (value === 'off') await this.climateOff();
      else await this.climateOn(this.getCapabilityValue('target_temperature') || 21, this.getSetting('climate_duration') || 15);
    });
    this.registerCapabilityListener('target_temperature', async (value) => {
      const t = toNum(value);
      if (t == null) return;
      // Remember the value so the next climate start uses it, even when climate is off now.
      await this.setCapabilityValue('target_temperature', t).catch(this.error);
      // Re-send to the car only when climate is already running.
      if (this.getCapabilityValue('zeekr_climate')) {
        await this.climateOn(t, this.getSetting('climate_duration') || 15);
      }
    });

    // Momentary action buttons on the device page (one-tap, no flow needed).
    const button = (cap, name, builder) => {
      if (!this.hasCapability(cap)) return;
      this.registerCapabilityListener(cap, async () => { await this.run(name, builder); });
    };
    button('zeekr_open_trunk', 'trunk_open', 'trunkOpen');
    button('zeekr_open_frunk', 'front_trunk', 'frontTrunk');
    button('zeekr_open_windows', 'windows_open', 'windowsOpen');
    button('zeekr_close_windows', 'windows_close', 'windowsClose');
    button('zeekr_vent_windows', 'windows_vent', 'windowsVent');
    button('zeekr_open_charge_lid', 'charge_lid_open', 'chargeLidOpen');
    button('zeekr_close_charge_lid', 'charge_lid_close', 'chargeLidClose');
    button('zeekr_charge_start', 'charge_start', 'chargeStart');
    button('zeekr_charge_stop', 'charge_stop', 'chargeStop');
    button('zeekr_flash', 'flash', 'flash');

    this.homey.setTimeout(() => this.poll(), 3000);
  }

  get client() {
    return this.homey.app.client;
  }

  // ---------------------------------------------------------------- polling

  schedulePoll() {
    if (this.pollTimer) this.homey.clearTimeout(this.pollTimer);
    const base = Math.max(1, Number(this.getSetting('poll_interval')) || 5);
    // Adaptive: poll fast (1 min) while the car is in use (driving or charging), so Homey/ABRP stay
    // fresh during a trip; fall back to the configured interval when parked.
    const minutes = this.inUse ? Math.min(1, base) : base;
    this.pollTimer = this.homey.setTimeout(() => this.poll(), minutes * 60 * 1000);
  }

  async poll() {
    try {
      await this.refreshStatus({ interactive: false });
    } catch (err) {
      // already reported via availability/warning
    } finally {
      this.schedulePoll();
    }
  }

  laterRefresh() {
    for (const ms of REFRESH_AFTER_COMMAND_MS) {
      const t = this.homey.setTimeout(() => {
        this.timers.delete(t);
        this.refreshStatus({ interactive: false }).catch(() => {});
      }, ms);
      this.timers.add(t);
    }
  }

  async refreshStatus({ interactive = false } = {}) {
    let raw;
    try {
      raw = await this.client.getStatus(this.vin, { interactive });
    } catch (err) {
      await this.handleError(err);
      throw err;
    }
    if (!this.getAvailable()) await this.setAvailable().catch(this.error);
    await this.unsetWarning().catch(() => {});

    await this.applyStatus(parseStatus(raw));
    return true;
  }

  async handleError(err) {
    this.error(`Zeekr: ${err.message}`);
    if (err instanceof LoggedInElsewhereError) {
      await this.setUnavailable(this.homey.__('device.logged_in_elsewhere')).catch(this.error);
    } else if (err instanceof ZeekrError && err.code === 'CONFIG') {
      await this.setUnavailable(this.homey.__('device.not_configured')).catch(this.error);
    } else {
      await this.setWarning(err.message).catch(() => {});
    }
  }

  async set(cap, value) {
    if (value === null || value === undefined || Number.isNaN(value)) return;
    if (!this.hasCapability(cap)) return;
    if (this.getCapabilityValue(cap) === value) return;
    await this.setCapabilityValue(cap, value).catch(this.error);
  }

  async applyStatus(s) {
    let evState = 'plugged_out';
    if (s.charging) evState = 'plugged_in_charging';
    else if (s.pluggedIn) evState = 'plugged_in';

    // "In use" = charging, or the odometer went up since the last poll, or a non-zero speed.
    // Drives the adaptive poll interval (see schedulePoll).
    const moved = this.prevOdo != null && s.odometer != null && s.odometer > this.prevOdo;
    if (s.odometer != null) this.prevOdo = s.odometer;
    this.inUse = s.charging === true || moved || (s.speed != null && s.speed > 0);

    await this.set('measure_battery', s.soc != null ? Math.max(0, Math.min(100, s.soc)) : null);
    await this.set('zeekr_range', s.range);
    await this.set('ev_charging_state', evState);
    await this.set('zeekr_charge_power', Math.round((s.chargePowerW / 1000) * 10) / 10);
    await this.set('locked', s.locked);
    await this.set('zeekr_climate', s.climateOn);
    await this.set('measure_temperature', s.interiorTemp);
    if (s.climateOn != null) await this.updateThermostatMode(s.climateOn, s.interiorTemp);
    await this.set('alarm_contact.doors', s.anyDoorOpen);
    await this.set('alarm_contact.trunk', s.trunkOpen);
    await this.set('alarm_contact.windows', s.windowsOpen);
    await this.set('zeekr_odometer', s.odometer);
    await this.set('zeekr_plugged_in', s.pluggedIn === true);
    // String tiles: write a dash when empty so a stale value never lingers (set() skips nulls).
    if (this.hasCapability('zeekr_time_to_full')) {
      await this.setCapabilityValue('zeekr_time_to_full', s.timeToFullLabel || '—').catch(this.error);
    }
    if (this.hasCapability('zeekr_tyres')) {
      await this.setCapabilityValue('zeekr_tyres', s.tyres || '—').catch(this.error);
    }
    // Store the car's last known GPS position as "lat,lon" when the cloud provides it. Persists on
    // the device across restarts; the ABRP flows read this directly (so navigation shows a position
    // even while driving, when the cloud stops reporting one). Keep the previous value otherwise.
    if (s.latitude != null && s.longitude != null && this.hasCapability('zeekr_location')) {
      await this.setCapabilityValue('zeekr_location', `${s.latitude},${s.longitude}`).catch(this.error);
    }
    const when = s.updateTime ? new Date(s.updateTime) : new Date();
    await this.set('zeekr_last_update', when.toLocaleString('nl-NL', { timeZone: this.homey.clock.getTimezone(), dateStyle: 'short', timeStyle: 'short' }));

    // ---- flow triggers on transitions (not on the very first status after start-up) ----
    const p = this.prev;
    this.prev = { charging: s.charging, pluggedIn: s.pluggedIn, climateOn: s.climateOn, range: s.range };
    const trig = (id, tokens = {}) => this.homey.flow.getDeviceTriggerCard(id).trigger(this, tokens).catch(this.error);
    const battery = s.soc != null ? s.soc : 0;
    if (p) {
      if (!p.charging && s.charging) trig('charging_started', { battery });
      if (p.charging && !s.charging) trig('charging_stopped', { battery });
      if (!p.pluggedIn && s.pluggedIn) trig('plugged_in');
      if (p.pluggedIn && !s.pluggedIn) trig('unplugged');
      if (s.climateOn != null && p.climateOn != null && p.climateOn !== s.climateOn) {
        trig(s.climateOn ? 'climate_turned_on' : 'climate_turned_off');
      }
      if (s.range != null && p.range != null && s.range !== p.range) trig('range_changed', { range: s.range });
    }
    trig('status_updated', {
      battery,
      range: s.range != null ? s.range : 0,
      latitude: s.latitude != null ? s.latitude : 0,
      longitude: s.longitude != null ? s.longitude : 0,
    });
  }

  // ---------------------------------------------------------------- commands

  /**
   * Send a command from the catalog.
   * @param {string} name    name used in logs / the "command failed" trigger
   * @param {string} builder key in Commands
   */
  async run(name, builder, ...args) {
    const cmd = Commands[builder](...args);
    this.log(`command ${name} -> ${cmd.serviceId}/${cmd.command}`);
    try {
      await this.client.sendCommand(this.vin, cmd, { interactive: true });
    } catch (err) {
      await this.handleError(err);
      this.homey.flow.getDeviceTriggerCard('command_failed')
        .trigger(this, { command: name, error: err.message })
        .catch(this.error);
      throw new Error(this.homey.__('device.command_failed', { error: err.message }));
    }
    if (!this.getAvailable()) await this.setAvailable().catch(this.error);
    this.laterRefresh();
    return true;
  }

  async climateOn(temperature, duration) {
    // Use the value from the flow when one was given; only fall back when it is truly absent.
    const t = toNum(temperature) != null ? toNum(temperature)
      : (this.getCapabilityValue('target_temperature') || 21);
    const d = toNum(duration) != null ? toNum(duration)
      : (this.getSetting('climate_duration') || 15);
    await this.run('climate_on', 'climateOn', t, d);
    await this.set('target_temperature', Math.round(t * 2) / 2);
    await this.set('zeekr_climate', true);
    await this.updateThermostatMode(true);
    return true;
  }

  async climateOff() {
    await this.run('climate_off', 'climateOff');
    await this.set('zeekr_climate', false);
    await this.updateThermostatMode(false);
    return true;
  }

  /**
   * Drive the thermostat dial's colour: heating = warm (orange/red), cooling = blue, off = grey.
   * The car only reports climate on/off, so we infer heat vs cool from target vs cabin temperature.
   * @param {boolean} climateOn
   * @param {number} [interiorTemp] current cabin temperature; falls back to the capability value
   */
  async updateThermostatMode(climateOn, interiorTemp) {
    if (!this.hasCapability('thermostat_mode')) return;
    let mode = 'off';
    if (climateOn) {
      const target = this.getCapabilityValue('target_temperature');
      const cabin = interiorTemp != null ? interiorTemp : this.getCapabilityValue('measure_temperature');
      // Default to heat (preheating is the common case) when we can't compare.
      mode = (target != null && cabin != null && target < cabin) ? 'cool' : 'heat';
    }
    await this.set('thermostat_mode', mode);
  }

  // ---------------------------------------------------------------- lifecycle

  async onSettings({ changedKeys }) {
    if (changedKeys.includes('poll_interval')) this.schedulePoll();
  }

  async onDeleted() {
    this.onUninit();
  }

  onUninit() {
    if (this.pollTimer) this.homey.clearTimeout(this.pollTimer);
    for (const t of this.timers) this.homey.clearTimeout(t);
    this.timers.clear();
  }
}

module.exports = ZeekrDevice;
