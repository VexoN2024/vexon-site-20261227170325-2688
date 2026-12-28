// Keep one dark appearance on every host; theme state must not vary by origin.
document.documentElement.dataset.theme = 'dark';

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
