// The movement of the round 3 portraits: each state sets a pose (custom properties, with a transition from one to the next)
// and its own loop (animations of transform and opacity only).
const pose = (s, vars) => `.rf[data-s=${s}]{${Object.entries(vars).map(([k, v]) => `--${k}:${v}`).join(';')}}`;

// hx hy hr head · lx lr lean · fx fy features (the head turning) · ex ey gaze · esl esr eye size · ul ur upper lids (0 open, 14 shut)
// ral rar lid slant · dl dr lower lids · bl br brow height · bal bar brow slant · ma mouth fill
const POSES = {
  idle: { ul: 1.6, ur: 1.6 },
  still: { ul: 1.6, ur: 1.6 },
  queued: { ul: 5, ur: 5, hr: '3deg', hy: 1, bl: .6, br: .6, ex: 1.6, fx: .8 },
  working: { ul: 3.2, ur: 3.2, ral: '5deg', rar: '-5deg', ey: 2.2, fy: 2, hy: 1.6, bl: 2, br: 2, bal: '7deg', bar: '-7deg' },
  reviewing: { ul: 5.4, dl: 6.4, ur: 0, esr: 1.14, esl: .96, hr: '-8deg', hx: 1.6, lr: '2deg', fx: 1.6, ex: 1.2, bl: 2.4, bal: '8deg', br: -2.6, bar: '-6deg' },
  thinking: { ul: 1, ur: 2.4, ex: 2.6, ey: -2.8, fx: 2.2, fy: -1.8, hr: '9deg', hx: .6, bl: -2.4, bal: '-4deg', br: 1, bar: '-4deg' },
  planning: { ul: 0, ur: 0, ey: -2, fy: -1.6, hy: -1, bl: -2.4, br: -2.4, esl: 1.04, esr: 1.04, hr: '-2deg' },
  waiting: { ul: 0, ur: 0, esl: 1.16, esr: 1.16, hy: -.6, fy: -.6, bl: -3, br: -3, bal: '-8deg', bar: '8deg', ls: 1.02 },
  done: { ul: 0, ur: 0, dl: 10.2, dr: 10.2, esl: 1.06, esr: 1.06, hy: -1.6, fy: -1, bl: -2.2, br: -2.2, bal: '-6deg', bar: '6deg' },
  failed: { ul: 4.6, ur: 4.6, ral: '-20deg', rar: '20deg', ey: 1.8, fy: 1.4, hy: 3.4, hr: '-9deg', hx: -1, bl: .4, br: .4, bal: '-24deg', bar: '24deg' },
  offline: { ul: 8.6, ur: 8.6, dl: 8, dr: 8, hy: 5.4, hr: '5deg', fy: 2.6, bl: 3, br: 3 },
};
const unit = (k, v) => (typeof v === 'number' && !/^(es|ls)/.test(k) ? `${v}px` : v);

export const RIG_CSS = `
.rf{--rf-tile:#12161c;--rf-ink:#f1f3f6;--rf-in:color-mix(in srgb,var(--c) 13%,#0b0e13);--c-l:color-mix(in srgb,var(--c) 62%,#fff);--c-d:color-mix(in srgb,var(--c) 52%,#07090c);--c-x:color-mix(in srgb,var(--c) 22%,#05070a);--c-t:color-mix(in srgb,var(--c) 42%,#0b0e13);--c-i:color-mix(in srgb,var(--c) 26%,#fff);--c-e:color-mix(in srgb,var(--c) 78%,#fff);--st:color-mix(in srgb,var(--c) 6%,#434e60);--st-l:color-mix(in srgb,var(--c) 8%,#8592a4);--st-j:color-mix(in srgb,var(--c) 7%,#748194);--st-m:color-mix(in srgb,var(--c) 16%,#667386);--st-h:color-mix(in srgb,var(--c) 10%,#b4c0cf);--st-d:color-mix(in srgb,var(--c) 8%,#29313c);--st-b:color-mix(in srgb,var(--c) 18%,#252d38);--rf-sign:var(--c-l);
--hx:0px;--hy:0px;--hr:0deg;--lx:0px;--lr:0deg;--ls:1;--fx:0px;--fy:0px;--ex:0px;--ey:0px;--esl:1;--esr:1;--ul:0px;--ur:0px;--ral:0deg;--rar:0deg;--dl:0px;--dr:0px;--bl:0px;--br:0px;--bal:0deg;--bar:0deg;display:block;flex:none;overflow:hidden}
.rf-tile{fill:var(--rf-tile)}
.rf-frame{fill:none;stroke:#2e3541;stroke-width:1.5;transition:stroke .3s,opacity .3s}
${Object.entries(POSES).map(([s, v]) => pose(s, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unit(k, x)])))).join('\n')}
.rf-small[data-s]{--lr:0deg}
.rf :is(.lean,.head,.feat,.eye,.gz,.up,.lo,.brow,.mouth,.hand,.hm,.acc-cap,.acc-antenna,.acc-boom,.acc-loupe,.acc-bell,.acc-stache,.acc-bow,.acc-glasses,.acc-pen,.jawp,.piston,.sg,.iris,.ml){transform-box:view-box}
.rf .lean{transform:translate(var(--lx),0) rotate(var(--lr)) scale(var(--ls));transform-origin:48px 96px;transition:transform .45s cubic-bezier(.3,1.3,.5,1)}
.rf .head{transform:translate(var(--hx),var(--hy)) rotate(var(--hr));transform-origin:48px 70px;transition:transform .5s cubic-bezier(.3,1.5,.5,1)}
.rf .feat{transform:translate(var(--fx),var(--fy));transition:transform .4s cubic-bezier(.3,1.2,.5,1)}
.rf .gz{transform:translate(var(--ex),var(--ey));transition:transform .28s cubic-bezier(.3,1.2,.5,1)}
.rf-shell .gz{transform:translate(calc(var(--ex)*1.2),calc(var(--ey)*1.2))}.rf .core{transform:translate(calc(var(--ex)*.5),calc(var(--ey)*.6));transition:transform .28s}
.rf .eye{transition:transform .3s cubic-bezier(.3,1.6,.5,1)}
.rf .eye-l{transform:scale(var(--esl))}.rf .eye-r{transform:scale(var(--esr))}
.rf .up{transition:transform .22s ease-out}.rf .eye-l .up{transform:translateY(var(--ul)) rotate(var(--ral))}.rf .eye-r .up{transform:translateY(var(--ur)) rotate(var(--rar))}
.rf .lo{transition:transform .25s ease-out}.rf .eye-l .lo{transform:translateY(calc(var(--dl)*-1))}.rf .eye-r .lo{transform:translateY(calc(var(--dr)*-1))}
.rf .brow{transition:transform .3s cubic-bezier(.3,1.6,.5,1)}.rf .brow-l{transform:translateY(var(--bl)) rotate(var(--bal))}.rf .brow-r{transform:translateY(var(--br)) rotate(var(--bar))}
.rf .md{transition:d .26s ease-out}
.rf .mi{fill:#0a0d11}.rf[data-s=done] .mi{fill:var(--rf-ink)}.rf-shell[data-s=done] .mi,.rf-machine[data-s=done] .mi{fill:var(--c-i)}
.rf .iris{transition:transform .35s}.rf[data-s=waiting] .iris{transform:scale(1.22)}.rf[data-s=reviewing] .iris{transform:scale(.82)}.rf[data-s=working] .iris{transform:scale(.88)}
.rf .jawp{transition:transform .26s}.rf[data-s=waiting] .jawp,.rf[data-s=done] .jawp{transform:translateY(1.8px)}
.rf .hand{transform:translateY(46px);transition:transform .45s cubic-bezier(.3,1.5,.5,1)}.rf[data-s=waiting] .hand{transform:none}.rf-small[data-s=waiting] .hand{transform:translate(-6px,-4px)}
.rf .wave{transform-origin:77px 92px;transform-box:view-box}.rf .scan{opacity:0}
/* the sign, the lights and the frame take the state's color */
.rf .sg{opacity:0;transform:scale(.4);transition:opacity .2s,transform .35s cubic-bezier(.3,1.7,.5,1)}
${['queued', 'working', 'reviewing', 'thinking', 'planning', 'waiting', 'done', 'failed', 'offline'].map(s => `.rf[data-s=${s}] .sg-${s}`).join(',')}{opacity:1;transform:none}
.rf[data-s=idle] .sg-back,.rf[data-s=still] .sg-back{opacity:0}
.rf[data-s=waiting]{--rf-sign:#ff9a4d}.rf[data-s=done]{--rf-sign:#6fd39b}.rf[data-s=failed]{--rf-sign:#ff6a60}.rf[data-s=offline],.rf[data-s=queued]{--rf-sign:#9aa5b4}
.rf:is([data-s=working],[data-s=reviewing],[data-s=thinking],[data-s=planning]) .rf-frame{stroke:var(--c);stroke-width:2.4}
.rf:is([data-s=waiting],[data-s=done],[data-s=failed]) .rf-frame{stroke:var(--rf-sign);stroke-width:3.6}
.rf[data-s=queued] .rf-frame{stroke:#6b7685;stroke-dasharray:6 5}
.rf[data-s=offline] .lean{opacity:.42;filter:grayscale(1)}.rf[data-s=offline] .led{opacity:.2}
/* the accessory takes part */
.rf [class^=acc-]{transition:transform .45s cubic-bezier(.3,1.5,.5,1)}
.rf .acc-cap{transform-origin:48px 28px}.rf[data-s=thinking] .acc-cap{transform:translate(1px,-1.6px) rotate(6deg)}.rf[data-s=waiting] .acc-cap{transform:translateY(-1px)}.rf[data-s=failed] .acc-cap{transform:translate(-3px,1px) rotate(-11deg)}.rf[data-s=done] .acc-cap{transform:translateY(-1.6px) rotate(4deg)}.rf[data-s=working] .acc-cap{transform:translateY(.8px)}
.rf .acc-antenna{transform-origin:73px 41px}.rf[data-s=failed] .acc-antenna{transform:rotate(58deg)}.rf[data-s=offline] .acc-antenna{transform:rotate(34deg)}.rf:is([data-s=idle],[data-s=still]) .acc-antenna{transform:rotate(10deg)}.rf[data-s=waiting] .acc-antenna{transform:scaleY(1.2)}
.rf .acc-boom{transform-origin:72.4px 46px;transform:rotate(-64deg)}.rf:is([data-s=planning],[data-s=waiting],[data-s=working]) .acc-boom{transform:none}.rf[data-s=done] .acc-boom{transform:rotate(-30deg)}
.rf .acc-loupe{transform-origin:70.6px 37px;transform:rotate(84deg)}.rf[data-s=reviewing] .acc-loupe{transform:none}.rf[data-s=failed] .acc-loupe{transform:rotate(-28deg) translateY(3px)}.rf[data-s=working] .acc-loupe{transform:rotate(70deg)}
.rf .acc-bell{transform-origin:48px 18px}.rf[data-s=failed] .acc-bell{transform:translate(-5px,2px) rotate(-18deg)}.rf[data-s=waiting] .acc-bell{transform:translateY(-1px)}
.rf .acc-stache{transform-origin:48px 57px}.rf[data-s=done] .acc-stache{transform:translateY(-1.4px) scale(1.12,1.06)}.rf[data-s=failed] .acc-stache{transform:translateY(-1px) scale(.9,1.06)}.rf[data-s=reviewing] .acc-stache{transform:rotate(-5deg)}.rf[data-s=thinking] .acc-stache{transform:translateX(1.6px) rotate(4deg)}.rf[data-s=waiting] .acc-stache{transform:translateY(-2px)}
.rf .acc-bow{transform-origin:48px 82px}.rf[data-s=failed] .acc-bow{transform:translateY(2px) rotate(-22deg)}.rf[data-s=done] .acc-bow{transform:scale(1.12)}
.rf .acc-glasses{transform-origin:48px 43px}.rf[data-s=thinking] .acc-glasses{transform:translateY(-1px)}.rf[data-s=failed] .acc-glasses{transform:translateY(3.4px) rotate(9deg)}.rf[data-s=queued] .acc-glasses{transform:translateY(1.6px)}.rf[data-s=waiting] .acc-glasses{transform:translateY(-.6px) scale(1.06)}
.rf .acc-fins{transform-origin:48px 32px;transform-box:view-box}.rf[data-s=working] .acc-fins{transform:scaleY(1.06)}.rf[data-s=failed] .acc-fins{transform:scaleY(.82) skewX(-6deg)}.rf[data-s=offline] .acc-fins{transform:scaleY(.8)}.rf[data-s=done] .acc-fins{transform:scaleY(1.12)}
.rf .acc-sensor{transition:transform .4s}.rf[data-s=reviewing] .acc-sensor{transform:translate(1.6px,1px)}.rf[data-s=thinking] .acc-sensor{transform:translate(1.4px,-2px)}.rf[data-s=failed] .acc-sensor{transform:translateY(2.4px)}
.rf .acc-pen{transform-origin:72px 46px}.rf[data-s=working] .acc-pen{transform:translate(-3px,36px)}.rf[data-s=planning] .acc-pen{transform:translate(4px,20px) rotate(-10deg)}.rf[data-s=failed] .acc-pen{transform:rotate(36deg) translate(2px,4px)}.rf-small[data-s=working] .acc-pen{transform:translate(-2px,20px)}

/* loops: calm at rest, alive at work, unmistakable when calling, done or failed */
.rf:not([data-s=still],[data-s=offline]) .breath{animation:rf-breath 4.8s ease-in-out var(--d) infinite}
.rf:is([data-s=idle],[data-s=queued],[data-s=thinking],[data-s=waiting],[data-s=planning]) .upb{animation:rf-blink 5.6s var(--d) infinite}
.rf.swap .upb{animation:rf-swap .3s 1}
.rf[data-s=queued] .gz{animation:rf-glance 6s ease-in-out infinite}.rf[data-s=queued] .hl{animation:rf-sway 6s ease-in-out infinite;transform-origin:48px 70px;transform-box:view-box}
.rf[data-s=queued] .hand2{animation:rf-turn 4s linear infinite}
.rf[data-s=working] .gl{animation:rf-read 1.5s steps(5,end) infinite}.rf[data-s=working] .hl{animation:rf-bob .75s ease-in-out infinite alternate}
.rf[data-s=working] .sg-working rect{animation:rf-bar .9s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}.rf[data-s=working] .sg-working rect:nth-child(2){animation-delay:.15s}.rf[data-s=working] .sg-working rect:nth-child(3){animation-delay:.3s}
.rf[data-s=working] .acc-pen{animation:rf-write .5s ease-in-out infinite alternate}.rf[data-s=working] .led{animation:rf-led .5s steps(2) infinite}
.rf[data-s=reviewing] .hm{animation:rf-inspect 3.2s ease-in-out infinite}.rf[data-s=reviewing] .scan{animation:rf-scan 1.8s ease-in-out infinite}.rf[data-s=reviewing] .sg-reviewing{animation:rf-search 1.8s ease-in-out infinite}
.rf[data-s=thinking] .gl{animation:rf-orbit 3.4s ease-in-out infinite}.rf[data-s=thinking] .hl{animation:rf-tilt 3.4s ease-in-out infinite;transform-origin:48px 70px;transform-box:view-box}
.rf[data-s=thinking] .sg-thinking circle{animation:rf-dot 1.8s infinite}.rf[data-s=thinking] .sg-thinking circle:nth-child(2){animation-delay:.3s}.rf[data-s=thinking] .sg-thinking circle:nth-child(3){animation-delay:.6s}
.rf[data-s=planning] .feat{animation:rf-turnhead 3.6s cubic-bezier(.6,0,.3,1) infinite}.rf[data-s=planning] .ml{animation:rf-talk .42s ease-in-out infinite alternate}.rf[data-s=planning] .gl{animation:rf-options 3.6s cubic-bezier(.6,0,.3,1) infinite}
.rf[data-s=planning] .sg-planning rect{animation:rf-dot 3.6s infinite}.rf[data-s=planning] .sg-planning rect:nth-of-type(2){animation-delay:.6s}.rf[data-s=planning] .sg-planning rect:nth-of-type(3){animation-delay:1.2s}
.rf[data-s=waiting] .wave{animation:rf-wave 1.1s ease-in-out infinite}.rf[data-s=waiting] .hl{animation:rf-call 2.2s ease-in-out infinite}.rf[data-s=waiting] .signs{animation:rf-jump 1.1s ease-in-out infinite}.rf[data-s=waiting] .rf-frame{animation:rf-alert 1.1s ease-in-out infinite}
.rf[data-s=waiting] .acc-bell{animation:rf-ring .22s ease-in-out infinite alternate}.rf[data-s=waiting] .led{animation:rf-led .55s steps(2) infinite}
.rf[data-s=done] .hl{animation:rf-hop .8s cubic-bezier(.3,0,.4,1) 1,rf-nod 3.6s ease-in-out .8s infinite}.rf[data-s=done] .check{stroke-dasharray:20;animation:rf-draw .5s ease-out 1}.rf[data-s=done] .acc-cap{animation:rf-toss .8s ease-out 1}.rf[data-s=done] .acc-bow{animation:rf-spin .7s ease-out 1}
.rf[data-s=failed] .hl{animation:rf-shake .5s linear 1,rf-sag 4.4s ease-in-out .5s infinite}.rf[data-s=failed] .eye-r .flick{animation:rf-flick 2.6s steps(1) infinite}.rf[data-s=failed] .sg-failed{animation:rf-pulse 1.6s ease-in-out infinite}.rf[data-s=failed] .led{animation:rf-flick 2.6s steps(1) infinite}
@keyframes rf-breath{50%{transform:translateY(.9px)}}
@keyframes rf-blink{0%,93%,100%{transform:none}95.5%{transform:translateY(14px)}}
@keyframes rf-swap{45%{transform:translateY(14px)}}
@keyframes rf-glance{0%,20%,100%{transform:translate(2.6px,0)}40%,75%{transform:translate(-3px,.4px)}}
@keyframes rf-sway{0%,20%,100%{transform:rotate(1deg)}40%,75%{transform:rotate(-4deg)}}
@keyframes rf-turn{to{transform:rotate(360deg)}}
@keyframes rf-read{from{transform:translateX(-2.4px)}to{transform:translateX(2.8px)}}
@keyframes rf-bob{to{transform:translateY(1.3px)}}
@keyframes rf-bar{0%,100%{transform:scaleY(.35)}50%{transform:scaleY(1.5)}}
@keyframes rf-write{from{translate:-5px 0}to{translate:4px 1px}}
@keyframes rf-led{50%{opacity:.25}}
@keyframes rf-inspect{0%,100%{transform:translate(-1.6px,0)}50%{transform:translate(2px,1px)}}
@keyframes rf-scan{0%{transform:translateY(30px);opacity:0}20%,80%{opacity:.75}100%{transform:translateY(62px);opacity:0}}
@keyframes rf-search{50%{transform:translate(2px,2px)}}
@keyframes rf-orbit{0%,100%{transform:none}30%{transform:translate(-1.2px,.6px)}60%{transform:translate(.4px,1.4px)}}
@keyframes rf-tilt{50%{transform:rotate(3deg) translateY(-.6px)}}
@keyframes rf-dot{0%,100%{opacity:.18}40%,70%{opacity:1}}
@keyframes rf-turnhead{0%,24%,100%{transform:translate(-3.4px,var(--fy))}33%,57%{transform:translate(0,calc(var(--fy) - 1.4px))}66%,90%{transform:translate(3.4px,var(--fy))}}
@keyframes rf-options{0%,24%,100%{transform:translateX(-2.2px)}33%,57%{transform:none}66%,90%{transform:translateX(2.2px)}}
@keyframes rf-talk{from{transform:scaleY(.45)}to{transform:scaleY(1.25)}}
@keyframes rf-wave{0%,100%{transform:rotate(-9deg)}50%{transform:rotate(11deg)}}
@keyframes rf-call{0%,40%,100%{transform:none}10%{transform:translateY(-2.2px)}20%{transform:none}30%{transform:translateY(-1.4px)}}
@keyframes rf-jump{0%,100%{transform:none}40%{transform:translateY(-2.4px) scale(1.16)}}
@keyframes rf-alert{50%{opacity:.45}}
@keyframes rf-ring{from{rotate:-13deg}to{rotate:13deg}}
@keyframes rf-hop{0%{transform:translateY(3px)}30%{transform:translateY(-2.6px)}55%{transform:translateY(1.4px)}75%{transform:translateY(-1.6px)}}
@keyframes rf-nod{0%,60%,100%{transform:none}70%{transform:translateY(1.8px)}80%{transform:none}90%{transform:translateY(1.4px)}}
@keyframes rf-draw{from{stroke-dashoffset:20}to{stroke-dashoffset:0}}
@keyframes rf-toss{35%{translate:0 -1.4px}70%{translate:0 .8px}}
@keyframes rf-spin{from{rotate:-180deg}}
@keyframes rf-shake{0%,100%{transform:none}15%,55%{transform:translateX(-3.4px)}35%,75%{transform:translateX(3.4px)}}
@keyframes rf-sag{50%{transform:translateY(1.2px) rotate(-1deg)}}
@keyframes rf-flick{0%,44%{opacity:1}46%{opacity:.2}50%{opacity:1}54%{opacity:.15}72%{opacity:1}80%,84%{opacity:.2}}
@keyframes rf-pulse{50%{opacity:.5}}
.rf-static .rf *,.rf-static.rf *{animation:none!important;transition:none!important}
@media (prefers-reduced-motion:reduce){.rf *{animation:none!important;transition:none!important}}
`;
