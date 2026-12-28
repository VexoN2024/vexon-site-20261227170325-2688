// Keep the visualizer in its own tab and give the workspace its full width.
(() => {
  const view = $('visualView'), core = $('corePanel');
  const title = document.createElement('h2'); title.textContent = 'Visual Core';
  view.replaceChildren(title, core);
  view.classList.add('visual-only');
})();
