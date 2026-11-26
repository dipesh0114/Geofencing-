/* ==========================================================================
   GeoAttend — Geolocation & geodesy helpers
   Haversine distance, bearings, destination points and a thin promise
   wrapper around the browser Geolocation API.
   ========================================================================== */
(function (GA) {
  'use strict';

  const EARTH_RADIUS = 6371000; // metres
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  /** Great-circle distance between two coordinates (Haversine formula), in metres. */
  function distance(lat1, lon1, lat2, lon2) {
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /** Initial bearing from point 1 to point 2, in degrees (0 = North). */
  function bearing(lat1, lon1, lat2, lon2) {
    const φ1 = toRad(lat1), φ2 = toRad(lat2), Δλ = toRad(lon2 - lon1);
    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  /** Point reached by travelling `meters` from (lat, lon) on bearing `brng`. */
  function destination(lat, lon, meters, brng) {
    const δ = meters / EARTH_RADIUS, θ = toRad(brng);
    const φ1 = toRad(lat), λ1 = toRad(lon);
    const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
    const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
    return { lat: toDeg(φ2), lng: ((toDeg(λ2) + 540) % 360) - 180 };
  }

  const compass = (deg) => DIRECTIONS[Math.round(deg / 45) % 8];

  function format(m) {
    if (m == null || isNaN(m)) return '—';
    if (m < 1000) return `${Math.round(m)} m`;
    return `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`;
  }

  const normalize = (p) => ({
    lat: p.coords.latitude,
    lng: p.coords.longitude,
    acc: p.coords.accuracy,
    ts: p.timestamp || Date.now(),
    demo: false,
  });

  const supported = () => 'geolocation' in navigator;

  function getPosition() {
    return new Promise((resolve, reject) => {
      if (!supported()) return reject(new Error('Geolocation is not supported by this browser.'));
      navigator.geolocation.getCurrentPosition(
        (p) => resolve(normalize(p)),
        reject,
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
      );
    });
  }

  function watch(onPosition, onError) {
    if (!supported()) return null;
    return navigator.geolocation.watchPosition(
      (p) => onPosition(normalize(p)),
      onError,
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 }
    );
  }

  function clearWatch(id) {
    if (id != null && supported()) navigator.geolocation.clearWatch(id);
  }

  function errorMessage(err) {
    if (!err) return 'Unknown location error.';
    switch (err.code) {
      case 1: return 'Location permission denied. Allow location access in your browser settings.';
      case 2: return 'Location unavailable. Check that GPS / location services are on.';
      case 3: return 'Location request timed out. Please try again.';
      default:
        if (!window.isSecureContext) return 'Location needs HTTPS. Open the deployed site (or localhost).';
        return err.message || 'Could not get your location.';
    }
  }

  async function permissionState() {
    try {
      if (!navigator.permissions) return 'prompt';
      const status = await navigator.permissions.query({ name: 'geolocation' });
      return status.state;
    } catch (e) {
      return 'prompt';
    }
  }

  GA.geo = {
    distance, bearing, destination, compass, format,
    supported, getPosition, watch, clearWatch, errorMessage, permissionState,
  };
})(window.GA = window.GA || {});
