chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.origin !== 'https://www.youtube.com' || message.action !== 'download') return;
  chrome.runtime.sendNativeMessage('com.ytsidekick.video', {action:'download',id:message.id})
    .then(reply, () => reply({error:'Install the YT Sidekick Video helper.'}));
  return true;
});
