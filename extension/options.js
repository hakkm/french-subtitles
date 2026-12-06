/* eslint-env browser */
/* global chrome */
const endpoint = document.querySelector('#endpoint');
const token = document.querySelector('#token');
const status = document.querySelector('#status');
chrome.storage.local.get({ endpoint: 'http://127.0.0.1:8765', token: '' }).then((settings) => {
	endpoint.value = settings.endpoint;
	token.value = settings.token;
});
document.querySelector('#save').addEventListener('click', async () => {
	const url = new URL(endpoint.value);
	if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) || !token.value) {
		status.textContent = 'Enter a localhost endpoint and token.';
		return;
	}
	await chrome.storage.local.set({ endpoint: url.toString(), token: token.value });
	status.textContent = 'Saved.';
});
