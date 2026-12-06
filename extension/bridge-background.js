/* eslint-env browser */
/* global chrome */
const DEFAULT_ENDPOINT = 'ws://127.0.0.1:8765/extension';
let socket;

const settings = () => chrome.storage.local.get({ endpoint: DEFAULT_ENDPOINT, token: '' });
const videoIdFromUrl = (url) => {
	const parsed = new URL(url);
	return parsed.hostname === 'youtu.be' ? parsed.pathname.slice(1) : parsed.searchParams.get('v');
};
const canonicalVideoUrl = (url) => {
	const videoId = videoIdFromUrl(url);
	if (!videoId) throw new Error('A YouTube video URL is required.');
	return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
};
const matchingTab = async (url) => {
	const videoId = videoIdFromUrl(url);
	if (!videoId) throw new Error('A YouTube video URL is required.');
	const tabs = await chrome.tabs.query({ url: ['https://www.youtube.com/*', 'https://youtu.be/*'] });
	return tabs.find((tab) => tab.url && videoIdFromUrl(tab.url) === videoId);
};
const targetTab = async (url) => {
	const existing = await matchingTab(url);
	if (existing) return chrome.tabs.update(existing.id, { active: true });
	return chrome.tabs.create({ url: canonicalVideoUrl(url), active: true });
};
const sendToTab = async (tab, command) => {
	try {
		const response = await chrome.tabs.sendMessage(tab.id, command);
		if (response?.error) throw new Error(response.error);
		return response.result;
	} catch (error) {
		if (!error.message.includes('Receiving end does not exist')) throw error;
		await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content-script.js'] });
		const response = await chrome.tabs.sendMessage(tab.id, command);
		if (response?.error) throw new Error(response.error);
		return response.result;
	}
};
const run = async (command) => {
	if (command.command === 'open') {
		const tab = await targetTab(command.url);
		return { url: tab.url, currentTime: 0, duration: 0, playing: false, ready: false };
	}
	const tab = await matchingTab(command.url) || await targetTab(command.url);
	return sendToTab(tab, command);
};
const connect = async () => {
	const { endpoint, token } = await settings();
	if (!token) return;
	const url = new URL(endpoint);
	url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
	url.pathname = '/extension';
	url.search = new URLSearchParams({ token });
	socket = new WebSocket(url);
	socket.onmessage = async ({ data }) => {
		const message = JSON.parse(data);
		try { socket.send(JSON.stringify({ id: message.id, result: await run(message) })); }
		catch (error) { socket.send(JSON.stringify({ id: message.id, error: error.message })); }
	};
	socket.onclose = () => setTimeout(connect, 2_000);
};
chrome.commands.onCommand.addListener(async (command) => {
	if (command !== 'toggle-youtube-fullscreen') return;
	const tabs = await chrome.tabs.query({
		active: true,
		currentWindow: true,
		url: ['https://www.youtube.com/*', 'https://youtu.be/*'],
	});
	if (tabs[0]) await sendToTab(tabs[0], { command: 'fullscreen' });
});
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.storage.onChanged.addListener(() => { socket?.close(); connect(); });
connect();
