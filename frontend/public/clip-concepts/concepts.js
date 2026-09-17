const designs = [
  ['cutroom', '01-cutroom.html', 'Cutroom', 'Your next cut starts here.', 'Source, framing, and captions. One workspace for the whole cut.'],
  ['paper', '02-paper.html', 'Paper Edit', 'Long story.\nShort, well told.', 'Keep the thought. Find the moment. Make room for the part that matters.'],
  ['focus', '03-focus.html', 'Focus', 'One good clip at a time.', 'Start with a video. We will keep the next decision in focus.'],
  ['production', '04-production.html', 'Production Desk', 'From source to shortlist.', 'Set up your source, shape the output, then review the handoff.'],
  ['screening', '05-screening.html', 'Screening', 'Give the frame your full attention.', 'A preview-first workspace for vertical storytelling.']
];
const design = designs.find(item => item[0] === document.body.dataset.design) || designs[0];
document.body.classList.add(design[0]);
const source = `<section class="panel source-panel" id="source"><div class="section-head"><h2>Source video</h2><small>01 / Import</small></div><p class="source-note">Paste a YouTube link or choose a video from your device.</p><div class="field-grid"><div><label for="source-url">YouTube URL</label><input id="source-url" type="url" placeholder="https://youtube.com/watch?v=..." aria-describedby="source-error"></div><div><label for="source-file">Local video</label><input class="file-input" id="source-file" type="file" accept="video/*" aria-describedby="source-error"></div></div><div class="source-actions"><button type="button" id="load-url">Use link</button><button type="button" id="load-sample">Load sample video</button></div><p id="source-error" class="error" role="alert"></p><p id="source-name" class="source-name">No source selected.</p><p class="hint">Files stay in this browser. This prototype does not upload media.</p></section>`;
const settings = `<section class="panel settings-panel" id="settings"><div class="section-head"><h2>Shape your clips</h2><small>02 / Configure</small></div><label>Output format</label><div class="options" role="group" aria-label="Output format"><button type="button" data-ratio="9:16" aria-pressed="true">9:16</button><button type="button" data-ratio="1:1" aria-pressed="false">1:1</button><button type="button" data-ratio="16:9" aria-pressed="false">16:9</button></div><div class="field-grid"><div><label for="duration">Clip length</label><select id="duration"><option>30–60 seconds</option><option>15–30 seconds</option><option>60–90 seconds</option></select></div><div><label for="count">Clip count</label><select id="count"><option value="3">3 clips</option><option value="5">5 clips</option><option value="8">8 clips</option></select></div><div><label for="framing">Framing</label><select id="framing"><option value="cover">Fill frame</option><option value="contain">Fit source</option></select></div><div><label for="captions">Caption style</label><select id="captions"><option value="bold">Bold highlight</option><option value="clean">Clean subtitle</option><option value="none">No captions</option></select></div></div><label class="toggle" for="hook"><span>Opening hook<small>Include a hook in the configuration.</small></span><input id="hook" type="checkbox" checked></label><details><summary>More clip settings</summary><label for="language">Caption language</label><select id="language"><option>English</option><option>Indonesian</option><option>Spanish</option></select><label for="topic">Topic focus <small>(optional)</small></label><input id="topic" maxlength="160" placeholder="e.g. The advice worth sharing"></details></section>`;
const preview = `<section class="panel preview-panel" id="preview"><div class="section-head"><h2>Frame preview</h2><small id="ratio-label">9:16</small></div><div class="stage"><div class="frame" id="frame"><video id="video" muted playsinline preload="metadata" aria-label="Selected source video preview"></video><div class="caption" hidden id="caption">Make this<br><mark>moment count.</mark></div><div class="empty-preview" id="empty-preview"><strong>9:16</strong><p>Your video belongs here.<br>Load a sample to see the frame.</p></div></div></div><div class="preview-footer"><button type="button" id="play" disabled>Play preview</button><p id="preview-note">Sample caption overlay</p></div><label for="seek">Preview position <span id="time">0:00</span></label><input type="range" id="seek" min="0" max="100" value="0" disabled></section>`;
const action = `<section class="action-block" id="review"><div class="meta-row"><span>Output</span><b id="output-summary">3 clips · 9:16</b></div><div class="meta-row"><span>Target length</span><b id="length-summary">30–60 seconds</b></div><button type="button" id="generate" class="primary wide">Preview clip plan</button><p>Interactive concept. Rendering and link downloads are not connected.</p><p class="status" id="status" role="status" aria-live="polite"></p></section>`;
const header = `<a class="skip" href="#main">Skip to workspace</a><header class="top"><div class="brand">ShortsCraft<span>Clip Generator</span></div><nav class="concept-nav" aria-label="Design concepts"><span class="nav-label">Concepts</span>${designs.map((item,index)=>`<a href="${item[1]}" ${item[0]===design[0]?'aria-current="page"':''} aria-label="${item[2]}">${String(index+1).padStart(2,'0')}</a>`).join('')}</nav></header>`;
const heading = `<div class="heading"><div><span class="eyebrow">${design[2]} / Clip Generator</span><h1>${design[3].replace('\n','<br>')}</h1><p>${design[4]}</p></div><small>Interactive design concept<br>Sample content only</small></div>`;
const layouts = {
  cutroom: `<div class="workspace-grid"><div class="left-stack">${source}<section class="panel"><h2>Ready for the shortlist</h2>${action}</section></div>${preview}${settings}</div>`,
  paper: `<div class="editorial"><div>${source}${settings}${action}</div>${preview}</div>`,
  focus: `<nav class="step-nav" aria-label="Clip setup steps"><button type="button" data-step="0" aria-current="step"><b>1</b>Source</button><button type="button" data-step="1"><b>2</b>Style</button><button type="button" data-step="2"><b>3</b>Review</button></nav><div class="focus-grid"><div><div data-pane="0">${source}</div><div data-pane="1" hidden>${settings}</div><div data-pane="2" hidden><section class="panel"><h2>Review your clip plan</h2><p class="source-note">Your source and settings are ready for a final check.</p>${action}</section></div><div class="wizard-controls"><button type="button" id="previous" hidden>Back</button><button type="button" class="primary" id="next">Continue to style</button></div><p id="wizard-error" role="alert" class="error"></p></div>${preview}</div>`,
  production: `<div class="board"><div class="column"><div class="column-title">Ingest <span>Source desk</span></div>${source}<p class="note">One source, several possible cuts. Start with the recording you want to repurpose.</p></div><div class="column"><div class="column-title">Configure <span>Clip recipe</span></div>${settings}</div><div class="column"><div class="column-title">Review <span>Output desk</span></div>${preview}${action}</div></div>`,
  screening: `<div class="screening-grid"><div>${preview}${source}</div><div>${settings}${action}</div></div>`
};
document.body.innerHTML = `${header}<main id="main" class="layout">${heading}${layouts[design[0]]}</main><footer class="footer"><span>${design[2]} · ${String(designs.indexOf(design)+1).padStart(2,'0')} / 05</span><span>Local prototype · No account or upload required</span></footer><dialog id="result" aria-labelledby="result-title"><h2 id="result-title">Your clip plan is ready</h2><p id="result-description"></p><div id="result-settings"></div><p class="hint">This is a configuration preview, not generated video.</p><div class="dialog-actions"><button type="button" id="download-plan" class="primary">Download plan</button><button type="button" id="close-result">Back to editing</button></div></dialog>`;
const $ = id => document.getElementById(id);
let selectedSource = null;
let ratio = '9:16';
let objectUrl = null;
let currentStep = 0;
let latestPlan = null;
const video = $('video');
function updateSummary() {
  $('output-summary').textContent = `${$('count').value} clips · ${ratio}`;
  $('length-summary').textContent = $('duration').value;
}
function setSource(source, mediaUrl) {
  video.pause();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = source.kind === 'file' ? mediaUrl : null;
  selectedSource = source;
  $('source-name').textContent = source.name;
  $('source-error').textContent = '';
  $('seek').value = 0;
  $('time').textContent = '0:00';
  $('empty-preview').hidden = Boolean(mediaUrl);
  $('caption').hidden = !mediaUrl;
  $('play').disabled = true;
  $('seek').disabled = true;
  if (mediaUrl) {
    $('preview-note').textContent = 'Loading preview…';
    video.src = mediaUrl;
  } else {
    video.removeAttribute('src');
    video.load();
    $('empty-preview').querySelector('p').textContent = 'Link added. Video playback requires the connected app.';
    $('preview-note').textContent = 'Link saved for the clip plan';
  }
}
$('load-sample').addEventListener('click', () => {
  $('source-url').value = '';
  $('source-file').value = '';
  setSource({kind:'sample',name:'ShortsCraft sample video'}, '../demo/clip-source.mp4');
});
$('source-file').addEventListener('change', event => {
  const file = event.target.files[0];
  if (!file) return;
  if (!file.type.startsWith('video/')) {
    $('source-error').textContent = 'Choose a supported video file, such as MP4 or WebM.';
    event.target.value = '';
    return;
  }
  $('source-url').value = '';
  setSource({kind:'file',name:file.name},URL.createObjectURL(file));
});
function loadLink() {
  try {
    const url = new URL($('source-url').value.trim());
    const allowed = ['youtube.com','www.youtube.com','m.youtube.com','youtu.be'];
    const id = url.hostname === 'youtu.be' ? url.pathname.slice(1) : (url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)$/)?.[1]);
    if (url.protocol !== 'https:' || !allowed.includes(url.hostname) || !/^[\w-]{11}$/.test(id || '')) throw new Error('invalid');
    $('source-file').value = '';
    setSource({kind:'url',name:url.href},null);
  } catch {
    $('source-error').textContent = 'Enter a valid HTTPS YouTube video link, then select Use link.';
    $('source-url').focus();
  }
}
$('load-url').addEventListener('click',loadLink);
$('source-url').addEventListener('keydown',event=>{if(event.key==='Enter') loadLink();});
video.addEventListener('loadedmetadata',()=>{
  $('play').disabled = false;
  $('seek').disabled = !Number.isFinite(video.duration);
  $('preview-note').textContent = 'Sample caption overlay · Audio muted';
});
video.addEventListener('error',()=>{
  $('empty-preview').hidden = false;
  $('caption').hidden = true;
  $('empty-preview').querySelector('p').textContent = 'This video could not be played. Choose an MP4 or load the sample.';
  $('preview-note').textContent = 'Preview unavailable';
  $('play').disabled = true;
  $('seek').disabled = true;
});
$('play').addEventListener('click', async()=>{
  if (!video.paused) return video.pause();
  try { await video.play(); } catch { $('preview-note').textContent = 'Playback failed. Choose another video.'; }
});
video.addEventListener('play',()=>{$('play').textContent='Pause preview';});
video.addEventListener('pause',()=>{$('play').textContent='Play preview';});
video.addEventListener('timeupdate',()=>{
  $('seek').value = video.duration ? video.currentTime / video.duration * 100 : 0;
  $('time').textContent = `${Math.floor(video.currentTime/60)}:${String(Math.floor(video.currentTime%60)).padStart(2,'0')}`;
});
$('seek').addEventListener('input',()=>{if(Number.isFinite(video.duration))video.currentTime = video.duration * Number($('seek').value)/100;});
document.querySelectorAll('[data-ratio]').forEach(button=>button.addEventListener('click',()=>{
  ratio = button.dataset.ratio;
  document.querySelectorAll('[data-ratio]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
  $('frame').style.aspectRatio = ratio.replace(':','/');
  $('frame').style.width = ratio==='9:16'?'':ratio==='1:1'?'290px':'440px';
  $('ratio-label').textContent = ratio;
  $('empty-preview').querySelector('strong').textContent = ratio;
  updateSummary();
}));
$('framing').addEventListener('change',()=>{video.style.objectFit=$('framing').value;});
$('captions').addEventListener('change',()=>{$('frame').className=`frame ${$('captions').value}`;});
['count','duration'].forEach(id=>$(id).addEventListener('change',updateSummary));
function showStep(step) {
  if(step>0 && !selectedSource){$('wizard-error').textContent='Add a video or load the sample before continuing.';return;}
  currentStep=step;
  $('wizard-error').textContent='';
  document.querySelectorAll('[data-pane]').forEach(pane=>{pane.hidden=Number(pane.dataset.pane)!==step;});
  document.querySelectorAll('[data-step]').forEach(button=>{if(Number(button.dataset.step)===step)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');});
  $('previous').hidden=step===0;
  $('next').hidden=step===2;
  $('next').textContent=step===0?'Continue to style':'Review clip plan';
}
if(design[0]==='focus'){
  document.querySelectorAll('[data-step]').forEach(button=>button.addEventListener('click',()=>showStep(Number(button.dataset.step))));
  $('next').addEventListener('click',()=>showStep(currentStep+1));
  $('previous').addEventListener('click',()=>showStep(currentStep-1));
}
$('generate').addEventListener('click',async()=>{
  if(!selectedSource){$('source-error').textContent='Add a source video or load the sample first.';$('source-url').focus();return;}
  latestPlan={prototype:true,source:selectedSource,format:ratio,clips:Number($('count').value),length:$('duration').value,framing:$('framing').value,captions:$('captions').value,openingHook:$('hook').checked,language:$('language').value,topic:$('topic').value.trim()};
  $('generate').disabled=true;
  $('generate').textContent='Preparing preview…';
  $('status').textContent='Preparing the local configuration preview…';
  await new Promise(resolve=>setTimeout(resolve,400));
  $('result-description').textContent=`${latestPlan.clips} clips · ${latestPlan.format} · ${latestPlan.length}. Source: ${latestPlan.source.name}`;
  $('result-settings').replaceChildren();
  for(const [label,value] of [['Framing',latestPlan.framing],['Captions',latestPlan.captions],['Opening hook',latestPlan.openingHook?'On':'Off'],['Language',latestPlan.language],['Topic',latestPlan.topic||'No topic filter']]){
    const row=document.createElement('div');row.className='meta-row';
    const name=document.createElement('span');name.textContent=label;
    const data=document.createElement('b');data.textContent=value;
    row.append(name,data);$('result-settings').append(row);
  }
  $('generate').disabled=false;
  $('generate').textContent='Preview clip plan';
  $('status').textContent='Plan ready. No video has been rendered.';
  $('result').showModal();
});
$('close-result').addEventListener('click',()=>{$('result').close();});
$('download-plan').addEventListener('click',()=>{
  if(!latestPlan)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(latestPlan,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='shortscraft-clip-plan.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
});
window.addEventListener('pagehide',()=>{if(objectUrl)URL.revokeObjectURL(objectUrl);});
