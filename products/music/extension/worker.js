chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const accountPage = sender.url === chrome.runtime.getURL('accounts.html');
  if (accountPage ? !['accounts','connect'].includes(message.action) :
      sender.origin !== 'https://www.youtube.com' || !['settings','inspect','like','search'].includes(message.action)) return;
  if (message.action === 'settings') {
    chrome.runtime.openOptionsPage().then(() => reply({}));
  } else {
    chrome.runtime.sendNativeMessage('com.ytsidekick.music', message)
      .then(reply, () => reply({error:'Install the YT Sidekick desktop helper and try again.'}));
  }
  return true;
});
