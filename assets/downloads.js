(function enhance(){
  const checker = document.querySelector('#checker');
  if (!checker || !window.crypto?.subtle) return;
  const input = checker.querySelector('#package');
  const result = checker.querySelector('#result');
  const downloads = new Map(Array.from(document.querySelectorAll('.hash'), node => [
    node.querySelector('p').textContent, node.querySelector('code').textContent
  ]));
  let current = 0;
  input.addEventListener('change', async () => {
    const id = ++current;
    const file = input.files[0];
    result.textContent = '';
    if (!file) return;
    if (!downloads.has(file.name)) {
      result.textContent = 'Unknown filename. Select the original package, or compare the checksum manually.';
      return;
    }
    if (!file.size || file.size > 256 * 1024 * 1024) {
      result.textContent = 'This file is empty or over 256 MB. Check the download and use a command above.';
      return;
    }
    result.textContent = 'Checking SHA-256…';
    try {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      if (current !== id) return;
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
      result.textContent = hash === downloads.get(file.name)
        ? `SHA-256 matches the listed release for ${file.name}.`
        : 'Checksum mismatch. Do not run this file.';
    } catch {
      if (current === id) result.textContent = 'Unable to read this file. Compare the SHA-256 value manually.';
    }
  });
  checker.hidden = false;
})();
