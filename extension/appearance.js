// Apply the saved scheme before the stylesheet paints the options page.
const systemDark = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const theme = localStorage.getItem('sceneTheme') || 'system';
  document.documentElement.dataset.theme = theme === 'system' ? (systemDark.matches ? 'dark' : 'light') : theme;
  const picker = document.getElementById('theme');
  if (picker) picker.value = theme;
}
applyTheme();
systemDark.addEventListener('change', applyTheme);
window.addEventListener('storage', applyTheme);
document.addEventListener('DOMContentLoaded', () => {
  applyTheme();
  document.getElementById('theme').addEventListener('change', event => {
    localStorage.setItem('sceneTheme', event.target.value);
    applyTheme();
  });
});
