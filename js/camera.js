/* ==========================================================================
   GeoAttend — Camera & image helpers
   Front-camera selfie capture (getUserMedia) and image down-scaling so
   photos stay small enough for localStorage.
   ========================================================================== */
(function (GA) {
  'use strict';

  let stream = null;

  const supported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  async function start(video) {
    stop();
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play().catch(() => {});
  }

  /** Grabs a centred square frame, mirrored to match the preview. */
  function capture(video, size = 180) {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return '';
    const side = Math.min(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.translate(size, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.72);
  }

  function stop() {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
  }

  /** Crops an uploaded image to a square and scales it down. */
  function resizeImage(file, size = 256) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not read that image.'));
      };
      img.src = url;
    });
  }

  GA.camera = { supported, start, capture, stop, resizeImage };
})(window.GA = window.GA || {});
