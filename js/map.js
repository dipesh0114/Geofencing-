/* ==========================================================================
   GeoAttend — Live map (Leaflet + OpenStreetMap)
   Draws the geofence circle, office marker, user position and GPS
   accuracy halo. Degrades gracefully when Leaflet can't load (offline).
   ========================================================================== */
(function (GA) {
  'use strict';

  let map = null, fence = null, officeMarker = null, userMarker = null, accCircle = null;

  function init(el, s) {
    if (!window.L) return false;

    map = L.map(el, { zoomControl: false }).setView([s.lat, s.lng], 17);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    fence = L.circle([s.lat, s.lng], { radius: s.radius, className: 'fence-circle' }).addTo(map);
    officeMarker = L.marker([s.lat, s.lng], {
      icon: L.divIcon({
        className: 'office-icon',
        html: '<span><svg class="i"><use href="#i-building"/></svg></span>',
        iconSize: [36, 36],
        iconAnchor: [18, 36],
      }),
      keyboard: false,
    }).addTo(map);
    officeMarker.bindTooltip(s.officeName, { direction: 'top', offset: [0, -34] });
    return true;
  }

  function setOffice(s) {
    if (!map) return;
    fence.setLatLng([s.lat, s.lng]).setRadius(s.radius);
    officeMarker.setLatLng([s.lat, s.lng]).setTooltipContent(s.officeName);
  }

  function setUser(pos, inside) {
    if (!map || !pos) return;
    const ll = [pos.lat, pos.lng];
    if (!userMarker) {
      accCircle = L.circle(ll, { radius: pos.acc || 0, className: 'acc-circle', interactive: false }).addTo(map);
      userMarker = L.marker(ll, {
        icon: L.divIcon({ className: 'user-icon', html: '<span class="user-dot"></span>', iconSize: [18, 18], iconAnchor: [9, 9] }),
        zIndexOffset: 1000,
        keyboard: false,
      }).addTo(map);
      userMarker.bindTooltip('You', { direction: 'top', offset: [0, -10] });
    } else {
      userMarker.setLatLng(ll);
      accCircle.setLatLng(ll).setRadius(pos.acc || 0);
    }
    const node = userMarker.getElement();
    if (node) {
      node.classList.toggle('inside', inside);
      node.classList.toggle('outside', !inside);
    }
  }

  function fitBoth(pos) {
    if (!map) return;
    const bounds = fence.getBounds();
    if (pos) bounds.extend([pos.lat, pos.lng]);
    map.flyToBounds(bounds, { padding: [40, 40], maxZoom: 18, duration: 0.8 });
  }

  function focus(lat, lng) {
    if (map) map.flyTo([lat, lng], Math.max(map.getZoom(), 17), { duration: 0.8 });
  }

  function invalidate() {
    if (map) map.invalidateSize();
  }

  GA.map = { init, setOffice, setUser, fitBoth, focus, invalidate, get ready() { return !!map; } };
})(window.GA = window.GA || {});
