/* eslint-env browser */
/* global chrome */
(() => {
	const commands = new Set(['status', 'play', 'pause', 'seek', 'fullscreen']);
	chrome.runtime.onMessage.addListener((message, sender, respond) => {
		if (!commands.has(message?.command)) return false;
		const video = document.querySelector('video');
		if (!video) { respond({ error: 'No YouTube video is ready.' }); return false; }
		const run = async () => {
			if (message.command === 'play') await video.play();
			if (message.command === 'pause') video.pause();
			if (message.command === 'seek') {
				if (!Number.isFinite(message.seconds)) throw new Error('Seek time must be a number.');
				video.currentTime = Math.max(0, message.seconds);
			}
			if (message.command === 'fullscreen') {
				if (document.fullscreenElement) await document.exitFullscreen();
				else await video.requestFullscreen();
			}
			respond({ result: { url: location.href, currentTime: video.currentTime, duration: video.duration, playing: !video.paused, ready: Number.isFinite(video.duration) } });
		};
		run().catch((error) => respond({ error: error.message }));
		return true;
	});
})();
