const make = (tag, cls) => Object.assign(document.createElement(tag), {className:cls || ''});
const videoId = () => location.pathname === '/watch' && new URL(location.href).searchParams.get('v');
let current, panel, queued = false;
function mount() {
  const id = videoId();
  const anchor = document.querySelector('ytd-watch-metadata #actions');
  if (panel?.isConnected && current === id && anchor && anchor === panel.parentElement) return;
  panel?.remove();
  if (!id || !anchor) return;
  current = id;
  const root = panel = make('section');
  root.id = 'sidekick-music';
  root.ariaLabel = 'Video tools';
  const row = make('div','row'), results = make('div','results'), status = make('div','status');
  status.setAttribute('role','status');
  const popup = make('div','sidekick-popup');
  popup.popover = 'auto';
  popup.append(status,results);
  root.append(row,popup);
  anchor.append(root);
  const sizing = new ResizeObserver(syncSize);
  sizing.observe(anchor);
  function syncSize() {
    if (!root.isConnected) { sizing.disconnect(); return; }
    const buttons = anchor.querySelectorAll('#menu button');
    for (const native of Array.from(buttons).reverse()) {
      const {width, height} = native.getBoundingClientRect();
      if (height >= 28 && height <= 56 && Math.abs(width - height) < 1) {
        root.style.setProperty('--sidekick-size', height + 'px');
        break;
      }
    }
  }
  syncSize();
  function openPopup() {
    const rect = row.getBoundingClientRect();
    popup.showPopover();
    popup.style.left = Math.max(8, Math.min(rect.right - popup.offsetWidth, innerWidth - popup.offsetWidth - 8)) + 'px';
    popup.style.top = Math.max(8, Math.min(rect.bottom + 6, innerHeight - popup.offsetHeight - 8)) + 'px';
  }
  function button(parent,label,fn) {
    const b = make('button');
    const primary = parent === row;
    let timer, reset, hint = label;
    const tip = make('div','sidekick-tip');
    function hideTip() {
      clearTimeout(timer);
      if (tip.matches(':popover-open')) tip.hidePopover();
    }
    function queueTip() {
      hideTip();
      timer = setTimeout(() => {
        if (!b.isConnected || b.disabled || root.querySelector('.sidekick-popup:popover-open')) return;
        tip.textContent = hint;
        tip.showPopover();
        const rect = b.getBoundingClientRect();
        tip.style.left = Math.max(8,Math.min(innerWidth-tip.offsetWidth-8,rect.left+(rect.width-tip.offsetWidth)/2))+'px';
        tip.style.top = (rect.bottom+16+tip.offsetHeight < innerHeight ? rect.bottom+16 : rect.top-tip.offsetHeight-12)+'px';
      }, 450);
    }
    if (primary) {
      b.setAttribute('aria-label', label);
      tip.popover = 'manual';
      tip.id = root.id+'-tip';
      tip.setAttribute('role','tooltip');
      b.setAttribute('aria-describedby',tip.id);
      root.append(tip);
      b.onpointerenter = b.onfocus = queueTip;
      b.onpointerleave = b.onblur = hideTip;
      b.onkeydown = e => { if (e.key === 'Escape') hideTip(); };
    } else {
      b.textContent = label;
    }
    b.onclick = async event => {
      if (!event.isTrusted || b.disabled) return;
      hideTip();
      clearTimeout(reset);
      b.disabled = true;
      b.dataset.state = 'busy';
      b.setAttribute('aria-busy','true');
      try {
        await fn();
        b.dataset.state = 'done';
        hint = label;
        reset = setTimeout(() => { delete b.dataset.state; }, 1500);
      } catch(e) {
        b.dataset.state = 'error';
        status.textContent = e.message;
        hint = label+' · '+e.message;
      } finally {
        b.disabled = false;
        b.removeAttribute('aria-busy');
      }
    };
    parent.append(b);
    return b;
  }
  async function send(msg) {
    const res = await chrome.runtime.sendMessage(msg);
    if (!res || res.error) throw Error(res?.error || 'No response from the local helper');
    return res;
  }
  const normalize = value => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  async function analyze() {
    if (popup.matches(':popover-open')) { popup.hidePopover(); return; }
    openPopup();
    results.replaceChildren();
    status.textContent = 'Checking music credits…';
    const {artist, track} = await send({action:'inspect', id});
    if (!root.isConnected) return;
    if (!track) { status.textContent = 'No credited music version found'; return; }
    status.textContent = artist + ' — ' + track;
    for (const service of ['Spotify','Yandex Music']) {
      const saveButton = button(results,'Save to ' + service,async () => {
        const baseTitle = title => title.replace(/\s*[([](?:feat\.?|ft\.?)\s+.+?[)\]]$/iu, '').trim();
        const {tracks} = await send({action:'search',service,query:artist+' '+baseTitle(track)});
        const matches = tracks.filter(t => {
          const lead = t.artists?.[0] || t.artist.split(', ')[0];
          return (normalize(lead) === normalize(artist) || normalize(t.artist) === normalize(artist))
            && normalize(t.track) === normalize(track);
        });
        if (!matches.length) throw Error('No matching track found on '+service);
        async function save(t) {
          await send({action:'like',service,id:t.id});
          results.replaceChildren();
          status.textContent = 'Saved to '+service;
        }
        const sameRecording = matches[0].isrc && matches[0].duration && matches.every(t =>
          t.isrc === matches[0].isrc && t.duration === matches[0].duration &&
          t.explicit === matches[0].explicit && normalize(t.artist) === normalize(matches[0].artist));
        if (matches.length === 1 || sameRecording) { await save(matches[0]); return; }
        results.replaceChildren();
        status.textContent = 'Choose a version of '+track;
        for (const t of matches) {
          const edition = [t.album || t.artist, t.date, typeof t.explicit === 'boolean' ? (t.explicit ? 'Explicit' : 'Not marked explicit') : ''].filter(Boolean).join(' · ');
          button(results,edition,() => save(t));
        }
        if (popup.matches(':popover-open')) openPopup();
      });
      saveButton.dataset.service = service === 'Spotify' ? 'spotify' : 'yandex';
    }
  }
  button(row,'Check music',analyze);
  button(popup,'Music accounts',() => send({action:'settings'}));

}
function schedule(){if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;mount();});}}
new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});
document.addEventListener('yt-navigate-finish',schedule);
schedule();


