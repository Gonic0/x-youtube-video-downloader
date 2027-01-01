// Shared by the X and YouTube buttons; the manifest loads it before each of them.

// Read up front: after the extension is reloaded, tabs that were already open lose access to chrome.*.
const TEXT = Object.fromEntries(
  ['download', 'downloadYoutube', 'starting', 'audio', 'merging', 'done', 'reloadPage', 'extensionUpdated', 'connectionLost', 'mayContinue', 'noMp4']
    .map((key) => [key, chrome.i18n.getMessage(key)]),
);

// Returns null when the extension was reloaded and this tab is detached from it.
function connect(name) {
  try { return chrome.runtime.connect({ name }); } catch { return null; }
}

// The label is for screen readers: the visible text is often just a symbol.
function setButton(btn, text, title) {
  btn.textContent = text;
  btn.title = title;
  btn.ariaLabel = title;
}

function createButton(text, title, style) {
  const btn = document.createElement('button');
  btn.type = 'button';
  setButton(btn, text, title);
  Object.assign(btn.style, { border: 'none', color: '#fff', cursor: 'pointer', ...style });
  return btn;
}
