/**
 * Privacy overlay views (no Electron imports, so they can be unit-tested).
 *
 * While anything is being sent to the AI, an always-on-top pale red box says so in
 * plain words: one row per direction ("what you say → AI → the other party",
 * "Chrome's audio → AI → you"), each with a voice indicator and its own Pause,
 * plus "Stop all". During a presence check the box flashes, shows a countdown
 * and "I'm here".
 *
 * Both pages are plain data: URLs without preload or Node access. The box
 * reports a click by changing document.title, which the main process watches.
 */

export type OverlayDirection = 'send' | 'receive'

export interface OverlayRow {
  direction: OverlayDirection
  paused: boolean
  /** Plain words: whose audio → AI → who hears it. */
  text: string
}

export interface SendPrivacyOverlayState {
  /** Anything running (send and/or receive). */
  sending: boolean
  rows: OverlayRow[]
  /** Every running direction is paused. */
  paused: boolean
  header: string
  pauseLabel: string
  resumeLabel: string
  stopAllLabel: string
  /** Presence check running: everything stops when the countdown ends without a click. */
  prompt: boolean
  promptSeconds: number
  /** Contains {seconds}. */
  promptTitle: string
  /** Hover text. */
  promptDetail: string
  confirmLabel: string
}

/** Pale red box with dark red text: noticeable without shouting. */
export const LIVE_BG = '#fdecea'
export const PAUSED_BG = '#eceef1'
/** Flashes between LIVE_BG and this while asking "still there?". */
export const ALERT_BG = '#f28b82'
const TEXT_RED = '#8c1d18'
const TEXT_GREY = '#5f6670'
const ACTION_RED = '#b3261e'
const BORDER_RED = '#e0a39c'

export const BOX_WIDTH = 440
const HEADER_H = 34
const ROW_H = 44
const FOOTER_H = 44

/** Window height for a number of rows. */
export function boxHeight(rowCount: number): number {
  return HEADER_H + Math.max(1, Math.min(2, rowCount)) * ROW_H + FOOTER_H
}

const MAX_TEXT = 120

function clip(value: unknown, fallback: string): string {
  const text = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : ''
  return (text || fallback).slice(0, MAX_TEXT)
}

function clampSeconds(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 60
  return Math.min(600, Math.max(0, n))
}

/** Validate what the renderer sent; anything malformed means "nothing running". */
export function sanitizeOverlayState(raw: unknown): SendPrivacyOverlayState {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const rawRows = Array.isArray(value.rows) ? value.rows : []
  const seen = new Set<string>()
  const rows: OverlayRow[] = []
  for (const item of rawRows) {
    const row = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const direction = row.direction === 'receive' ? 'receive' : row.direction === 'send' ? 'send' : null
    if (!direction || seen.has(direction)) continue
    seen.add(direction)
    rows.push({ direction, paused: row.paused === true, text: clip(row.text, direction === 'send' ? 'Your voice → AI → the other party' : 'Call audio → AI → you') })
  }
  rows.sort((a, b) => (a.direction === 'send' ? 0 : 1) - (b.direction === 'send' ? 0 : 1))
  const sending = rows.length > 0
  return {
    sending,
    rows,
    paused: sending && rows.every((row) => row.paused),
    header: clip(value.header, 'This computer is sending audio to AI'),
    pauseLabel: clip(value.pauseLabel, 'Pause'),
    resumeLabel: clip(value.resumeLabel, 'Resume'),
    stopAllLabel: clip(value.stopAllLabel, 'Stop all'),
    prompt: sending && value.prompt === true,
    promptSeconds: clampSeconds(value.promptSeconds),
    promptTitle: clip(value.promptTitle, 'Still there? Everything stops in {seconds} s'),
    promptDetail: clip(value.promptDetail, ''),
    confirmLabel: clip(value.confirmLabel, "I'm here"),
  }
}

/** Box background: pale red while anything goes out (also while asking, when it flashes), grey when all paused. */
export function overlayColor(state: SendPrivacyOverlayState): string {
  if (state.paused && !state.prompt) return PAUSED_BG
  return LIVE_BG
}

/** Below this normalized RMS the indicator stays flat (silence / room hum). */
export const METER_GATE = 0.0025

/** Loudness (0..1) of the voice indicator; quiet speech is already clearly visible. */
export function levelToLoudness(level: number): number {
  const x = Number.isFinite(level) ? level : 0
  if (x < METER_GATE) return 0
  return Math.min(1, 0.3 + Math.sqrt((x - METER_GATE) * 25))
}

const CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"

const SLASH = '<path class="slash" d="M3 3l18 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'
const MIC_SVG = `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M8.5 21h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>${SLASH}</svg>`
const SPEAKER_SVG = `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>${SLASH}</svg>`

/**
 * The box page. window.render(state) redraws it; window.level(direction, x) feeds
 * a row's voice indicator; buttons set document.title = 'act:<action>[-<direction>]:<n>'.
 */
export function bannerHtml(): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>
*{box-sizing:border-box}
html,body{margin:0;height:100%;overflow:hidden;font:13px/1.3 "Segoe UI","Microsoft YaHei",system-ui,sans-serif;color:${TEXT_RED};background:transparent;user-select:none}
#box{position:absolute;inset:0;display:flex;flex-direction:column;background:var(--a,${LIVE_BG});border:1px solid ${BORDER_RED};cursor:move;user-select:none}
#box.allpaused{color:${TEXT_GREY};border-color:#c9cdd3}
#box.prompt{animation:alarm .9s steps(2,start) infinite}
@keyframes alarm{to{background:${ALERT_BG}}}
#head{height:${HEADER_H}px;display:flex;align-items:center;padding:0 12px;font-weight:700;font-size:14px;background:rgba(140,29,24,.08);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.row{height:${ROW_H}px;display:flex;align-items:center;gap:8px;padding:0 8px 0 10px;border-top:1px solid rgba(140,29,24,.16)}
.row.paused{background:${PAUSED_BG};color:${TEXT_GREY}}
.row.paused .icon,.row.paused .meter,.row.paused .text{opacity:.8}
.icon{flex:none;display:flex;color:currentColor;opacity:.75;transition:opacity .15s,transform .15s}
.icon.talk{opacity:1;transform:scale(1.1)}
.slash{display:none}
.row.paused .slash{display:inline}
.meter{flex:none;display:flex;align-items:center;gap:3px;height:20px;width:27px}
.meter i{display:block;width:3px;height:3px;background:currentColor;transition:height .08s linear}
.text{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}
#foot{height:${FOOTER_H}px;display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:0 8px;border-top:1px solid rgba(140,29,24,.16)}
button{flex:none;border:0;border-radius:6px;padding:6px 12px;font:inherit;font-weight:650;cursor:pointer}
.row button{background:rgba(140,29,24,.12);color:inherit}
#confirm{background:${ACTION_RED};color:#fff;display:none}
#box.prompt #confirm{display:inline-block}
#stopall{background:${ACTION_RED};color:#fff}
#box.prompt #stopall{background:rgba(140,29,24,.12);color:${TEXT_RED}}
button:hover{filter:brightness(.9)}
</style></head><body>
<div id="box"><div id="head"></div><div id="rows"></div>
<div id="foot"><button id="confirm"></button><button id="stopall"></button></div></div>
<script>
var n=0,timer=0,state=null,GATE=${METER_GATE},SHAPE=[0.55,0.85,1,0.85,0.55];
var ICONS={send:${JSON.stringify(MIC_SVG)},receive:${JSON.stringify(SPEAKER_SVG)}};
var meters={};
function act(a){n+=1;document.title='act:'+a+':'+n}
document.getElementById('confirm').onclick=function(){act('confirm')};
document.getElementById('stopall').onclick=function(){act('stopall')};
// Drag to move (the main process follows the cursor): shows the move cursor, unlike an app-region.
var box=document.getElementById('box'),dragging=false;
box.addEventListener('pointerdown',function(e){
  if(e.button!==0||e.target.closest('button'))return;
  dragging=true;box.setPointerCapture(e.pointerId);act('drag-start');e.preventDefault();
});
function endDrag(){if(dragging){dragging=false;act('drag-end')}}
box.addEventListener('pointerup',endDrag);
box.addEventListener('pointercancel',endDrag);
box.addEventListener('lostpointercapture',endDrag);
function loud(x){if(!(x>=GATE))return 0;return Math.min(1,0.3+Math.sqrt((x-GATE)*25))}
function makeRow(r){
  var row=document.createElement('div');row.className='row'+(r.paused?' paused':'');
  var icon=document.createElement('span');icon.className='icon';icon.innerHTML=ICONS[r.direction];
  var meter=document.createElement('span');meter.className='meter';
  for(var i=0;i<5;i++)meter.appendChild(document.createElement('i'));
  var text=document.createElement('span');text.className='text';text.textContent=r.text;
  var btn=document.createElement('button');
  btn.textContent=r.paused?state.resumeLabel:state.pauseLabel;
  btn.onclick=function(){act((r.paused?'resume':'pause')+'-'+r.direction)};
  row.appendChild(icon);row.appendChild(meter);row.appendChild(text);row.appendChild(btn);
  var old=meters[r.direction]||{};
  meters[r.direction]={icon:icon,bars:meter.children,paused:r.paused,peak:old.peak||0,held:0,heldAt:0};
  return row;
}
window.level=function(dir,x){var m=meters[dir];x=+x||0;if(m&&x>m.peak)m.peak=x};
setInterval(function(){
  var now=Date.now();
  for(var d in meters){
    var m=meters[d],x=m.peak;m.peak=0;
    if(x>=GATE){m.held=x;m.heldAt=now}else if(now-m.heldAt<200){x=m.held}
    var v=m.paused?0:loud(x);
    for(var i=0;i<m.bars.length;i++){m.bars[i].style.height=(v>0?Math.max(4,Math.min(20,v*SHAPE[i]*(0.6+Math.random()*0.7)*20)):3)+'px'}
    m.icon.className='icon'+(v>0?' talk':'');
  }
},90);
window.render=function(s){
  state=s;
  var box=document.getElementById('box'),head=document.getElementById('head'),rows=document.getElementById('rows');
  box.style.setProperty('--a',s.color);
  box.className=s.prompt?'prompt':(s.paused?'allpaused':'');
  box.title=s.prompt?s.promptDetail:'';
  rows.innerHTML='';meters={};
  for(var i=0;i<s.rows.length;i++)rows.appendChild(makeRow(s.rows[i]));
  document.getElementById('confirm').textContent=s.confirmLabel;
  document.getElementById('stopall').textContent=s.stopAllLabel;
  clearInterval(timer);
  if(s.prompt){
    var end=Date.now()+s.promptSeconds*1000;
    var tick=function(){head.textContent=s.promptTitle.replace('{seconds}',Math.max(0,Math.ceil((end-Date.now())/1000)))};
    tick();timer=setInterval(tick,250);
  }else{head.textContent=s.header}
};
</script></body></html>`
}

export function dataUrl(html: string): string {
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}

export interface BannerAction {
  action: 'pause' | 'resume' | 'confirm' | 'stopall' | 'drag-start' | 'drag-end'
  direction?: OverlayDirection
}

/** Parse a box title change into an action, ignoring anything else. */
export function parseBannerAction(title: string): BannerAction | null {
  const match = /^act:(?:(pause|resume)-(send|receive)|(confirm|stopall|drag-start|drag-end)):\d+$/.exec(title)
  if (!match) return null
  if (match[1]) return { action: match[1] as 'pause' | 'resume', direction: match[2] as OverlayDirection }
  return { action: match[3] as 'confirm' | 'stopall' | 'drag-start' | 'drag-end' }
}
