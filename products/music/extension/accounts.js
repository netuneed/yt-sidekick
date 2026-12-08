const get = id => document.getElementById(id);
async function request(msg) {
  const result = await chrome.runtime.sendMessage(msg);
  if (!result || result.error) throw Error(result?.error || 'The helper did not respond.');
  return result;
}
async function refresh() {
  const state = await request({action:'accounts'});
  get('registration').hidden = state.client;
  for (const [id,name] of [['spotify','Spotify'],['yandex','Yandex Music']]) {
    const button = get(id);
    button.disabled = state[id];
    button.textContent = state[id] ? name + ' connected' : 'Connect ' + name;
    button.onclick = async () => {
      button.disabled = true;
      get('status').textContent = 'Finish signing in in your browser.';
      try {
        await request({action:'connect',service:name,client:get('client').value});
        await refresh();
        get('status').textContent = name + ' connected.';
      } catch (e) {
        get('status').textContent = e.message;
        button.disabled = false;
        if (id === 'spotify') get('registration').hidden = false;
      }
    };
  }
}
refresh().catch(e => get('status').textContent = e.message);
