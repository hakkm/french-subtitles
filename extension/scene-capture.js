// This function is injected into each accessible frame and runs in isolation.
export function readScene(preferredLang = 'fr') {
  const viewport = {viewportWidth: innerWidth, viewportHeight: innerHeight};
  const children = [...document.querySelectorAll('iframe, frame')].filter(frame => frame.getClientRects().length)
    .map(frame => {
      const rect = frame.getBoundingClientRect();
      const x = frame.offsetWidth ? rect.width / frame.offsetWidth : 1;
      const y = frame.offsetHeight ? rect.height / frame.offsetHeight : 1;
      return {url: frame.src, left: rect.left + frame.clientLeft * x, top: rect.top + frame.clientTop * y,
        width: frame.clientWidth * x, height: frame.clientHeight * y};
    });
  const videos = [...document.querySelectorAll('video')].map(video => {
    const rect = video.getBoundingClientRect();
    const left = Math.max(0, rect.left);
    const top = Math.max(0, rect.top);
    const width = Math.min(innerWidth, rect.right) - left;
    const height = Math.min(innerHeight, rect.bottom) - top;
    const area = width > 0 && height > 0 && video.checkVisibility?.() !== false ? width * height : 0;
    return {video, crop: {left, top, width, height, viewportWidth: innerWidth, viewportHeight: innerHeight}, area};
  }).filter(item => item.area > 0);
  videos.sort((a, b) => b.area - a.area);
  if (!videos.length) return {children, ...viewport};
  const {video, area, crop} = videos[0];
  const playback = video.currentTime;
  const tracks = Array.from(video.textTracks).filter(track =>
    track.mode !== 'disabled' && track.activeCues?.length && ['captions', 'subtitles'].includes(track.kind));
  const langCode = typeof preferredLang === 'string' && /^[a-z]{2,3}$/i.test(preferredLang) ? preferredLang.toLowerCase() : '';
  const langMatch = langCode ? new RegExp(`^${langCode}(?:-|$)`, 'i') : null;
  const track = (langMatch && tracks.find(track => langMatch.test(track.language))) ||
    tracks.find(track => track.mode === 'showing') || tracks[0];
  const cues = Array.from(track?.activeCues || []);
  let text = cues.map(cue => {
    if (typeof cue.getCueAsHTML === 'function') return cue.getCueAsHTML().textContent.trim();
    return typeof cue.text === 'string' ? cue.text.trim() : '';
  }).filter(Boolean).join('\n');
  if (!text) {
    const player = video.closest('.html5-video-player, .video-js, .jwplayer, .plyr, .shaka-video-container');
    const selectors = '.ytp-caption-segment, .vjs-text-track-cue, .jw-text-track-cue, .shaka-text-container span, .plyr__captions, .vp-telecaptions span';
    const root = player || document;
    const overlaySelectors = player ? selectors : `${selectors}, .player-timedtext-text-container, .atvwebplayersdk-captions-text`;
    text = [...root.querySelectorAll(overlaySelectors)]
      .filter(el => el.getClientRects().length && el.checkVisibility?.() !== false)
      .map(el => el.textContent.trim()).filter(Boolean).join('\n');
  }

  let image = '';
  if (!text && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1440 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const context = canvas.getContext('2d', {willReadFrequently: true});
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      // Still attempt tab capture if the decoder yields an effectively black frame.
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      if (pixels.some((value, index) => index % 4 !== 3 && value > 12)) {
        image = canvas.toDataURL('image/jpeg', 0.83);
      }
    } catch (error) {
      if (error.name !== 'SecurityError') throw error;
    }
  }
  const trackLang = text && track?.language ? String(track.language).trim() : '';
  return {area, crop, text, trackLang, image, playback, children, ...viewport};
}

export function selectScene(results) {
  return results.filter(({result}) => result?.area > 0)
    .sort((a, b) => b.result.area - a.result.area)[0];
}

export function ocrText(result) {
  const text = result?.text?.trim() || '';
  return result?.confidence >= 86 && /\p{L}{2}/u.test(text) ? text : '';
}

export function tabCrop(frame, results, navigation) {
  let id = frame.frameId;
  let crop = frame.result.crop;
  while (id !== 0) {
    const current = navigation.find(item => item.frameId === id);
    const parent = results.find(item => item.frameId === current?.parentFrameId);
    const host = parent?.result?.children.filter(child => child.url === current.url);
    if (host?.length !== 1 || !host[0].width || !host[0].height) return null;
    const {left, top, width, height} = host[0];
    const scaleX = width / crop.viewportWidth;
    const scaleY = height / crop.viewportHeight;
    crop = {left: left + crop.left * scaleX, top: top + crop.top * scaleY,
      width: crop.width * scaleX, height: crop.height * scaleY,
      viewportWidth: parent.result.viewportWidth, viewportHeight: parent.result.viewportHeight};
    id = parent.frameId;
  }
  const left = Math.max(0, crop.left);
  const top = Math.max(0, crop.top);
  const width = Math.min(crop.viewportWidth, crop.left + crop.width) - left;
  const height = Math.min(crop.viewportHeight, crop.top + crop.height) - top;
  return width > 0 && height > 0 ? {...crop, left, top, width, height} : null;
}
