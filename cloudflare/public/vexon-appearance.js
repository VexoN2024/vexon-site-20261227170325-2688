// Appearance is stored locally. The core renderer and its behavior remain unchanged.
const themeKey = 'vexon-theme-v1';
const themeButton = document.createElement('button');
themeButton.type = 'button'; themeButton.className = 'theme-control';
const themeText = document.createElement('span');
const themeIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
themeIcon.setAttribute('viewBox', '0 0 24 24'); themeIcon.setAttribute('aria-hidden', 'true');
const themePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
themePath.setAttribute('stroke-linecap', 'round'); themePath.setAttribute('stroke-linejoin', 'round');
themeIcon.append(themePath); themeButton.append(themeIcon, themeText);
document.querySelector('.workspace-sidebar footer').before(themeButton);
function applyTheme(theme) {
  const dark = theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  themeButton.setAttribute('aria-pressed', String(dark));
  themeText.textContent = dark ? 'Helles Design' : 'Dunkles Design';
  themePath.setAttribute('d', dark
    ? 'M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.5 1.5m9.8 9.8 1.5 1.5m0-12.8-1.5 1.5m-9.8 9.8-1.5 1.5M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'
    : 'M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5z');
}
let savedTheme = 'dark';
try { savedTheme = localStorage.getItem(themeKey) === 'light' ? 'light' : 'dark'; } catch {}
applyTheme(savedTheme);
themeButton.onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  try { localStorage.setItem(themeKey, next); } catch {}
};

// When the optional Lucide CDN is present in the standalone preview, use its icons.
function applyLucideIcons() {
  if (!window.lucide?.createIcons) return;
  const names = { chatView: 'message-square', studioView: 'code-2', visualView: 'orbit',
    agentView: 'bot', settingsView: 'settings-2', desktopView: 'monitor' };
  for (const tab of document.querySelectorAll('.top-tabs [data-view]')) {
    const icon = document.createElement('i'); icon.dataset.lucide = names[tab.dataset.view];
    icon.className = 'nav-icon'; icon.setAttribute('aria-hidden', 'true'); tab.querySelector('svg')?.replaceWith(icon);
  }
  window.lucide.createIcons();
}
if (document.readyState === 'complete') applyLucideIcons();
else window.addEventListener('load', applyLucideIcons, { once: true });
