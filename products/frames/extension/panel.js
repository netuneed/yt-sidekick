const make = (tag, cls) => Object.assign(document.createElement(tag), {className:cls || ''});
const videoId = () => location.pathname === '/watch' && new URL(location.href).searchParams.get('v');
let current, panel, saveFrame, queued = false;
function mount() {
  const id = videoId();
  const anchor = document.querySelector('ytd-watch-metadata #actions');
  if (panel?.isConnected && current === id && anchor && anchor === panel.parentElement) return;
  panel?.remove();
  saveFrame = undefined;
  if (!id || !anchor) return;
  current = id;
  const root = panel = make('section');
  root.id = 'sidekick-frames';
  root.ariaLabel = 'Video tools';
  const row = make('div','row'), results = make('div','results'), status = make('div','status');
  status.setAttribute('role','status');
  status.classList.add('sidekick-live');
  root.append(row,status);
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
    async function run() {
      if (b.disabled) return;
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
    }
    b.onclick = event => { if (event.isTrusted) run(); };
    b.setAttribute('aria-keyshortcuts', 'Shift+S');
    parent.append(b);
    return run;
  }
  function player() {
    const video = document.querySelector('#movie_player video');
    if (!video?.videoWidth || video.readyState < 2) throw Error('Wait for the video to start');
    return video;
  }
  function filename(time) {
    const seconds = Math.floor(time);
    const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
    const remainder = String(seconds % 60).padStart(2, '0');
    const heading = document.querySelector('ytd-watch-metadata h1')?.textContent;
    const title = (heading?.trim() || document.title.replace(/\s*-\s*YouTube$/, ''))
      .replace(/[<>:"/\\|?*\p{Cc}]/gu, ' ')
      .replace(/\s+/gu, ' ').trim().slice(0, 120).replace(/[. ]+$/u, '') || id;
    return minutes + '-' + remainder + ' - ' + title;
  }
  function download(blob, name) {
    const link = make('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  async function frame(video) {
    const canvas = make('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw Error('Could not capture this frame');
    return png;
  }
  saveFrame = button(row,'Save frame (Shift+S) · Right-click for clips',async () => {
    const video = player();
    const name = filename(video.currentTime);
    download(await frame(video), name + '.png');
    status.textContent = 'PNG sent to Edge downloads';
  });

  const camera = row.querySelector('button');
  const menu = make('div','sidekick-popup clip-menu');
  menu.popover = 'auto';
  const notice = make('div');
  notice.setAttribute('role','status');
  menu.append(notice);
  root.append(menu);
  let start, exporting = false;

  async function exportClip(from, to) {
    const video = player();
    if (!Number.isFinite(video.duration) || !video.captureStream) throw Error('Clip recording is unavailable for this video.');
    to = Math.min(to, video.duration);
    if (to <= from || to - from > 60) throw Error('Choose an end after the start, within 60 seconds.');
    const name = filename(from);
    video.pause();
    if (Math.abs(video.currentTime - from) > 0.02) {
      await new Promise((resolve, reject) => {
        const cancel = new AbortController();
        const timer = setTimeout(() => { cancel.abort(); reject(Error('Could not seek to the start marker.')); }, 8000);
        video.addEventListener('seeked', () => { clearTimeout(timer); resolve(); }, {once:true,signal:cancel.signal});
        video.currentTime = from;
      });
    }
    const png = await frame(video);
    const stream = video.captureStream();
    try {
      if (!stream.getVideoTracks().length) throw Error('The player does not expose a video stream.');
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      const stopped = new Promise((resolve, reject) => {
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onstop = () => resolve(new Blob(chunks, {type:recorder.mimeType}));
        recorder.onerror = () => reject(Error('The player could not record this clip.'));
      });
      const playbackRate = video.playbackRate;
      let reached = false;
      recorder.start();
      const monitor = setInterval(() => {
        reached = !video.seeking && video.currentTime >= to - 0.02;
        if (reached || video.seeking || video.ended || videoId() !== id) recorder.stop();
      }, 20);
      const timeout = setTimeout(() => { if (recorder.state !== 'inactive') recorder.stop(); }, (to-from+15)*1000);
      try {
        video.playbackRate = 1;
        await video.play();
        const clip = await stopped;
        if (!reached || !clip.size || videoId() !== id) throw Error('Recording was interrupted. Try again without seeking.');
        download(png, name + '.png');
        download(clip, name + '.webm');
      } finally {
        clearInterval(monitor);
        clearTimeout(timeout);
        if (recorder.state !== 'inactive') recorder.stop();
        if (videoId() === id) { video.pause(); video.playbackRate = playbackRate; }
      }
    } finally {
      stream.getTracks().forEach(track => track.stop());
    }
  }

  function option(label, task) {
    const control = make('button');
    control.textContent = label;
    control.onclick = async event => {
      if (!event.isTrusted || exporting) return;
      exporting = true;
      try { await task(); } catch (error) { notice.textContent = error.message; }
      finally { exporting = false; }
    };
    menu.append(control);
  }
  async function saveClip(from, to) {
    notice.textContent = 'Recording clip. Keep this video open.';
    camera.dataset.state = 'busy';
    try {
      await exportClip(from, to);
      notice.textContent = 'PNG and clip sent to Edge downloads.';
    } finally { delete camera.dataset.state; }
  }
  for (const duration of [4, 8, 15, 30]) {
    option('Frame + ' + duration + ' seconds', () => {
      const now = player().currentTime;
      return saveClip(now, now + duration);
    });
  }
  option('Set start marker', () => {
    start = player().currentTime;
    notice.textContent = 'Start set at ' + start.toFixed(2) + ' s.';
    menu.hidePopover();
  });
  option('Set end marker and save', async () => {
    if (start === undefined) throw Error('Set the start marker first.');
    await saveClip(start, player().currentTime);
    start = undefined;
  });
  function showClipMenu(event) {
    if (!event.isTrusted) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    menu.showPopover();
    const rect = camera.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(rect.right-menu.offsetWidth, innerWidth-menu.offsetWidth-8)) + 'px';
    menu.style.top = Math.max(8, Math.min(rect.bottom+8, innerHeight-menu.offsetHeight-8)) + 'px';
  }
  camera.addEventListener('contextmenu', showClipMenu);
  camera.addEventListener('click', event => { if (event.shiftKey) showClipMenu(event); }, true);

}
function schedule(){if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;mount();});}}
new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});
document.addEventListener('yt-navigate-finish',schedule);
schedule();



document.addEventListener('keydown', event => {
  if (!event.isTrusted || event.defaultPrevented || event.isComposing || event.repeat ||
      !event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.code !== 'KeyS') return;
  if (event.composedPath().some(node => node instanceof HTMLElement &&
      (node.isContentEditable || node.matches('input, textarea, select, [role="textbox"]')))) return;
  if (!saveFrame || !panel?.isConnected || current !== videoId()) return;
  event.preventDefault();
  saveFrame();
});
