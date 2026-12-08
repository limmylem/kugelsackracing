// The ROADBOOK's screen (docs/ROADBOOK.md): the book on the stand in the garage, opened — its cover swings back on the
// season pass inside. The Road (the season as a road: tiers as mile posts, the chapters as gates, your car where your
// points have got you, the chapter you're on), Challenges (every chapter's), Expeditions (their stages, the one under
// way, starting one), the Store (prices up front, how rare each thing is; buying; every token earned and spent) and
// the Driver File (Personal History: what never resets). What's in it is the server's (or, with no server, this
// device's: roadbook/local.js): this shows it and asks (roadbook/client.js).
//
//   openRoadbook({ tab })      closeRoadbook()       roadbookOpen()
//   (opened from the book in the garage — garage/garageScene.js — and kr.roadbook.show())

import { roadbook } from '../roadbook/client.js';
import { fmtTime } from '../quest/timing.js';
import { t } from './i18n.js';

// (a tier every TIER points: the season's own tierPoints if it has one)
const TIER = 50;
const CSS = `
/* (the page's own styles for sections, buttons, chips… don't reach in: everything here is set below) */
#rbBook, #rbBook * { all: revert; box-sizing: border-box; }
#rbBook { --sc: #8a5cff; --pink: #ff2e88; --cyan: #19e3ff; --gold: #ffc83d; --ink: #eef0ff; --dim: #9aa0bf; --panel: rgba(20, 18, 34, .86); --line: rgba(255, 255, 255, .08);
  position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; background: radial-gradient(120% 90% at 50% 40%, rgba(30, 14, 60, .55), rgba(3, 2, 8, .88)); backdrop-filter: blur(6px);
  font: 500 14px/1.45 Barlow, system-ui, sans-serif; color: var(--ink); perspective: 2400px; animation: rbFade .25s ease-out; }
@keyframes rbFade { from { opacity: 0 } }
#rbBook .ic { font-family: 'Material Symbols Outlined'; font-weight: 400; font-style: normal; line-height: 1; font-size: 20px; letter-spacing: 0; text-transform: none; display: inline-block; vertical-align: middle; }
#rbBook .ic.fill { font-variation-settings: 'FILL' 1; }
#rbBook .disp { font-family: Saira, 'Barlow Condensed', Impact, sans-serif; font-style: italic; font-weight: 900; font-stretch: 125%; text-transform: uppercase; letter-spacing: .01em; }
#rbBook .cond { font-family: 'Barlow Condensed', Barlow, sans-serif; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; }

/* the book: a stitched black-leather binding round the pages, its spine down the left */
#rbBook .book { position: relative; width: min(1200px, calc(100vw - 28px)); height: min(780px, calc(100vh - 28px)); transform-style: preserve-3d; animation: rbRise .45s cubic-bezier(.2, .8, .2, 1); }
@keyframes rbRise { from { transform: translateY(40px) rotateX(14deg) scale(.94); opacity: 0 } }
#rbBook .shell { position: absolute; inset: 0; display: grid; grid-template-columns: 30px minmax(0, 1fr); border-radius: 10px 18px 18px 10px; padding: 12px 12px 12px 0;
  background: linear-gradient(90deg, #050407, #121016 30px, #17141d 31px, #0f0d14), #0f0d14;
  box-shadow: 0 50px 120px rgba(0, 0, 0, .75), 0 0 0 1px rgba(255, 255, 255, .05), 0 0 60px color-mix(in srgb, var(--sc) 25%, transparent); }
#rbBook .shell::after { content: ''; position: absolute; inset: 5px 5px 5px 34px; border: 1px dashed rgba(255, 255, 255, .13); border-radius: 6px 14px 14px 6px; pointer-events: none; }
#rbBook .spine { position: relative; border-radius: 10px 0 0 10px; background: repeating-linear-gradient(180deg, transparent 0 46px, rgba(255, 255, 255, .06) 46px 48px), linear-gradient(90deg, #08070b, #1d1a24 60%, #0a090d); }
#rbBook .spine b { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%) rotate(-90deg); white-space: nowrap; font-size: 12px; color: color-mix(in srgb, var(--sc) 70%, #fff); opacity: .75; letter-spacing: .5em; }
#rbBook .pages { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); min-width: 0; overflow: hidden; border-radius: 4px 10px 10px 4px; z-index: 1;
  background: radial-gradient(80% 60% at 85% -10%, color-mix(in srgb, var(--sc) 28%, transparent), transparent 70%), radial-gradient(60% 50% at -10% 110%, rgba(255, 46, 136, .14), transparent 70%),
    repeating-linear-gradient(45deg, rgba(255, 255, 255, .018) 0 2px, transparent 2px 6px), repeating-linear-gradient(-45deg, rgba(0, 0, 0, .25) 0 2px, transparent 2px 6px), #0c0b12;
  box-shadow: inset 14px 0 24px -12px rgba(0, 0, 0, .9); }

/* the front cover: swings open as the book does */
#rbBook .front { position: absolute; inset: 0; z-index: 5; border-radius: 10px 18px 18px 10px; transform-origin: 0 50%; backface-visibility: hidden; display: grid; place-items: center; text-align: center; pointer-events: none;
  background: radial-gradient(70% 55% at 50% 45%, color-mix(in srgb, var(--sc) 22%, transparent), transparent 70%), repeating-linear-gradient(45deg, rgba(255, 255, 255, .03) 0 2px, transparent 2px 7px), linear-gradient(90deg, #050407, #1a1720 34px, #121017);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .06), inset 0 0 80px rgba(0, 0, 0, .8); animation: rbOpen 1s .25s cubic-bezier(.55, 0, .25, 1) forwards; }
#rbBook .front .em { display: grid; gap: 10px; justify-items: center; }
#rbBook .front .ring { width: 150px; height: 150px; border-radius: 50%; display: grid; place-items: center; border: 3px solid var(--sc); box-shadow: 0 0 30px var(--sc), inset 0 0 30px color-mix(in srgb, var(--sc) 50%, transparent); }
#rbBook .front .ring .ic { font-size: 84px; color: #fff; text-shadow: 0 0 18px var(--sc); }
#rbBook .front h2 { margin: 6px 0 0; font-size: 64px; line-height: 1; color: #fff; text-shadow: 0 0 22px var(--sc), 0 0 2px #fff; }
#rbBook .front p { margin: 0; color: var(--sc); font-size: 16px; }
@keyframes rbOpen { 0% { transform: rotateY(0) } 100% { transform: rotateY(-118deg); opacity: 0; visibility: hidden } }
#rbBook.again .front { display: none; }

/* the top bar: the logo, the tabs (slanted), the wallet, close */
#rbBook .bar { min-width: 0; display: flex; align-items: center; gap: 14px; padding: 14px 18px 12px 26px; border-bottom: 1px solid var(--line); background: linear-gradient(180deg, rgba(0, 0, 0, .45), transparent); }
#rbBook .logo { display: flex; align-items: center; gap: 8px; font-size: 22px; color: #fff; text-shadow: 0 0 14px color-mix(in srgb, var(--sc) 80%, transparent); white-space: nowrap; }
#rbBook .logo .ic { font-size: 26px; color: var(--sc); }
#rbBook .tabs { display: flex; gap: 6px; margin-left: 10px; flex: 0 1 auto; min-width: 0; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; padding: 2px 6px; }
#rbBook .tabs button { all: unset; cursor: pointer; transform: skewX(-14deg); padding: 9px 16px; border-radius: 3px; background: rgba(255, 255, 255, .05); border: 1px solid var(--line); color: var(--dim); white-space: nowrap; transition: background .15s, color .15s, box-shadow .15s; }
#rbBook .tabs button > span { display: inline-flex; align-items: center; gap: 7px; transform: skewX(14deg); font: 700 15px 'Barlow Condensed', sans-serif; text-transform: uppercase; letter-spacing: .1em; }
#rbBook .tabs button:hover { color: #fff; background: rgba(255, 255, 255, .1); }
#rbBook .tabs button:focus-visible { outline: 2px solid var(--cyan); outline-offset: 2px; }
#rbBook .tabs button.on { color: #fff; background: linear-gradient(90deg, var(--sc), color-mix(in srgb, var(--sc) 55%, var(--pink))); border-color: transparent; box-shadow: 0 0 22px color-mix(in srgb, var(--sc) 60%, transparent); }
#rbBook .wallet { margin-left: auto; display: flex; gap: 8px; flex: none; }
#rbBook .x { flex: none; }
@media (max-width: 1640px) { #rbBook .tabs button { padding: 9px 12px; } #rbBook .tabs button > span { letter-spacing: .06em; } #rbBook .coin small { display: none; } #rbBook .logo { font-size: 19px; } }
@media (max-width: 1280px) { #rbBook .tabs button > span .ic { display: none; } }
#rbBook .coin { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px 6px 6px; border-radius: 999px; background: rgba(0, 0, 0, .45); border: 1px solid var(--line); font: 700 16px 'Barlow Condensed', sans-serif; white-space: nowrap; }
#rbBook .coin i { width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-style: normal; background: radial-gradient(circle at 35% 30%, #fff6c8, var(--gold) 45%, #b07800); color: #3a2600; box-shadow: 0 0 10px rgba(255, 200, 61, .5); }
#rbBook .coin i .ic { font-size: 16px; }
#rbBook .coin.pts i { background: radial-gradient(circle at 35% 30%, #fff, var(--sc) 50%, #3c1d8f); color: #fff; box-shadow: 0 0 10px var(--sc); }
#rbBook .coin small { color: var(--dim); font-weight: 600; letter-spacing: .06em; font-size: 12px; text-transform: uppercase; }
#rbBook .x { all: unset; cursor: pointer; width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, .06); color: #fff; }
#rbBook .x:hover { background: var(--pink); } #rbBook .x:focus-visible { outline: 2px solid var(--cyan); }

#rbBook .page { overflow: auto; padding: 22px 28px 34px 30px; scrollbar-color: var(--sc) transparent; scrollbar-width: thin; }
#rbBook .err { margin: 0 0 12px; padding: 10px 14px; border-radius: 6px; background: rgba(255, 46, 136, .14); border: 1px solid var(--pink); color: #ffd1e4; font-weight: 600; }
#rbBook .note { color: var(--dim); font-size: 13px; }
#rbBook h3.sec { display: flex; align-items: center; gap: 10px; margin: 26px 0 12px; font-size: 20px; color: #fff; }
#rbBook h3.sec::after { content: ''; flex: 1; height: 2px; background: linear-gradient(90deg, color-mix(in srgb, var(--sc) 70%, transparent), transparent); }
#rbBook h3.sec .ic { color: var(--sc); }

/* the hero: the season, its clock, your tier */
#rbBook .hero { position: relative; display: grid; grid-template-columns: 1fr auto; gap: 18px 28px; align-items: center; padding: 22px 26px; border-radius: 12px; overflow: hidden;
  background: linear-gradient(105deg, rgba(0, 0, 0, .65) 30%, transparent), linear-gradient(115deg, color-mix(in srgb, var(--sc) 55%, #000), #1a0f2e 55%, color-mix(in srgb, var(--pink) 40%, #000));
  border: 1px solid color-mix(in srgb, var(--sc) 45%, transparent); box-shadow: 0 0 40px color-mix(in srgb, var(--sc) 25%, transparent); }
#rbBook .hero::before { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(-62deg, transparent 0 22px, rgba(255, 255, 255, .035) 22px 24px); pointer-events: none; }
#rbBook .hero::after { content: ''; position: absolute; right: -40px; top: -60px; width: 340px; height: 340px; border-radius: 50%; background: radial-gradient(circle, color-mix(in srgb, var(--sc) 45%, transparent), transparent 65%); filter: blur(10px); pointer-events: none; }
#rbBook .hero .kick { color: var(--cyan); font-size: 13px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
#rbBook .hero .kick b { padding: 2px 8px; border-radius: 3px; background: var(--cyan); color: #001; letter-spacing: .1em; }
#rbBook .hero .kick b.ended { background: var(--dim); } #rbBook .hero .kick b.test { background: var(--gold); }
#rbBook .hero h1 { margin: 4px 0 2px; font-size: clamp(34px, 5vw, 58px); line-height: .95; color: #fff; text-shadow: 0 0 24px color-mix(in srgb, var(--sc) 80%, transparent), 3px 3px 0 color-mix(in srgb, var(--pink) 70%, transparent); }
#rbBook .hero .tag { margin: 0; color: #d9d4ff; font-size: 16px; font-style: italic; }
#rbBook .tier { position: relative; z-index: 1; display: grid; grid-template-columns: auto 220px; gap: 6px 16px; align-items: center; }
#rbBook .badge { grid-row: 1 / span 2; width: 92px; height: 104px; display: grid; place-items: center; text-align: center; clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%);
  background: linear-gradient(160deg, #fff 0%, var(--sc) 30%, #2a0f66 100%); filter: drop-shadow(0 0 12px var(--sc)); }
#rbBook .badge > div { width: 82px; height: 94px; display: grid; place-content: center; clip-path: inherit; background: radial-gradient(circle at 50% 30%, #2a1a52, #0d0718); }
#rbBook .badge small { font: 700 11px 'Barlow Condensed', sans-serif; letter-spacing: .2em; color: var(--dim); }
#rbBook .badge b { font-size: 40px; line-height: .9; color: #fff; text-shadow: 0 0 12px var(--sc); }
#rbBook .xp { align-self: end; }
#rbBook .xp .row { display: flex; justify-content: space-between; font-size: 13px; color: #d9d4ff; }
#rbBook .meter { position: relative; height: 14px; margin-top: 6px; border-radius: 3px; background: rgba(0, 0, 0, .55); border: 1px solid rgba(255, 255, 255, .12); overflow: hidden; transform: skewX(-16deg); }
#rbBook .meter i { position: absolute; inset: 0 auto 0 0; background: linear-gradient(90deg, var(--sc), var(--pink)); box-shadow: 0 0 14px var(--pink); }
#rbBook .meter i::after { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(-45deg, rgba(255, 255, 255, .18) 0 6px, transparent 6px 12px); animation: rbStripe 1s linear infinite; }
@keyframes rbStripe { to { background-position: 17px 0 } }
#rbBook .tier .left { align-self: start; font-size: 13px; color: var(--dim); }
#rbBook .warn { position: relative; z-index: 1; grid-column: 1 / -1; display: flex; gap: 10px; align-items: center; padding: 10px 14px; border-radius: 6px; background: rgba(255, 200, 61, .12); border: 1px solid var(--gold); color: #ffe9b0; }
#rbBook .warn .ic { color: var(--gold); }

/* the road: the season's points as a road, mile posts for tiers, gates for chapters, your car on it */
#rbBook .roadwrap { position: relative; margin-top: 18px; overflow-x: auto; overflow-y: hidden; padding: 0 0 8px; scrollbar-color: var(--sc) transparent; scrollbar-width: thin; border-radius: 12px; background: rgba(0, 0, 0, .3); border: 1px solid var(--line); }
#rbBook .road { position: relative; height: 250px; }
#rbBook .asphalt { position: absolute; left: 0; right: 0; top: 128px; height: 64px; background: repeating-linear-gradient(90deg, rgba(255, 255, 255, .025) 0 3px, transparent 3px 9px), linear-gradient(180deg, #24242c, #18181f); border-top: 3px solid #3a3a46; border-bottom: 3px solid #3a3a46; }
#rbBook .asphalt::before { content: ''; position: absolute; left: 0; right: 0; top: 50%; height: 4px; margin-top: -2px; background: repeating-linear-gradient(90deg, var(--gold) 0 30px, transparent 30px 54px); opacity: .85; }
#rbBook .driven { position: absolute; left: 0; top: 128px; height: 64px; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--sc) 40%, transparent)); border-bottom: 3px solid var(--sc); box-shadow: 0 6px 18px -4px var(--sc); }
#rbBook .post { position: absolute; top: 196px; width: 44px; margin-left: -22px; text-align: center; }
#rbBook .post b { display: block; margin: 0 auto; width: 34px; height: 34px; line-height: 30px; border-radius: 6px; border: 2px solid #4a4a58; background: #15151c; color: var(--dim); font: 800 15px 'Barlow Condensed', sans-serif; }
#rbBook .post::before { content: ''; position: absolute; left: 50%; top: -6px; width: 2px; height: 6px; background: #4a4a58; }
#rbBook .post.got b { border-color: var(--sc); background: color-mix(in srgb, var(--sc) 35%, #000); color: #fff; box-shadow: 0 0 12px color-mix(in srgb, var(--sc) 70%, transparent); }
#rbBook .post.now b { border-color: var(--pink); background: var(--pink); color: #fff; box-shadow: 0 0 18px var(--pink); animation: rbPulse 1.4s ease-in-out infinite; }
@keyframes rbPulse { 50% { box-shadow: 0 0 4px var(--pink) } }
#rbBook .gate { position: absolute; top: 8px; width: 170px; margin-left: -12px; height: 118px; padding: 10px 12px 10px 18px; border-left: 4px solid #4a4a58; border-radius: 0 10px 10px 0; background: linear-gradient(90deg, rgba(255, 255, 255, .06), rgba(255, 255, 255, .01)); }
#rbBook .gate::after { content: ''; position: absolute; left: -4px; top: 100%; width: 4px; height: 70px; background: inherit; background: #4a4a58; }
#rbBook .gate.open { border-color: var(--cyan); background: linear-gradient(90deg, rgba(25, 227, 255, .16), rgba(25, 227, 255, .02)); }
#rbBook .gate.open::after { background: var(--cyan); box-shadow: 0 0 10px var(--cyan); }
#rbBook .gate.done { border-color: var(--gold); background: linear-gradient(90deg, rgba(255, 200, 61, .16), rgba(255, 200, 61, .02)); } #rbBook .gate.done::after { background: var(--gold); }
#rbBook .gate small { display: block; color: var(--dim); font-size: 11px; }
#rbBook .gate strong { display: block; margin: 2px 0 6px; font-size: 16px; line-height: 1.05; color: #fff; }
#rbBook .gate .st { display: flex; align-items: center; gap: 4px; font: 700 12px 'Barlow Condensed', sans-serif; letter-spacing: .08em; text-transform: uppercase; color: var(--dim); }
#rbBook .gate.open .st { color: var(--cyan); } #rbBook .gate.done .st { color: var(--gold); }
#rbBook .gate .rw { margin-top: 6px; display: flex; width: max-content; align-items: center; gap: 4px; font: 700 12px 'Barlow Condensed', sans-serif; color: var(--gold); }
#rbBook .car { position: absolute; top: 136px; width: 66px; margin-left: -60px; height: 48px; display: grid; place-items: center; z-index: 2; transition: left .6s; }
#rbBook .car .ic { font-size: 46px; color: #fff; text-shadow: 0 0 14px var(--pink), 0 0 2px #fff; transform: scaleX(-1); }
#rbBook .car::before { content: ''; position: absolute; right: 52px; top: 18px; width: 70px; height: 12px; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--pink) 70%, transparent)); filter: blur(3px); border-radius: 6px; }
#rbBook .car .you { position: absolute; top: -20px; padding: 1px 7px; border-radius: 3px; background: var(--pink); color: #fff; font: 800 11px 'Barlow Condensed', sans-serif; letter-spacing: .12em; white-space: nowrap; }
#rbBook .flag { position: absolute; top: 120px; width: 40px; margin-left: -6px; text-align: center; }
#rbBook .flag .ic { font-size: 38px; color: #fff; filter: drop-shadow(0 0 8px var(--gold)); }

/* challenge cards */
#rbBook .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
#rbBook .cc { position: relative; display: grid; grid-template-columns: 46px 1fr; gap: 6px 12px; padding: 14px 14px 12px; border-radius: 8px; background: var(--panel); border: 1px solid var(--line); overflow: hidden; transition: transform .15s, border-color .15s; }
#rbBook .cc:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--sc) 60%, transparent); }
#rbBook .cc::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--sc); box-shadow: 0 0 12px var(--sc); }
#rbBook .cc .icn { width: 46px; height: 46px; display: grid; place-items: center; border-radius: 6px; transform: skewX(-10deg); background: linear-gradient(140deg, color-mix(in srgb, var(--sc) 60%, #000), #160c2e); border: 1px solid color-mix(in srgb, var(--sc) 50%, transparent); }
#rbBook .cc .icn .ic { transform: skewX(10deg); font-size: 26px; color: #fff; }
#rbBook .cc .nm { font: 700 17px/1.1 'Barlow Condensed', sans-serif; text-transform: uppercase; letter-spacing: .04em; color: #fff; }
#rbBook .cc .ds { font-size: 13px; color: var(--dim); margin-top: 2px; }
#rbBook .cc .pr { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr auto; gap: 4px 10px; align-items: center; margin-top: 4px; }
#rbBook .cc .pr .meter { height: 8px; margin: 0; }
#rbBook .cc .pr span { font: 700 13px 'Barlow Condensed', sans-serif; color: #d9d4ff; }
#rbBook .cc .rw { grid-column: 1 / -1; display: flex; gap: 6px; flex-wrap: wrap; margin-top: 4px; }
#rbBook .chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 9px; border-radius: 3px; font: 700 12px 'Barlow Condensed', sans-serif; letter-spacing: .08em; text-transform: uppercase; background: rgba(255, 255, 255, .07); color: #d9d4ff; }
#rbBook .chip .ic { font-size: 15px; }
#rbBook .chip.p { background: color-mix(in srgb, var(--sc) 30%, transparent); color: #fff; } #rbBook .chip.t { background: rgba(255, 200, 61, .15); color: var(--gold); }
#rbBook .cc.done { border-color: rgba(57, 255, 158, .35); background: linear-gradient(160deg, rgba(57, 255, 158, .08), var(--panel) 60%); }
#rbBook .cc.done::before { background: #39ff9e; box-shadow: 0 0 12px #39ff9e; }
#rbBook .cc.done .icn { background: linear-gradient(140deg, #128a55, #06281a); border-color: #39ff9e; }
#rbBook .cc .stamp { position: absolute; right: 10px; top: 10px; transform: rotate(-8deg); padding: 2px 8px; border: 2px solid #39ff9e; border-radius: 3px; color: #39ff9e; font-size: 13px; }
#rbBook .cc.locked { opacity: .55; } #rbBook .cc.locked::before { background: #4a4a58; box-shadow: none; }

/* chapters */
#rbBook .chap { margin-top: 22px; }
#rbBook .chap header { display: flex; align-items: center; gap: 14px; margin-bottom: 12px; padding: 12px 16px; border-radius: 8px; background: linear-gradient(90deg, rgba(255, 255, 255, .06), transparent); border-left: 4px solid var(--sc); }
#rbBook .chap.locked header { border-color: #4a4a58; }
#rbBook .chap .num { min-width: 54px; text-align: center; font-size: 40px; line-height: 1; color: color-mix(in srgb, var(--sc) 70%, #fff); text-shadow: 0 0 16px var(--sc); }
#rbBook .chap.locked .num { color: #5a5a68; text-shadow: none; }
#rbBook .chap h4 { margin: 0; font-size: 22px; color: #fff; }
#rbBook .chap header p { margin: 2px 0 0; color: var(--dim); font-size: 13px; }
#rbBook .chap header .side { margin-left: auto; text-align: right; display: grid; gap: 4px; justify-items: end; }

/* expeditions */
#rbBook .ex { position: relative; margin-top: 16px; padding: 20px 22px; border-radius: 12px; overflow: hidden; border: 1px solid var(--line);
  background: linear-gradient(100deg, rgba(4, 4, 10, .9) 35%, rgba(4, 4, 10, .5)), radial-gradient(90% 120% at 100% 0, color-mix(in srgb, var(--cyan) 30%, transparent), transparent 60%), repeating-linear-gradient(0deg, rgba(25, 227, 255, .05) 0 1px, transparent 1px 24px), repeating-linear-gradient(90deg, rgba(25, 227, 255, .05) 0 1px, transparent 1px 24px), #07080f; }
#rbBook .ex h4 { margin: 0; font-size: 30px; color: #fff; text-shadow: 0 0 18px rgba(25, 227, 255, .5); }
#rbBook .ex .meta { display: flex; gap: 8px; flex-wrap: wrap; margin: 6px 0 4px; }
#rbBook .ex > p { margin: 4px 0 0; color: #c9d6ff; max-width: 70ch; }
#rbBook .steps { display: flex; align-items: flex-start; margin: 20px 0 6px; overflow-x: auto; padding-bottom: 4px; }
#rbBook .step { position: relative; flex: 1 0 110px; display: grid; justify-items: center; gap: 6px; text-align: center; font-size: 12px; color: var(--dim); }
#rbBook .step::before { content: ''; position: absolute; top: 15px; left: -50%; width: 100%; height: 3px; background: #2c2c38; z-index: 0; }
#rbBook .step:first-child::before { display: none; }
#rbBook .step i { position: relative; z-index: 1; width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; font-style: normal; background: #15151c; border: 2px solid #3a3a46; }
#rbBook .step i .ic { font-size: 18px; }
#rbBook .step.done { color: #c9d6ff; } #rbBook .step.done::before { background: var(--cyan); box-shadow: 0 0 8px var(--cyan); } #rbBook .step.done i { background: var(--cyan); border-color: var(--cyan); color: #001; }
#rbBook .step.current { color: #fff; font-weight: 700; } #rbBook .step.current::before { background: linear-gradient(90deg, var(--cyan), #2c2c38); }
#rbBook .step.current i { border-color: var(--pink); background: var(--pink); color: #fff; box-shadow: 0 0 16px var(--pink); animation: rbPulse 1.4s ease-in-out infinite; }
#rbBook .step.finale i { border-color: var(--gold); }
#rbBook .xnow { margin-top: 14px; padding: 14px 16px; border-radius: 8px; background: rgba(255, 46, 136, .08); border: 1px solid rgba(255, 46, 136, .4); }
#rbBook .xnow h5 { margin: 0 0 6px; font-size: 18px; color: #fff; }
#rbBook .xnow p { margin: 4px 0; }
#rbBook .clue { font: italic 600 20px/1.3 Barlow, sans-serif; color: #ffd1e4; border-left: 3px solid var(--pink); padding-left: 12px; }
#rbBook .go { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; margin-top: 14px; padding: 12px 22px; transform: skewX(-12deg); border-radius: 3px; background: linear-gradient(90deg, var(--pink), var(--sc)); color: #fff; box-shadow: 0 0 24px color-mix(in srgb, var(--pink) 60%, transparent); transition: filter .15s, transform .15s; }
#rbBook .go > span { transform: skewX(12deg); display: inline-flex; align-items: center; gap: 8px; font: 800 16px 'Barlow Condensed', sans-serif; letter-spacing: .12em; text-transform: uppercase; }
#rbBook .go:hover:not(:disabled) { filter: brightness(1.15); transform: skewX(-12deg) translateY(-1px); } #rbBook .go:focus-visible { outline: 2px solid var(--cyan); outline-offset: 3px; }
#rbBook .go:disabled, #rbBook .go[aria-disabled="true"] { cursor: default; background: #2a2a36; box-shadow: none; color: var(--dim); }
#rbBook .go.sm { padding: 8px 14px; margin: 0; } #rbBook .go.sm > span { font-size: 14px; }

/* the store */
#rbBook .store { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 14px; }
#rbBook .it { --r: #9aa0bf; position: relative; display: grid; grid-template-rows: 150px auto 1fr auto; border-radius: 10px; overflow: hidden; background: var(--panel); border: 1px solid color-mix(in srgb, var(--r) 45%, transparent); transition: transform .18s, box-shadow .18s; }
#rbBook .it:hover { transform: translateY(-4px); box-shadow: 0 14px 30px -10px color-mix(in srgb, var(--r) 70%, transparent); }
#rbBook .it.rare { --r: var(--cyan); } #rbBook .it.epic { --r: #b06cff; } #rbBook .it.legendary { --r: var(--gold); } #rbBook .it.mythic { --r: var(--pink); }
#rbBook .it .art { position: relative; display: grid; place-items: center; overflow: hidden; background: radial-gradient(circle at 50% 60%, color-mix(in srgb, var(--r) 55%, transparent), transparent 62%), repeating-linear-gradient(-60deg, rgba(255, 255, 255, .04) 0 10px, transparent 10px 20px), linear-gradient(180deg, #15131f, #0b0a12); }
#rbBook .it .art .ic { font-size: 74px; color: #fff; filter: drop-shadow(0 0 16px var(--r)); transition: transform .25s; }
#rbBook .it:hover .art .ic { transform: scale(1.1) rotate(-4deg); }
#rbBook .it .art::after { content: ''; position: absolute; inset: 0; background: linear-gradient(115deg, transparent 40%, rgba(255, 255, 255, .14) 50%, transparent 60%); transform: translateX(-100%); transition: transform .6s; }
#rbBook .it:hover .art::after { transform: translateX(100%); }
#rbBook .it .rar { padding: 4px 12px; background: var(--r); color: #06060a; font: 800 12px 'Barlow Condensed', sans-serif; letter-spacing: .22em; text-transform: uppercase; }
#rbBook .it .bd { padding: 10px 12px 4px; }
#rbBook .it .bd b { display: block; font: 700 17px/1.1 'Barlow Condensed', sans-serif; text-transform: uppercase; letter-spacing: .04em; color: #fff; }
#rbBook .it .bd p { margin: 4px 0 0; font-size: 12.5px; color: var(--dim); }
#rbBook .it .ft { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px 12px; }
#rbBook .it .price { display: inline-flex; align-items: center; gap: 6px; font: 800 20px 'Barlow Condensed', sans-serif; color: #fff; }
#rbBook .it .price i { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(circle at 35% 30%, #fff6c8, var(--gold) 45%, #b07800); font-style: normal; }
#rbBook .it .price i .ic { font-size: 13px; color: #3a2600; }
#rbBook .it .owned { position: absolute; top: 14px; right: -34px; width: 140px; text-align: center; transform: rotate(35deg); padding: 3px 0; background: #39ff9e; color: #032; font: 800 12px 'Barlow Condensed', sans-serif; letter-spacing: .2em; text-transform: uppercase; box-shadow: 0 0 12px #39ff9e; }
#rbBook .it.mine { border-color: #39ff9e; }
#rbBook .log { width: 100%; border-collapse: collapse; font-size: 13px; }
#rbBook .log td { padding: 8px 10px; border-top: 1px solid var(--line); } #rbBook .log tr:first-child td { border-top: 0; }
#rbBook .log td.n { text-align: right; font: 700 15px 'Barlow Condensed', sans-serif; white-space: nowrap; }
#rbBook .log td.plus { color: #39ff9e; } #rbBook .log td.minus { color: var(--pink); } #rbBook .log td.d { color: var(--dim); white-space: nowrap; }
#rbBook .box { padding: 6px 8px; border-radius: 8px; background: rgba(0, 0, 0, .3); border: 1px solid var(--line); }

/* the driver file */
#rbBook .licence { position: relative; display: grid; grid-template-columns: 120px 1fr auto; gap: 20px; align-items: center; padding: 20px 24px; border-radius: 14px; overflow: hidden;
  background: linear-gradient(120deg, rgba(255, 255, 255, .1), rgba(255, 255, 255, .02) 40%, color-mix(in srgb, var(--sc) 20%, transparent)), repeating-radial-gradient(circle at 80% 50%, transparent 0 8px, rgba(255, 255, 255, .025) 8px 9px), #121020;
  border: 1px solid rgba(255, 255, 255, .15); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .15); }
#rbBook .licence .ph { width: 120px; height: 140px; border-radius: 8px; display: grid; place-items: center; background: linear-gradient(160deg, color-mix(in srgb, var(--sc) 50%, #000), #0a0814); border: 1px solid rgba(255, 255, 255, .15); }
#rbBook .licence .ph .ic { font-size: 80px; color: rgba(255, 255, 255, .85); }
#rbBook .licence h4 { margin: 0; font-size: 30px; color: #fff; }
#rbBook .licence .sub { margin: 2px 0 10px; color: var(--dim); }
#rbBook .licence dl { display: grid; grid-template-columns: repeat(3, auto); gap: 4px 26px; margin: 0; justify-content: start; }
#rbBook .licence dt { color: var(--dim); font: 600 11px 'Barlow Condensed', sans-serif; letter-spacing: .14em; text-transform: uppercase; } #rbBook .licence dd { margin: 0 0 6px; font: 700 18px 'Barlow Condensed', sans-serif; color: #fff; }
#rbBook .licence .holo { width: 96px; height: 96px; border-radius: 50%; background: conic-gradient(from 0deg, var(--cyan), var(--sc), var(--pink), var(--gold), var(--cyan)); opacity: .55; mix-blend-mode: screen; filter: blur(.5px); animation: rbSpin 8s linear infinite; }
@keyframes rbSpin { to { transform: rotate(1turn) } }
#rbBook .stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
#rbBook .stat { position: relative; padding: 14px 14px 12px; border-radius: 8px; background: var(--panel); border: 1px solid var(--line); border-bottom: 2px solid color-mix(in srgb, var(--sc) 70%, transparent); }
#rbBook .stat b { display: block; font-size: 26px; line-height: 1.05; color: #fff; }
#rbBook .stat > .ic { position: absolute; right: 12px; top: 12px; font-size: 22px; color: color-mix(in srgb, var(--sc) 80%, #fff); opacity: .8; }
#rbBook .stat .lb { color: var(--dim); font: 600 12px 'Barlow Condensed', sans-serif; letter-spacing: .1em; text-transform: uppercase; }
#rbBook .chips { display: flex; flex-wrap: wrap; gap: 6px; }

#rbBook .empty { display: grid; place-items: center; text-align: center; gap: 10px; min-height: 60%; padding: 40px 20px; }
#rbBook .empty .ic { font-size: 70px; color: var(--sc); filter: drop-shadow(0 0 16px var(--sc)); }
#rbBook .empty h2 { margin: 0; font-size: 44px; color: #fff; }
#rbBook .empty p { margin: 0; color: var(--dim); max-width: 52ch; }

@media (max-width: 860px) {
  #rbBook .shell { grid-template-columns: minmax(0, 1fr); padding: 6px; } #rbBook .spine { display: none; } #rbBook .shell::after { inset: 3px; }
  #rbBook .bar { flex-wrap: wrap; padding: 10px 12px; gap: 8px; } #rbBook .logo { font-size: 18px; } #rbBook .tabs { order: 3; width: 100%; margin: 0; }
  #rbBook .page { padding: 14px 12px 24px; } #rbBook .hero { grid-template-columns: 1fr; padding: 16px; } #rbBook .tier { grid-template-columns: auto 1fr; }
  #rbBook .licence { grid-template-columns: 1fr; } #rbBook .licence .ph, #rbBook .licence .holo { display: none; } #rbBook .front h2 { font-size: 40px; }
}
@media (prefers-reduced-motion: reduce) { #rbBook, #rbBook * { animation: none !important; transition: none !important; } #rbBook .front { display: none; } }
`;
const TABS = [['road', 'add_road'], ['chapters', 'flag'], ['expeditions', 'explore'], ['shop', 'storefront'], ['history', 'badge']];
const STYLE_ICON = { racing: 'sports_score', building: 'build', exploring: 'explore' };
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// (a message, ready for the page: its words from locales/en.json, escaped)
const T = (key, vars) => esc(t(key, vars));
const n = x => Number(x ?? 0).toLocaleString();
const dateOf = iso => iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const daysLeft = iso => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000));
const timeOf = ms => ms == null ? '' : `${Math.floor(ms / 60000)}:${(ms / 1000 % 60).toFixed(2).padStart(5, '0')}`;
const pretty = id => String(id ?? '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const limitOf = sec => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
const icon = (name, fill = false) => `<span class="ic${fill ? ' fill' : ''}" aria-hidden="true">${esc(name)}</span>`;
const coinIc = `<i>${icon('toll', true)}</i>`;
// how rare a shop item is: by its price (every price is shown; this is only its colour)
const rarityOf = price => price >= 1400 ? 'mythic' : price >= 900 ? 'legendary' : price >= 450 ? 'epic' : price >= 200 ? 'rare' : 'common';

// the season's points, as tiers: the most it has (its challenges and Expedition stages), where the player is
export function tiersOf(v) {
  const total = (v.challenges ?? []).reduce((a, c) => a + (c.points ?? 0), 0) + (v.expeditions ?? []).reduce((a, x) => a + x.stages.reduce((b, s) => b + (s.points ?? 0), 0), 0);
  const max = Math.max(1, Math.ceil(total / TIER)), tier = Math.min(max, Math.floor((v.points ?? 0) / TIER) + 1);
  const into = (v.points ?? 0) - (tier - 1) * TIER, top = (v.points ?? 0) >= max * TIER;
  return { total, max, tier: top ? max : tier, into: top ? TIER : into, of: TIER, top };
}

let el = null, tab = 'road', off = null, error = '';
const carNames = new Map();

export function openRoadbook(opts = {}) {
  if (opts.tab) tab = opts.tab;
  if (!document.getElementById('rbBookCss')) {
    const s = document.createElement('style'); s.id = 'rbBookCss'; s.textContent = CSS; document.head.append(s);
    // (the display face: on the game's pages already; elsewhere, fetched)
    if (!document.querySelector('link[href*="family=Saira"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Saira:ital,wdth,wght@1,125,800;1,125,900&family=Barlow+Condensed:wght@500;600;700;800&display=swap'; document.head.append(l); }
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'rbBook'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', t('roadbook.title'));
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRoadbook(); }
      // (the game's own keys stay out while the book is open)
      e.stopPropagation();
    });
    el.innerHTML = `<div class="book"><div class="shell"><div class="spine"><b class="disp">${T('roadbook.title')}</b></div><div class="pages"></div></div>
      <div class="front" aria-hidden="true"><div class="em"><div class="ring">${icon('menu_book')}</div><h2 class="disp">${T('roadbook.title')}</h2><p class="cond season-name"></p></div></div></div>`;
    document.body.append(el);
    // (the cover gone once it's swung open: not over the pages)
    el.querySelector('.front').addEventListener('animationend', () => el?.classList.add('again'));
    off = roadbook().on(() => draw());
    void roadbook().refresh();
  }
  draw();
  el.querySelector('.x')?.focus();
}
export function closeRoadbook() { off?.(); off = null; el?.remove(); el = null; error = ''; dispatchEvent(new CustomEvent('kr:roadbook-closed')); }
export const roadbookOpen = () => !!el;

async function onClick(e) {
  if (e.target === el) return closeRoadbook();
  const b = e.target.closest('[data-act]');
  if (!b) return;
  e.preventDefault();
  const [act, arg] = b.dataset.act.split(':');
  const R = roadbook();
  error = '';
  try {
    if (act === 'close') return closeRoadbook();
    if (act === 'tab') { tab = arg; draw(); el?.querySelector('.page')?.scrollTo(0, 0); el?.querySelector(`[data-act="tab:${arg}"]`)?.focus(); return; }
    if (act === 'start') { b.disabled = true; await R.startExpedition(arg); }
    if (act === 'buy') {
      const it = R.view?.shop?.find(x => x.id === arg);
      if (!it || !globalThis.confirm(t('roadbook.shop.confirm', { item: it.name, price: n(it.price) }))) return;
      b.disabled = true; await R.buy(arg);
    }
  } catch (err) { error = err?.message ?? String(err); }
  draw();
}

function draw() {
  if (!el) return;
  const v = roadbook().view, S = v?.season;
  if (S?.colour) el.style.setProperty('--sc', S.colour);
  const sn = el.querySelector('.season-name'); if (sn) sn.textContent = S?.name ?? '';
  const bar = `<header class="bar"><div class="logo disp">${icon('menu_book')}${T('roadbook.title')}</div>
    <nav class="tabs" role="tablist">${TABS.map(([k, ic]) => `<button role="tab" aria-selected="${tab === k}" data-act="tab:${k}" class="${tab === k ? 'on' : ''}"><span>${icon(ic)}${T(`roadbook.tab.${k}`)}</span></button>`).join('')}</nav>
    <div class="wallet">${v && S ? `<span class="coin pts" title="${T('roadbook.points')}"><i>${icon('bolt', true)}</i>${n(v.points)} <small>${T('roadbook.pts')}</small></span><span class="coin" title="${T('roadbook.tokens')}">${coinIc}${n(v.tokens)} <small>${T('roadbook.tokensShort')}</small></span>` : ''}</div>
    <button class="x" data-act="close" aria-label="${T('roadbook.close')}">${icon('close')}</button></header>`;
  let body;
  if (!v) body = empty('lock', T('roadbook.title'), `${T('roadbook.intro')}<br><br>${T('roadbook.signIn')}`);
  else if (tab === 'history') body = history(v);
  else if (!S) body = empty('hourglass_empty', T('roadbook.title'), T('roadbook.noSeason'));
  else body = tab === 'expeditions' ? expeditions(v) : tab === 'shop' ? shop(v) : tab === 'chapters' ? chapters(v) : road(v);
  const pages = el.querySelector('.pages'), top = pages.querySelector('.page')?.scrollTop ?? 0, roadX = pages.querySelector('.roadwrap')?.scrollLeft;
  pages.innerHTML = `${bar}<article class="page">${error ? `<p class="err">${esc(error)}</p>` : ''}${body}</article>`;
  pages.querySelector('.page').scrollTop = top;
  // (the road scrolled to where the car is, the first time; where the player left it after)
  const wrap = pages.querySelector('.roadwrap');
  if (wrap) { const car = wrap.querySelector('.car'); wrap.scrollLeft = roadX ?? Math.max(0, (car?.offsetLeft ?? 0) - wrap.clientWidth * 0.4); }
}
const empty = (ic, title, text) => `<div class="empty">${icon(ic)}<h2 class="disp">${title}</h2><p>${text}</p></div>`;

// the season's head: its name, its clock, the player's tier; the warning before it ends
function hero(v) {
  const S = v.season, days = S.endsAt ? daysLeft(S.endsAt) : 0, rate = S.conversion.cashPerToken, L = tiersOf(v);
  const status = S.status === 'testing' ? `<b class="test">${T('roadbook.status.testingShort')}</b>${T('roadbook.status.testing')}`
    : S.status === 'ended' ? `<b class="ended">${T('roadbook.status.over')}</b>${T('roadbook.status.ended', { date: dateOf(S.endsAt) })}`
    : `<b>${T('roadbook.status.liveShort')}</b>${S.endsAt ? T('roadbook.status.live', { days, date: dateOf(S.endsAt) }) : ''}`;
  const warn = S.warning ? `<div class="warn">${icon('timer')}<span><b>${T('roadbook.warn.title', { days })}</b> ${T('roadbook.warn.body', { rate: n(rate), cash: n(v.tokens * rate), tokens: n(v.tokens) })}</span></div>` : '';
  return `<section class="hero"><div style="position:relative;z-index:1"><div class="kick cond">${status}</div><h1 class="disp">${esc(S.name)}</h1><p class="tag">${esc(S.tagline ?? '')}</p></div>
    <div class="tier"><div class="badge"><div><small>${T('roadbook.tier')}</small><b class="disp">${L.tier}</b></div></div>
      <div class="xp"><div class="row cond"><span>${T('roadbook.tierOf', { n: L.tier, of: L.max })}</span><span>${L.top ? T('roadbook.topTier') : `${n(L.into)} / ${n(L.of)}`}</span></div><div class="meter"><i style="width:${Math.round(100 * L.into / L.of)}%"></i></div></div>
      <div class="left">${L.top ? T('roadbook.topTierNote') : T('roadbook.toNext', { n: n(L.of - L.into), tier: L.tier + 1 })}</div></div>${warn}</section>`;
}

// The road: the season's points left to right — a post every tier, each chapter's gate where it opens, the flag at the
// end, the player's car where their points have got them. Then the chapter they're on.
function road(v) {
  const L = tiersOf(v), PX = 96, pad = 70, width = pad * 2 + L.max * PX, at = pts => pad + Math.min(L.max * TIER, pts) / TIER * PX;
  const posts = Array.from({ length: L.max }, (_, i) => i + 1).map(k => `<div class="post ${k < L.tier || L.top ? 'got' : k === L.tier ? 'now' : ''}" style="left:${at((k - 1) * TIER)}px"><b>${k}</b></div>`).join('');
  const gates = v.chapters.map((c, i) => {
    const mine = v.challenges.filter(x => x.chapter === c.id), done = mine.filter(x => x.done).length, cls = c.milestone ? 'done' : c.open ? 'open' : '';
    const st = c.milestone ? `${icon('trophy', true)}${T('roadbook.chapter.finished')}` : c.open ? `${icon('lock_open')}${T('roadbook.chapter.done', { done, total: mine.length })}` : `${icon('lock')}${T('roadbook.road.at', { points: n(c.unlockAt) })}`;
    return `<div class="gate ${cls}" style="left:${at(c.unlockAt) + 12}px"><small class="cond">${T('roadbook.road.chapter', { n: ROMAN[i] ?? i + 1 })}</small><strong class="disp">${esc(c.name)}</strong><span class="st">${st}</span>${c.milestoneTokens ? `<div class="rw">${icon('toll', true)}+${n(c.milestoneTokens)}</div>` : ''}</div>`;
  }).join('');
  const roadHtml = `<div class="roadwrap" tabindex="0" aria-label="${T('roadbook.road.title')}"><div class="road" style="width:${width}px"><div class="asphalt"></div><div class="driven" style="width:${at(v.points)}px"></div>
    ${gates}${posts}<div class="flag" style="left:${at(L.max * TIER)}px">${icon('sports_score')}</div>
    <div class="car" style="left:${at(v.points)}px"><span class="you">${T('roadbook.road.you')}</span>${icon('directions_car', true)}</div></div></div>`;
  // (the chapter the player's on: the furthest open one with something left to do)
  const open = v.chapters.filter(c => c.open), now = [...open].reverse().find(c => !c.milestone) ?? open.at(-1), idx = v.chapters.indexOf(now);
  const next = v.chapters.find(c => !c.open);
  const list = now ? v.challenges.filter(x => x.chapter === now.id).sort((a, b) => a.done - b.done) : [];
  return `${hero(v)}${roadHtml}
    ${now ? `<h3 class="sec disp">${icon('flag')}${T('roadbook.road.now', { n: ROMAN[idx] ?? idx + 1, name: now.name })}</h3><div class="cards">${list.map(ch => card(ch, true)).join('')}</div>` : ''}
    ${next ? `<p class="note" style="margin-top:14px">${icon('lock')} ${T('roadbook.road.next', { name: next.name, left: n(Math.max(0, next.unlockAt - v.points)) })}</p>` : open.every(c => c.milestone) ? `<p class="note" style="margin-top:14px">${icon('trophy', true)} ${T('roadbook.road.allDone')}</p>` : ''}
    <p class="note">${T('roadbook.chapters.note')}</p>`;
}

function card(ch, open) {
  const pct = Math.round(100 * ch.have / Math.max(1, ch.need)), km = ch.need >= 1000;
  const count = km ? T('roadbook.challenge.km', { have: (ch.have / 1000).toFixed(1), need: n(ch.need / 1000) }) : T('roadbook.challenge.count', { have: n(ch.have), need: n(ch.need) });
  return `<div class="cc ${ch.done ? 'done' : open ? '' : 'locked'}">${ch.done ? `<span class="stamp disp">${T('roadbook.challenge.doneStamp')}</span>` : ''}
    <div class="icn">${icon(ch.done ? 'check' : STYLE_ICON[ch.style] ?? 'flag')}</div><div><div class="nm">${esc(ch.name)}</div><div class="ds">${esc(ch.description)}</div></div>
    ${ch.done ? '' : `<div class="pr"><div class="meter"><i style="width:${pct}%"></i></div><span>${count}</span></div>`}
    <div class="rw"><span class="chip p">${icon('bolt', true)}${T('roadbook.challenge.points', { points: n(ch.points) })}</span>${ch.tokens ? `<span class="chip t">${icon('toll', true)}${T('roadbook.challenge.tokens', { tokens: n(ch.tokens) })}</span>` : ''}</div></div>`;
}

function chapters(v) {
  const out = [hero(v)];
  v.chapters.forEach((c, i) => {
    const mine = v.challenges.filter(x => x.chapter === c.id), done = mine.filter(x => x.done).length;
    const tag = c.milestone ? `<span class="chip t">${icon('trophy', true)}${T('roadbook.chapter.finished')}</span>` : c.open ? `<span class="chip p">${icon('lock_open')}${T('roadbook.chapter.open')}</span>` : `<span class="chip">${icon('lock')}${T('roadbook.chapter.opensAt', { points: n(c.unlockAt), left: n(Math.max(0, c.unlockAt - v.points)) })}</span>`;
    out.push(`<section class="chap ${c.open ? '' : 'locked'}"><header><span class="num disp">${ROMAN[i] ?? i + 1}</span><div><h4 class="disp">${esc(c.name)}</h4><p>${esc(c.blurb ?? '')}</p></div>
      <div class="side">${tag}<span class="note">${T('roadbook.chapter.done', { done, total: mine.length })}${c.milestoneTokens ? ` · ${T('roadbook.chapter.milestone', { tokens: n(c.milestoneTokens) })}` : ''}</span></div></header>
      <div class="cards">${mine.map(ch => card(ch, c.open)).join('')}</div></section>`);
  });
  out.push(`<p class="note" style="margin-top:16px">${T('roadbook.chapters.note')}</p>`);
  return out.join('');
}

function expeditions(v) {
  const out = [`<p class="note" style="margin:0 0 4px">${T('roadbook.expeditions.note')}</p>`];
  for (const x of v.expeditions) {
    const steps = x.stages.map((s, i) => `<div class="step ${s.done ? 'done' : s.current ? 'current' : ''} ${s.finale ? 'finale' : ''}"><i>${s.done ? icon('check') : s.finale ? icon('sports_score') : `<b>${i + 1}</b>`}</i><span>${esc(s.name)}</span>${s.tokens ? `<span class="chip t">${icon('toll', true)}+${n(s.tokens)}</span>` : ''}</div>`).join('');
    const st = x.stage, times = Object.entries(x.times ?? {});
    const now = !x.started ? `<button class="go" data-act="start:${esc(x.id)}"><span>${icon('flag', true)}${T('roadbook.exp.start')}</span></button>`
      : x.done ? `<div class="xnow" style="border-color:var(--gold);background:rgba(255,200,61,.08)"><h5 class="disp">${icon('trophy', true)} ${T('roadbook.exp.doneOn', { date: dateOf(x.doneAt) })}</h5>${times.length ? `<p>${T('roadbook.exp.times', { list: times.map(([k, ms]) => `${pretty(k)} ${timeOf(ms)}`).join(', ') })}</p>` : ''}</div>`
      : `<div class="xnow"><h5 class="disp">${T('roadbook.exp.now', { stage: st.name })}</h5><p>${esc(st.text)}</p>${st.clue ? `<p class="clue">${esc(st.clue)}</p>` : ''}${st.hint ? `<p>${T('roadbook.exp.hint', { hint: st.hint })}</p>` : st.hintIn ? `<p class="note">${T('roadbook.exp.hintIn', { min: Math.ceil(st.hintIn / 60) })}</p>` : ''}
          ${st.items ? `<p>${T('roadbook.exp.picked', { have: st.collected.length, of: st.items })}</p>` : ''}${st.timeLimitSec ? `<p>${T('roadbook.exp.limit', { time: limitOf(st.timeLimitSec) })}</p>` : ''}
          <p class="note">${st.targets?.length ? T('roadbook.exp.marker') : T('roadbook.exp.noMarker')}</p></div>`;
    const meta = [x.region ? `<span class="chip">${icon('location_on')}${esc(pretty(x.region))}</span>` : '', x.timeOfDay != null ? `<span class="chip">${icon('dark_mode')}${String(Math.floor(x.timeOfDay)).padStart(2, '0')}:00</span>` : '', `<span class="chip">${icon('route')}${T('roadbook.exp.stages', { n: x.stages.length })}</span>`].join('');
    out.push(`<section class="ex"><h4 class="disp">${esc(x.name)}</h4><div class="meta">${meta}</div><p>${esc(x.blurb ?? '')}</p><div class="steps">${steps}</div>${now}</section>`);
  }
  if (!v.expeditions.length) out.push(empty('explore', T('roadbook.tab.expeditions'), T('roadbook.exp.none')));
  return out.join('');
}

function shop(v) {
  const S = v.season, closed = S.status === 'ended';
  const items = [...v.shop].sort((a, b) => a.price - b.price).map(it => {
    const short = Math.max(0, it.price - v.tokens), r = rarityOf(it.price);
    const action = it.owned ? '' : closed ? `<span class="chip">${T('roadbook.shop.closed')}</span>`
      : `<button class="go sm" data-act="buy:${esc(it.id)}" ${short ? 'disabled' : ''}><span>${short ? T('roadbook.shop.saveUp', { n: n(short) }) : T('roadbook.shop.buy')}</span></button>`;
    return `<div class="it ${r} ${it.owned ? 'mine' : ''}"><div class="art">${icon(it.icon ?? 'redeem', true)}${it.owned ? `<span class="owned">${T('roadbook.shop.ownedStamp')}</span>` : ''}</div><div class="rar">${T(`roadbook.rarity.${r}`)}</div>
      <div class="bd"><b>${esc(it.name)}</b><p>${esc(it.description)}</p></div><div class="ft"><span class="price">${coinIc}${n(it.price)}</span>${action}</div></div>`;
  }).join('');
  const log = (v.tokenHistory ?? []).map(x => `<tr><td class="d">${dateOf(x.at)}</td><td>${esc(x.reason)}</td><td class="n ${x.amount > 0 ? 'plus' : 'minus'}">${x.amount > 0 ? '+' : ''}${n(x.amount)}</td><td class="n">${n(x.balance)}</td></tr>`).join('');
  return `<section class="hero" style="grid-template-columns:1fr auto"><div style="position:relative;z-index:1"><div class="kick cond"><b>${T('roadbook.shop.kick')}</b>${esc(S.name)}</div><h1 class="disp">${T('roadbook.tab.shop')}</h1><p class="tag">${T('roadbook.shop.tag')}</p></div>
      <span class="coin" style="position:relative;z-index:1;font-size:26px;padding:8px 18px 8px 8px">${coinIc}${n(v.tokens)} <small>${T('roadbook.tokens')}</small></span></section>
    <h3 class="sec disp">${icon('storefront')}${T('roadbook.shop.this')}</h3><div class="store">${items}</div>
    <p class="note" style="margin-top:14px">${T('roadbook.shop.note', { rate: n(S.conversion.cashPerToken) })}</p>
    <h3 class="sec disp">${icon('receipt_long')}${T('roadbook.shop.every')}</h3>${log ? `<div class="box"><table class="log"><tbody>${log}</tbody></table></div>` : `<p class="note">${T('roadbook.shop.none')}</p>`}`;
}

function history(v) {
  const h = v.history ?? {};
  const most = h.mostUsedCar ? carName(h.mostUsedCar.carId) : null;
  const tiles = [
    ['route', T('roadbook.history.km', { km: n(h.distanceKm) }), 'driven'], ['flag', n(h.racesEntered), 'races'], ['emoji_events', n(h.wins), 'wins'],
    ['workspace_premium', `${n(h.medals?.gold)} · ${n(h.medals?.silver)} · ${n(h.medals?.bronze)}`, 'medals'],
    ['directions_car', n(h.cars?.bought), 'bought'], ['military_tech', n(h.cars?.won), 'won'], ['sell', n(h.cars?.sold), 'sold'], ['build', n(h.cars?.partsFitted), 'fitted'],
    ['location_on', T('roadbook.history.of', { n: n(h.places?.length), of: n(h.placesTotal) }), 'places'], ['explore', n(h.expeditions?.length), 'expeditions'],
  ];
  const recs = (h.personalRecords ?? []).map(r => `<tr><td>${r.kind === 'track' ? (r.carClass ? T('roadbook.history.trackClass', { code: r.id, cls: r.carClass }) : T('roadbook.history.track', { code: r.id })) : T('roadbook.history.quest', { name: pretty(r.id) })}</td><td class="n">${r.time != null ? fmtTime(r.time) : r.score != null ? T('roadbook.history.score', { n: n(Math.round(r.score)) }) : ''}</td><td>${r.medal ? esc(r.medal) : ''}</td></tr>`).join('');
  return `<section class="licence"><div class="ph">${icon('person', true)}</div><div><div class="cond note">${T('roadbook.history.card')}</div><h4 class="disp">${T('roadbook.tab.history')}</h4><p class="sub">${T('roadbook.history.sub')}</p>
      <dl><div><dt>${T('roadbook.history.driven')}</dt><dd>${T('roadbook.history.km', { km: n(h.distanceKm) })}</dd></div><div><dt>${T('roadbook.history.wins')}</dt><dd>${n(h.wins)}</dd></div><div><dt>${T('roadbook.history.mostDrivenShort')}</dt><dd>${most ? esc(most) : '—'}</dd></div></dl></div><div class="holo" aria-hidden="true"></div></section>
    <h3 class="sec disp">${icon('speed')}${T('roadbook.history.stats')}</h3>
    <div class="stats">${tiles.map(([ic, b, k]) => `<div class="stat">${icon(ic)}<b class="disp">${b}</b><span class="lb">${T(`roadbook.history.${k}`)}</span></div>`).join('')}${most ? `<div class="stat">${icon('favorite', true)}<b class="disp" style="font-size:18px">${esc(most)}</b><span class="lb">${T('roadbook.history.mostDriven', { km: n(h.mostUsedCar.km) })}</span></div>` : ''}</div>
    <h3 class="sec disp">${icon('location_on')}${T('roadbook.history.placesTitle')}</h3>${h.places?.length ? `<div class="chips">${h.places.map(p => `<span class="chip" title="${esc(dateOf(p.at))}">${icon('pin_drop')}${esc(p.name)}</span>`).join('')}</div>` : `<p class="note">${T('roadbook.history.placesNone')}</p>`}
    <h3 class="sec disp">${icon('explore')}${T('roadbook.history.expTitle')}</h3>${h.expeditions?.length ? `<div class="chips">${h.expeditions.map(x => `<span class="chip">${esc(pretty(x.id))} · ${esc(pretty(x.season))} · ${dateOf(x.at)}</span>`).join('')}</div>` : `<p class="note">${T('roadbook.history.expNone')}</p>`}
    <h3 class="sec disp">${icon('timer')}${T('roadbook.history.recordsTitle')}</h3>${recs ? `<div class="box"><table class="log"><tbody>${recs}</tbody></table></div>` : `<p class="note">${T('roadbook.history.recordsNone')}</p>`}
    <p class="note" style="margin-top:14px">${v.local ? T('roadbook.history.localNote') : T('roadbook.history.winsNote')}</p>`;
}

// a car's name, from its data file (fetched once; the id until then)
function carName(id) {
  if (!id) return '';
  if (carNames.has(id)) return carNames.get(id);
  carNames.set(id, pretty(id));
  fetch(new URL(`../data/cars/${encodeURIComponent(id)}/car.json`, import.meta.url)).then(r => r.json()).then(c => { if (c?.name) { carNames.set(id, c.name); draw(); } }).catch(() => {});
  return carNames.get(id);
}
