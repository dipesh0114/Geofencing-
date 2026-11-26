# GeoAttend — Smart Geofence Attendance System

A location-verified attendance web app built with **only HTML, CSS and JavaScript**. There is no framework, no build step and no backend.

An employee or student can **check in only when they are physically inside a set area** (the *geofence*). The app checks this with the device's GPS, then takes a selfie as proof.

## Features

| Area | What it does |
| --- | --- |
| **Geofencing** | Uses the Haversine formula to measure the great-circle distance from the user to the office, and allows check-in only within the set radius |
| **Live map** | Leaflet + OpenStreetMap map showing the geofence circle, the office pin, your live position and the GPS accuracy halo |
| **Live tracking** | `watchPosition` updates distance, compass direction to the office, and inside/outside status in real time |
| **Selfie verification** | Takes a front-camera photo (`getUserMedia`) at check-in as proof of presence |
| **Check in / out** | Records times, distance, GPS accuracy and late arrival (based on shift start + grace period) |
| **Analytics** | Monthly attendance %, hours logged, average day, late count and current streak |
| **Calendar** | Colour-coded month view. Tap any day to see details or mark it as leave or holiday |
| **History** | Table of all records with selfie thumbnails. Export to **CSV** (opens in Excel) |
| **Settings** | Profile, office location ("use my current location"), radius slider, shift timings, weekly offs |
| **Demo mode** | Simulates being inside the geofence, for presenting away from the office |
| **Data** | Saved in `localStorage`. JSON backup/restore and sample data generator |
| **UX** | Dark/light theme, glassmorphism UI, animations, toasts, confetti, fully responsive, keyboard accessible |
| **PWA** | Installable, and works offline through a service worker |

## Project structure

```
index.html            Page markup, icon sprite and dialogs
css/styles.css        Design tokens, themes, layout, components, responsive rules
js/store.js           Storage layer (localStorage, backup/restore, sample data)
js/geo.js             Haversine distance, bearing, geolocation API wrapper
js/camera.js          Camera capture and image resizing
js/map.js             Leaflet map: geofence, markers, accuracy circle
js/attendance.js      Business logic: day status, monthly stats, streaks
js/app.js             UI controller: wires everything together
sw.js                 Service worker (offline support)
manifest.webmanifest  PWA manifest
assets/icon.svg       App icon
```

## How the geofence check works

```
distance = 2R · atan2(√a, √(1−a))
a = sin²(Δφ/2) + cos φ1 · cos φ2 · sin²(Δλ/2)        (R = 6,371 km)

inside  ⇔  distance ≤ radius
```

## Run locally

Geolocation and the camera need a **secure context** (HTTPS or `localhost`), so serve the folder rather than double-clicking the file:

```bash
npx serve .          # or: python -m http.server 8000
```

Then open `http://localhost:3000` (or `:8000`).

## Deploy on Vercel

1. Push this folder to a GitHub repository.
2. In Vercel, choose **Add New → Project** and import the repository.
3. Framework preset: **Other**. Leave the build command empty and set the output directory to `./`.
4. Deploy. Vercel serves the site over HTTPS, so location and camera work automatically.

## Demo tips

- Open **Settings → Use my current location**, then save. The geofence is now wherever you are.
- Or turn on **Demo mode** to simulate being inside the fence.
- Choose **Settings → Load sample data** to fill the calendar and charts.
