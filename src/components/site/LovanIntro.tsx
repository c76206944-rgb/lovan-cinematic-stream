import { useEffect, useState } from "react";

const key = "lovan-intro-v1";
function pulse() {
  try {
    const Audio = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) return;
    const ctx = new Audio(), now = ctx.currentTime;
    const gain = ctx.createGain(), filter = ctx.createBiquadFilter();
    filter.type = "lowpass"; filter.frequency.value = 450;
    gain.connect(filter); filter.connect(ctx.destination);
    gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(.14, now+.08); gain.gain.exponentialRampToValueAtTime(.001, now+1.25);
    const osc = ctx.createOscillator(); osc.type = "sine"; osc.frequency.setValueAtTime(85, now); osc.frequency.exponentialRampToValueAtTime(42, now+.6); osc.connect(gain); osc.start(now); osc.stop(now+1.3);
    osc.onended = () => void ctx.close();
  } catch {}
}
export function LovanIntro() {
  const [visible,setVisible] = useState(false);
  useEffect(() => {
    try { if(sessionStorage.getItem(key)) return; sessionStorage.setItem(key,"1"); } catch {}
    if(window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setVisible(true); const t=window.setTimeout(()=>setVisible(false),5000); return ()=>clearTimeout(t);
  },[]);
  return <>{visible && <div className="lovan-intro" role="region" aria-label="Welcome to LOVAN">
    <div className="lovan-mark"><svg viewBox="0 0 320 220" aria-hidden="true"><defs><linearGradient id="lovan-red" x2="1" y2="1"><stop stopColor="#ff5347"/><stop offset=".5" stopColor="#e50914"/><stop offset="1" stopColor="#6d0000"/></linearGradient></defs><path d="M100 22h48v130h100v45H100z" fill="url(#lovan-red)"/><path d="M100 22l-18 15v143l18 17z" fill="#680000"/>{Array.from({length:6},(_,i)=><rect key={i} x="87" y={45+i*21} width="8" height="13" rx="2" fill="#080808"/>)}<ellipse cx="163" cy="116" rx="135" ry="40" transform="rotate(-18 163 116)" fill="none" stroke="#ff2828" strokeWidth="4" className="lovan-orbit"/></svg><div className="lovan-word">LO<span>VAN</span><small>.SITE</small></div><p>WATCH • ENJOY • DREAM</p></div>
    <button type="button" onClick={()=>setVisible(false)} className="lovan-skip">Skip intro</button>
  </div>}<button type="button" className="lovan-replay" onClick={()=>{setVisible(true);pulse();window.setTimeout(()=>setVisible(false),5000)}} aria-label="Replay LOVAN intro with sound">▶ LOVAN intro</button>
  <style>{`.lovan-intro{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:radial-gradient(ellipse at center,#240506,#050505 70%);color:white;animation:lovan-end 5s forwards;pointer-events:none}.lovan-mark{text-align:center;width:min(75vw,420px);animation:lovan-rise 1.4s both}.lovan-mark svg{width:65%;display:block;margin:auto;filter:drop-shadow(0 0 14px #c40000)}.lovan-orbit{stroke-dasharray:900;stroke-dashoffset:900;animation:lovan-draw 2s .7s forwards}.lovan-word{font-size:clamp(38px,8vw,72px);font-weight:900;letter-spacing:-.06em}.lovan-word span{color:#ed101b}.lovan-word small{font-size:.35em;letter-spacing:0}.lovan-mark p{font-size:12px;letter-spacing:.25em}.lovan-skip{position:absolute;right:20px;bottom:24px;pointer-events:auto;background:#222;color:white;border:1px solid #777;border-radius:6px;padding:10px 16px}.lovan-replay{position:fixed;right:12px;bottom:12px;z-index:20;background:#210606;color:white;border:1px solid #a22;border-radius:6px;padding:8px;font-size:11px}@keyframes lovan-rise{from{opacity:0;transform:scale(.7)}to{opacity:1;transform:scale(1)}}@keyframes lovan-draw{to{stroke-dashoffset:0}}@keyframes lovan-end{0%,80%{opacity:1}99%{opacity:0}100%{opacity:0;visibility:hidden}}@media(prefers-reduced-motion:reduce){.lovan-intro{display:none}}`}</style></>;
}
