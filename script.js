/* ============================================================
   MOSQUITO BOWL — game logic
   ============================================================ */

(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const STORE_ENDINGS = "mb-endings-v1";
  const STORE_MUTE = "mb-muted-v1";

  const state = {
    evidence: false,
    foundAgreement: false,
    truthShown: false,
    lotDone: false,
    guardDone: false,
    shots: 0,
    attempts: 0,
    currentShotPos: 0,
    hitMin: 62,
    hitMax: 77,
    shotRAF: null,
    guardTimers: [],
    homeRendered: false,
    folderOrder: [],
    openedDocs: new Set(),
    currentScene: "scene-intro",
    foundEndings: new Set(),
    lastFolderBtn: null
  };

  /* ---------------- audio ---------------- */

  let actx = null;
  let master = null;
  let muted = false;
  try { muted = localStorage.getItem(STORE_MUTE) === "1"; } catch (e) { /* storage unavailable */ }

  function initAudio() {
    if (actx) return;
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      master = actx.createGain();
      master.gain.value = muted ? 0 : 0.55;
      master.connect(actx.destination);

      const len = actx.sampleRate * 4;
      const buf = actx.createBuffer(1, len, actx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * 0.5;
      const src = actx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filt = actx.createBiquadFilter();
      filt.type = "lowpass";
      filt.frequency.value = 300;
      const gain = actx.createGain();
      gain.gain.value = 0.035;
      src.connect(filt).connect(gain).connect(master);
      src.start();
    } catch (e) {
      actx = null;
    }
  }

  function tone(freq, dur, type = "sine", vol = 0.12, when = 0, slideTo = null) {
    if (!actx || muted) return;
    const t = actx.currentTime + when;
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  function noise(dur = 0.08, vol = 0.14, freq = 1200, type = "lowpass") {
    if (!actx || muted) return;
    const len = Math.max(1, Math.floor(actx.sampleRate * dur));
    const buf = actx.createBuffer(1, len, actx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = actx.createBufferSource();
    s.buffer = buf;
    const f = actx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = actx.createGain();
    g.gain.value = vol;
    s.connect(f).connect(g).connect(master);
    s.start();
  }

  const sfx = {
    clack() { noise(0.05, 0.22, 2600, "highpass"); tone(170, 0.08, "triangle", 0.1); },
    hit() { noise(0.05, 0.24, 2600, "highpass"); tone(540, 0.14, "sine", 0.07); },
    miss() { noise(0.1, 0.1, 800); tone(110, 0.16, "sine", 0.06, 0, 78); },
    page() { noise(0.16, 0.09, 1700); },
    stamp() { tone(88, 0.18, "sine", 0.24); noise(0.05, 0.12, 400); },
    chime() { tone(660, 0.5, "sine", 0.05); tone(880, 0.6, "sine", 0.04, 0.14); },
    caught() { tone(190, 0.22, "square", 0.06); tone(140, 0.3, "square", 0.05, 0.16); },
    reveal() { tone(55, 3.2, "sine", 0.1); tone(110, 2.6, "sine", 0.035, 0.1); },
    whoosh() { noise(0.4, 0.04, 460, "lowpass"); tone(70, 0.5, "sine", 0.025, 0, 52); }
  };

  function setMuted(m) {
    muted = m;
    try { localStorage.setItem(STORE_MUTE, m ? "1" : "0"); } catch (e) { /* storage unavailable */ }
    if (master) master.gain.value = m ? 0 : 0.55;
    const btn = $("#muteBtn");
    if (btn) {
      btn.textContent = m ? "SOUND OFF" : "SOUND ON";
      btn.setAttribute("aria-pressed", String(m));
    }
  }

  $("#muteBtn").addEventListener("click", () => {
    initAudio();
    setMuted(!muted);
  });
  setMuted(muted);

  document.addEventListener("pointerdown", initAudio, { once: true });
  document.addEventListener("keydown", initAudio, { once: true });

  /* ---------------- particles ---------------- */

  function buildParticles() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const wrap = $("#particles");
    for (let i = 0; i < 34; i++) {
      const f = document.createElement("span");
      f.className = "flake";
      const size = 1.5 + Math.random() * 2.6;
      f.style.width = size + "px";
      f.style.height = size + "px";
      f.style.left = Math.random() * 100 + "%";
      f.style.animationDuration = 13 + Math.random() * 18 + "s";
      f.style.animationDelay = -Math.random() * 30 + "s";
      f.style.opacity = 0.18 + Math.random() * 0.35;
      wrap.appendChild(f);
    }
  }
  buildParticles();

  /* ---------------- ticker & announcements ---------------- */

  const NOTICES = [
    "ONE GAME. ONE CHAMPION. A LIFETIME OF REWARD.",
    "CITIZENS OF AGE ARE ENTERED IN THE ANNUAL DRAW.",
    "SERVE THE SYSTEM. PROTECT THE FUTURE.",
    "THE BOWL PROVIDES. THE BOWL DECIDES.",
    "YOUR FUTURE BEGINS WITH VICTORY.",
    "REPORT DISCONTENT. LOYALTY IS REWARDED."
  ];
  (function buildTicker() {
    const text = NOTICES.join(" ★ ") + " ★ ";
    $("#tickerTrack").innerHTML =
      `<span>${text}</span><span aria-hidden="true">${text}</span>`;
  })();

  let announceHideTimer = null;
  let announceDelayTimer = null;

  function hideAnnounce() {
    const el = $("#announce");
    el.classList.remove("show");
    el.setAttribute("aria-hidden", "true");
  }

  function showAnnounce(text) {
    const el = $("#announce");
    $("#announceText").textContent = text;
    el.classList.add("show");
    el.setAttribute("aria-hidden", "false");
    sfx.chime();
    clearTimeout(announceHideTimer);
    announceHideTimer = setTimeout(hideAnnounce, 3500);
  }

  function announce(text, delay = 0) {
    clearTimeout(announceDelayTimer);
    if (delay > 0) announceDelayTimer = setTimeout(() => showAnnounce(text), delay);
    else showAnnounce(text);
  }

  $("#announce").setAttribute("role", "status");
  $("#announce").setAttribute("aria-live", "assertive");

  /* ---------------- scene navigation ---------------- */

  const SCENE_META = {
    "scene-intro": { label: "PROLOGUE", mood: "exterior" },
    "scene-lot": { label: "LV. 01 · TRAINING", mood: "exterior" },
    "scene-oldman": { label: "LV. 02 · OLD WINNER", mood: "exterior" },
    "scene-compound": { label: "LV. 03 · COMPOUND", mood: "interior" },
    "scene-hall": { label: "LV. 04 · DISCOVERY", mood: "interior" },
    "scene-records": { label: "LV. 04 · RECORDS", mood: "interior" },
    "scene-escape": { label: "LV. 04 · EXIT", mood: "night" },
    "scene-home": { label: "LV. 05 · FRIEND", mood: "night" },
    "scene-ending": { label: "LV. 06 · ENDING", mood: "ending" }
  };

  /* ---------------- cutscene art ---------------- */

  const CS_MS = {
    lot: 3100, oldman: 3400, compound: 3500, hall: 3100, records: 3300,
    escape: 3400, home: 3600, cycle: 3900, chase: 3800, signal: 4200, chosen: 4000
  };

  function csDefs() {
    return `<defs>
      <linearGradient id="csSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#0c1c24"/>
        <stop offset=".62" stop-color="#081218"/>
        <stop offset="1" stop-color="#04090c"/>
      </linearGradient>
      <linearGradient id="csWallG" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#0c1b22"/>
        <stop offset="1" stop-color="#060e12"/>
      </linearGradient>
      <linearGradient id="csGoldG" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#f8df9a"/>
        <stop offset="1" stop-color="#a97f2e"/>
      </linearGradient>
      <radialGradient id="csWarm" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#f6c778" stop-opacity=".85"/>
        <stop offset="1" stop-color="#f0a63c" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="csCool" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#cfe8f2" stop-opacity=".5"/>
        <stop offset="1" stop-color="#cfe8f2" stop-opacity="0"/>
      </radialGradient>
      <pattern id="csMesh" width="28" height="28" patternUnits="userSpaceOnUse">
        <path d="M0 14 L14 0 L28 14 L14 28 Z" fill="none" stroke="#8fa8b4" stroke-width="1" opacity=".45"/>
      </pattern>
      <pattern id="csDrawers" width="180" height="96" patternUnits="userSpaceOnUse">
        <rect width="180" height="96" fill="#22333a"/>
        <rect x="6" y="6" width="168" height="84" fill="#1a2a30" stroke="#0a1216" stroke-width="2"/>
        <rect x="76" y="34" width="26" height="6" rx="2" fill="#80959c"/>
        <rect x="14" y="66" width="46" height="12" fill="#0e181c" stroke="#5f757c"/>
      </pattern>
    </defs>`;
  }

  function csBoy(x = 700, scale = 1.35, opts = {}) {
    const cls = (opts.run ? " cs-runner" : "") + (opts.idle ? " cs-idle" : "") + (opts.climb ? " cs-climb" : "");
    return `<g transform="translate(${x} ${opts.y ?? 764}) scale(${scale})" class="cs-actor${cls}">
      <g class="cs-bob">
        <circle cx="0" cy="-120" r="11" fill="#020609"/>
        <path d="M-11 -106 Q0 -112 11 -106 L15 -60 L9 -50 L-9 -50 L-15 -60 Z" fill="#020609"/>
        <g class="cs-leg-a"><path d="M-9 -54 L-14 -2 L-5 -2 L-1 -54 Z" fill="#020609"/></g>
        <g class="cs-leg-b"><path d="M2 -54 L7 -2 L15 -2 L9 -54 Z" fill="#020609"/></g>
        <path class="cs-arm" d="M-11 -100 L-23 -70 L-17 -66 L-6 -94 Z" fill="#020609"/>
        ${opts.stick === false ? "" : `
          <path d="M11 -100 L25 -74 L19 -68 L6 -94 Z" fill="#020609"/>
          <path d="M23 -73 L28 -74 L47 0 L42 2 Z" fill="#050b0f"/>
          <path d="M21 -76 L29 -77 L30 -69 L22 -68 Z" fill="#050b0f"/>
          <path d="M42 0 Q48 4 56 2 Q59 2 58 5 Q51 7 45 5 Q41 4 40 1 Z" fill="#050b0f"/>`}
      </g>
    </g>`;
  }

  function csGround(y = 742, tone = "#05090d") {
    return `<path d="M0 ${y} H1600 V900 H0 Z" fill="${tone}"/>
      <path d="M0 ${y} H1600" stroke="#9fb6c1" opacity=".14"/>
      <g stroke="#cfe8f2" opacity=".06" fill="none">
        <path d="M120 ${y + 54} H520"/><path d="M780 ${y + 80} H1260"/><path d="M300 ${y + 120} H640"/>
      </g>`;
  }

  function csSnow() {
    return `<g class="cs-snow" fill="#d9f1f8" opacity=".3">
      <circle cx="180" cy="150" r="1.6"/><circle cx="420" cy="90" r="1.1"/><circle cx="700" cy="180" r="1.4"/>
      <circle cx="980" cy="110" r="1.2"/><circle cx="1240" cy="170" r="1.6"/><circle cx="1460" cy="100" r="1.1"/>
    </g>`;
  }

  function csSkyline() {
    return `<g fill="#050b0e" opacity=".9">
        <rect x="40" y="430" width="120" height="312"/>
        <rect x="190" y="500" width="90" height="242"/>
        <rect x="300" y="560" width="80" height="182"/>
        <rect x="1280" y="450" width="120" height="292"/>
        <rect x="1430" y="390" width="130" height="352"/>
      </g>
      <g fill="#f0a63c" opacity=".18">
        <rect x="64" y="470" width="4" height="4"/><rect x="100" y="500" width="4" height="4"/>
        <rect x="1320" y="480" width="4" height="4"/><rect x="1470" y="420" width="4" height="4"/>
      </g>
      <ellipse cx="800" cy="742" rx="720" ry="90" fill="url(#csCool)" opacity=".1"/>`;
  }

  function csFence(x, w = 340) {
    return `<g>
      <rect x="${x}" y="612" width="${w}" height="132" fill="url(#csMesh)" opacity=".26"/>
      <rect x="${x - 6}" y="606" width="7" height="140" fill="#0a1217"/>
      <rect x="${x + w - 1}" y="606" width="7" height="140" fill="#0a1217"/>
      <path d="M${x - 6} 612 H${x + w + 6}" stroke="#9db6c1" opacity=".3"/>
    </g>`;
  }

  function csLamp(x) {
    return `<g>
      <rect x="${x}" y="520" width="8" height="226" fill="#0b1419"/>
      <path d="M${x + 4} 522 q30 -16 54 2" fill="none" stroke="#0b1419" stroke-width="8"/>
      <circle cx="${x + 58}" cy="528" r="6" fill="#f6c778" opacity=".8"/>
      <ellipse cx="${x + 58}" cy="560" rx="54" ry="34" fill="url(#csWarm)" opacity=".4"/>
    </g>`;
  }

  function csShack(x, w = 300) {
    return `<g>
      <path d="M${x} 742 V600 L${x + w / 2} 540 L${x + w} 600 V742 Z" fill="#070d12"/>
      <path d="M${x - 14} 602 L${x + w / 2} 532 L${x + w + 14} 596 L${x + w} 612 L${x + w / 2} 556 L${x} 614 Z" fill="#101c22"/>
      <rect x="${x + w / 2 - 26}" y="628" width="52" height="44" fill="#050b0f"/>
      <rect x="${x + w / 2 - 22}" y="632" width="44" height="36" fill="#f0a63c" opacity=".28"/>
      <ellipse cx="${x + w / 2}" cy="650" rx="40" ry="34" fill="url(#csWarm)" opacity=".6"/>
      <rect x="${x + w - 44}" y="560" width="14" height="40" fill="#0a1419"/>
      <path d="M${x + w - 37} 554 q-12 -22 2 -40" fill="none" stroke="#9fb6c1" stroke-width="5" opacity=".12"/>
    </g>`;
  }

  function csCrowd(x, n = 4, y = 742) {
    let s = "";
    for (let i = 0; i < n; i++) {
      const cx = x + i * 38;
      s += `<g transform="translate(${cx} ${y})" fill="#04090c">
        <circle cx="0" cy="-62" r="8"/>
        <path d="M-8 -52 q8 -6 16 0 l4 40 h-24 Z"/>
        <path d="M-6 -12 l-2 12 M6 -12 l2 12" stroke="#04090c" stroke-width="5"/>
      </g>`;
    }
    return s;
  }

  function csFrame(x, y, s = 1) {
    return `<g transform="translate(${x} ${y}) scale(${s})">
      <polygon points="-60 0 60 0 60 180 -60 180" fill="#0e2028" stroke="#8d743c" stroke-width="3"/>
      <polygon points="-50 10 50 10 50 170 -50 170" fill="#050c10"/>
      <g fill="#c9b26a" opacity=".5" transform="translate(0 96)">
        <circle cx="0" cy="-22" r="9"/>
        <path d="M-11 -10 q11 -7 22 0 l5 38 h-32 Z"/>
        <path d="M-10 -16 L-24 -34 M10 -16 L24 -34" stroke="#c9b26a" stroke-width="3"/>
        <path d="M-10 -34 H10 L7 -46 H-7 Z"/>
      </g>
    </g>`;
  }

  function csLot() {
    const ms = CS_MS.lot;
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csSky)"/>
      ${csSkyline()}
      <g class="cs-world" style="--cs-dur:${ms}ms">
        ${csFence(120, 380)}
        ${csLamp(600)}
        <g stroke="#9fb6c1" opacity=".28" fill="none">
          <rect x="980" y="650" width="176" height="92"/>
          <path d="M980 650 L1156 742 M1156 650 L980 742" opacity=".35"/>
        </g>
        ${csShack(1340, 300)}
        ${csFence(1760, 360)}
        <g fill="#cfe8f2" opacity=".12">
          <path d="M260 792 Q480 774 660 788"/><path d="M1040 806 Q1240 788 1400 800"/>
        </g>
      </g>
      ${csGround()}
      ${csBoy()}
      ${csSnow()}`;
  }

  function csOldman() {
    const ms = CS_MS.oldman;
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csSky)"/>
      ${csSkyline()}
      <g class="cs-world" style="--cs-dur:${ms}ms">
        <g>
          <path d="M140 742 V588 L400 532 L650 590 V742 Z" fill="#080e12"/>
          <path d="M130 590 L400 524 L662 588 L650 604 L400 546 L150 602 Z" fill="#101c22"/>
          <text x="400" y="636" text-anchor="middle" font-family="monospace" font-size="12" letter-spacing="4" fill="#f0a63c" opacity=".7">FOOD DEPOT</text>
          <rect x="500" y="658" width="66" height="84" fill="#050b0e" stroke="#1b2c34" stroke-width="2"/>
          <circle cx="552" cy="700" r="2" fill="#c9a44e" opacity=".7"/>
          <ellipse cx="400" cy="690" rx="120" ry="46" fill="url(#csWarm)" opacity=".2"/>
        </g>
        ${csCrowd(770, 5)}
        ${csFence(1060, 300)}
        <g>
          <path d="M1340 742 V622 L1478 570 L1630 616 V742 Z" fill="#080e12"/>
          <path d="M1330 622 L1478 562 L1640 614 L1628 630 L1478 578 L1346 634 Z" fill="#101b21"/>
          <rect x="1418" y="650" width="76" height="92" fill="#3a2a20" stroke="#120e0b" stroke-width="2"/>
          <rect x="1540" y="648" width="22" height="22" fill="#0a1115" stroke="#2a3a42"/>
          <ellipse cx="1551" cy="659" rx="38" ry="26" fill="url(#csWarm)" opacity=".5"/>
          <g fill="#03070a">
            <circle cx="1570" cy="700" r="9"/>
            <path d="M1556 714 q14 -8 28 0 l6 28 h-40 Z"/>
          </g>
        </g>
        <g fill="#070c0f">
          <path d="M1760 742 q16 -56 72 -58 q50 -2 66 34 q28 -20 68 -6 q30 12 32 30 Z"/>
        </g>
        ${csLamp(2020)}
      </g>
      ${csGround()}
      ${csBoy(650)}
      ${csSnow()}`;
  }

  function csCompound() {
    const ms = CS_MS.compound;
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csSky)"/>
      <g fill="#050b0e">
        <rect x="40" y="380" width="180" height="362"/>
        <rect x="240" y="470" width="120" height="272"/>
        <rect x="1330" y="400" width="160" height="342"/>
        <rect x="1510" y="330" width="90" height="412"/>
      </g>
      <g fill="#f0a63c" opacity=".16">
        <rect x="76" y="420" width="4" height="4"/><rect x="120" y="470" width="4" height="4"/>
        <rect x="270" y="510" width="4" height="4"/><rect x="1364" y="450" width="4" height="4"/>
      </g>
      <g class="cs-flash" fill="#cfe8f2" opacity=".16">
        <polygon points="300,0 390,0 220,742 140,742"/>
        <polygon points="1300,0 1210,0 1380,742 1460,742"/>
      </g>
      <g class="cs-world" style="--cs-dur:${ms}ms">
        ${csFence(100, 300)}
        <g>
          <rect x="520" y="700" width="10" height="42" fill="#0a1217"/>
          <rect x="530" y="706" width="180" height="10" fill="#c3453a" opacity=".65"/>
          <path d="M540 706 l14 10 M570 706 l14 10 M600 706 l14 10 M630 706 l14 10 M660 706 l14 10" stroke="#f0e6d2" stroke-width="3" opacity=".5"/>
        </g>
        <g>
          <path d="M790 730 q24 -30 70 -30 h70 q42 0 60 30 l12 20 H780 Z" fill="#050a0d"/>
          <path d="M830 714 q20 -14 52 -14 h54 q26 0 42 14 Z" fill="#0d1a20"/>
          <g fill="#0b1418"><circle cx="850" cy="742" r="15"/><circle cx="1020" cy="742" r="15"/></g>
          <rect x="800" y="722" width="26" height="4" fill="#f0a63c" opacity=".7"/>
        </g>
        <g>
          <rect x="1180" y="480" width="366" height="28" fill="#0b171d" stroke="#3f5a66"/>
          <rect x="1180" y="508" width="46" height="234" fill="#0b171d" stroke="#3f5a66"/>
          <rect x="1500" y="508" width="46" height="234" fill="#0b171d" stroke="#3f5a66"/>
          <circle cx="1363" cy="572" r="22" fill="none" stroke="#c9a44e" stroke-width="2" opacity=".7"/>
          <path d="M1363 556 V588" stroke="#c9a44e" stroke-width="3"/>
          <text x="1363" y="508" text-anchor="middle" font-family="monospace" font-size="9" letter-spacing="3" fill="#f0a63c" opacity=".55">AUTHORITY</text>
        </g>
        <g>
          <rect x="1730" y="520" width="120" height="170" fill="#0b151a" stroke="#c9a44e" stroke-width="2" opacity=".85"/>
          <rect x="1740" y="530" width="100" height="24" fill="#f0a63c" opacity=".2"/>
          <circle cx="1790" cy="594" r="12" fill="#c9a44e" opacity=".45"/>
          <text x="1790" y="640" text-anchor="middle" font-family="monospace" font-size="7" letter-spacing="1.5" fill="#f0a63c" opacity=".65">SERVE THE</text>
          <text x="1790" y="651" text-anchor="middle" font-family="monospace" font-size="7" letter-spacing="1.5" fill="#f0a63c" opacity=".65">SYSTEM</text>
        </g>
        ${csLamp(2060)}
      </g>
      ${csGround()}
      ${csBoy(720)}
      ${csSnow()}`;
  }

  function csHall() {
    const ms = CS_MS.hall;
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csWallG)"/>
      <polygon points="0,0 1600,0 1000,250 600,250" fill="#081319"/>
      <polygon points="0,0 600,250 600,640 0,900" fill="#0b1a21"/>
      <polygon points="1600,0 1000,250 1000,640 1600,900" fill="#0a171d"/>
      <g fill="#cfe8f2" opacity=".07">
        <polygon points="700,0 770,0 840,250 800,250"/>
        <polygon points="860,0 910,0 900,250 870,250"/>
      </g>
      <g class="cs-world" style="--cs-dur:${ms}ms">
        ${csFrame(240, 300, 1)}
        ${csFrame(520, 330, .8)}
        ${csFrame(760, 348, .62)}
        ${csFrame(1240, 320, 1)}
        ${csFrame(1500, 300, 1.1)}
        ${csFrame(1840, 320, .95)}
        <g>
          <rect x="1980" y="410" width="180" height="230" fill="#04090c" stroke="#2b4650" stroke-width="3"/>
          <rect x="1994" y="424" width="152" height="216" fill="#0a1419"/>
          <text x="2070" y="398" text-anchor="middle" font-family="monospace" font-size="10" letter-spacing="3" fill="#f0a63c" opacity=".7">RECORDS</text>
          <ellipse cx="2070" cy="560" rx="130" ry="60" fill="url(#csWarm)" opacity=".28"/>
        </g>
      </g>
      <path d="M0 900 L600 640 H1000 L1600 900 Z" fill="#0a1419"/>
      <g stroke="#9fd9e8" opacity=".09" fill="none">
        <path d="M0 900 L600 640"/><path d="M400 900 L680 640"/><path d="M800 900 L800 640"/>
        <path d="M1200 900 L920 640"/><path d="M1600 900 L1000 640"/>
        <path d="M0 846 H1600"/><path d="M220 790 H1380"/>
      </g>
      <g fill="#cfe8f2" opacity=".04"><polygon points="660,640 740,640 860,900 620,900"/></g>
      ${csBoy(740)}`;
  }

  function csRecords() {
    const ms = CS_MS.records;
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csWallG)"/>
      <rect x="0" y="0" width="1600" height="120" fill="#081117"/>
      <g class="cs-world" style="--cs-dur:${ms}ms">
        <rect x="-240" y="330" width="2800" height="400" fill="url(#csDrawers)"/>
        <g stroke="#050b0e" stroke-width="5" opacity=".85">
          <path d="M360 330 V730"/><path d="M760 330 V730"/><path d="M1160 330 V730"/>
          <path d="M1560 330 V730"/><path d="M1960 330 V730"/><path d="M2360 330 V730"/>
        </g>
        <g>
          <rect x="920" y="196" width="380" height="44" fill="#081116" stroke="#445c64" stroke-width="2"/>
          <text x="1110" y="224" text-anchor="middle" font-family="monospace" font-size="14" letter-spacing="4" fill="#c9a44e" opacity=".75">REWARDS &amp; AGREEMENTS</text>
        </g>
        <g>
          <rect x="420" y="42" width="170" height="9" fill="#d7f1f8" opacity=".3"/>
          <ellipse cx="505" cy="48" rx="150" ry="44" fill="url(#csCool)" opacity=".18"/>
        </g>
        <g>
          <rect x="1700" y="682" width="160" height="14" fill="#1c2a2f"/>
          <rect x="1716" y="696" width="10" height="34" fill="#0a1216"/>
          <rect x="1834" y="696" width="10" height="34" fill="#0a1216"/>
          <rect x="1758" y="652" width="36" height="30" fill="#0b1418" stroke="#4c5f66"/>
          <path d="M1770 652 L1786 618 L1802 652 Z" fill="#c9a44e" opacity=".45"/>
          <ellipse cx="1790" cy="686" rx="82" ry="42" fill="url(#csWarm)" opacity=".35"/>
        </g>
        <g fill="#d9cfb0" opacity=".16">
          <rect x="2000" y="748" width="50" height="4" transform="rotate(-10 2000 748)"/>
          <rect x="2070" y="780" width="42" height="4" transform="rotate(7 2070 780)"/>
        </g>
      </g>
      <path d="M0 730 H1600 V900 H0 Z" fill="#050b0e"/>
      <g stroke="#8fb0ba" opacity=".07" fill="none">
        <path d="M0 790 H1600"/><path d="M320 730 L260 900"/><path d="M1080 730 L1120 900"/>
      </g>
      ${csBoy(780)}
      <ellipse cx="780" cy="744" rx="140" ry="18" fill="#f0a63c" opacity=".06"/>`;
  }

  function csEscape() {
    const ms = CS_MS.escape;
    return `${csDefs()}
      <rect width="1600" height="900" fill="#04090c"/>
      <rect x="0" y="470" width="1600" height="250" fill="#0d1a20"/>
      <g stroke="#050b0e" stroke-width="3" opacity=".75">
        <path d="M0 550 H1600"/><path d="M0 640 H1600"/>
        <path d="M200 470 V742 M400 470 V742 M600 470 V742 M800 470 V742 M1000 470 V742 M1200 470 V742 M1400 470 V742"/>
      </g>
      <path d="M0 462 Q40 448 80 462 T160 462 T240 462 T320 462 T400 462 T480 462 T560 462 T640 462 T720 462 T800 462 T880 462 T960 462 T1040 462 T1120 462 T1200 462 T1280 462 T1360 462 T1440 462 T1520 462 T1600 462" fill="none" stroke="#9fb6c1" stroke-width="1.4" opacity=".2"/>
      <g class="cs-world" style="--cs-dur:${ms}ms">
        <g>
          <rect x="820" y="540" width="150" height="202" fill="#050b0e" stroke="#3a4f58" stroke-width="3"/>
          <rect x="832" y="552" width="126" height="190" fill="#0a151a"/>
          <rect x="832" y="552" width="126" height="7" fill="#f0a63c" opacity=".35"/>
          <circle cx="943" cy="575" r="3" fill="#f0a63c" opacity=".8"/>
          <text x="895" y="662" text-anchor="middle" font-family="monospace" font-size="7" letter-spacing="1.4" fill="#c9a44e" opacity=".6">SIDE ENTRANCE</text>
          <ellipse cx="940" cy="584" rx="48" ry="30" fill="url(#csWarm)" opacity=".3"/>
        </g>
        <g>
          <rect x="1260" y="560" width="160" height="182" fill="#0a1418" stroke="#2b414a" stroke-width="3"/>
          <rect x="1274" y="574" width="132" height="88" fill="#13252c"/>
          <rect x="1280" y="586" width="32" height="20" fill="#9fd9e8" opacity=".1"/>
          <g fill="#03080b"><circle cx="1346" cy="616" r="9"/><path d="M1330 632 q16 -10 32 0 l6 46 h-44 Z"/></g>
        </g>
        <g>
          <path d="M1640 730 q24 -28 70 -28 h70 q40 0 58 28 l12 20 h-222 Z" fill="#050a0d"/>
          <g fill="#0b1418"><circle cx="1700" cy="740" r="14"/><circle cx="1868" cy="740" r="14"/></g>
          <rect x="1650" y="722" width="24" height="4" fill="#c3453a" opacity=".5"/>
        </g>
        <g>
          <rect x="2120" y="470" width="10" height="272" fill="#0b1419"/>
          <rect x="2094" y="456" width="62" height="16" fill="#0b1419"/>
          <ellipse cx="2125" cy="464" rx="58" ry="24" fill="url(#csWarm)" opacity=".3"/>
        </g>
      </g>
      ${csGround(742, "#030709")}
      <g fill="#f0a63c" opacity=".08"><ellipse cx="895" cy="796" rx="100" ry="12"/></g>
      <g fill="#c3453a" opacity=".09"><ellipse cx="1346" cy="812" rx="70" ry="8"/></g>
      ${csBoy(680)}
      <g class="cs-beacon" fill="#c3453a"><circle cx="1346" cy="596" r="3.5"/></g>`;
  }

  function csDiscovery() {
    const ms = CS_MS.records;
    return `${csDefs()}
      <rect width="1600" height="900" fill="#050d11"/>
      <rect x="0" y="60" width="1600" height="500" fill="#071116"/>
      <g class="cs-flash" fill="#e8dcc0" opacity=".07">
        <polygon points="620,40 700,40 900,560 520,560"/>
        <polygon points="900,40 960,40 1080,560 840,560"/>
      </g>
      <g class="cs-world cs-world--still" style="--cs-dur:${ms}ms">
        <g fill="#f0a63c" opacity=".5"><rect x="150" y="66" width="1300" height="6"/></g>
        ${csFrame(240, 200, 1.05)}
        ${csFrame(480, 200, 1.05)}
        ${csFrame(1180, 200, 1.05)}
        ${csFrame(1420, 200, 1.05)}
        <g stroke="#a33127" stroke-width="10" opacity=".9" stroke-linecap="round">
          <path d="M1126 208 L1234 392"/>
          <path d="M1234 208 L1126 392"/>
        </g>
        <text x="1200" y="436" text-anchor="middle" font-family="monospace" font-size="12" letter-spacing="3.5" fill="#a33127" opacity=".85">REWARD PERIOD EXPIRED</text>
        <g stroke="#223941" stroke-width="2" opacity=".6">
          <path d="M0 560 H1600"/><path d="M80 560 V742 M240 560 V742 M400 560 V742 M560 560 V742 M1040 560 V742 M1200 560 V742 M1360 560 V742 M1520 560 V742"/>
        </g>
        <ellipse cx="800" cy="600" rx="700" ry="80" fill="url(#csWarm)" opacity=".07"/>
      </g>
      <text x="800" y="122" text-anchor="middle" font-family="monospace" font-size="42" letter-spacing="22" fill="#f0a63c" opacity=".14">TEN YEARS</text>
      ${csGround(742, "#04090c")}
      ${csBoy(800, 1.7, { idle: true, stick: false })}
      <ellipse cx="800" cy="648" rx="150" ry="106" fill="url(#csWarm)" opacity=".16"/>
      <g transform="translate(800 640) rotate(-7)">
        <rect x="-86" y="-4" width="172" height="122" fill="#eae5d7" stroke="#cfc6ae" stroke-width="2"/>
        <g stroke="#8b7c5c" stroke-width="3" opacity=".6">
          <path d="M-64 24 H64"/><path d="M-64 46 H64"/><path d="M-64 68 H40"/><path d="M-64 90 H52"/>
        </g>
        <path d="M-60 104 l16 -70 M-46 104 l14 -62" stroke="#a33127" stroke-width="4" opacity=".8"/>
      </g>
      <g fill="#f0a63c" opacity=".06"><ellipse cx="800" cy="800" rx="340" ry="30"/></g>`;
  }

  function csStick() {
    const ms = CS_MS.cycle;
    return `${csDefs()}
      <rect width="1600" height="900" fill="#060d11"/>
      <rect width="1600" height="742" fill="url(#csWallG)"/>
      <g stroke="#0c161b" stroke-width="2" opacity=".8">
        <path d="M0 180 H1600"/><path d="M0 238 H1600"/><path d="M0 620 H1600"/>
      </g>
      <g>
        <rect x="120" y="250" width="330" height="250" fill="#04090c" stroke="#1d313a" stroke-width="5"/>
        <g stroke="#1d313a" stroke-width="3"><path d="M120 375 H450"/><path d="M285 250 V500"/></g>
        <ellipse cx="285" cy="440" rx="200" ry="120" fill="url(#csWarm)" opacity=".26"/>
        <text x="285" y="236" text-anchor="middle" font-family="monospace" font-size="10" letter-spacing="5" fill="#c9a44e" opacity=".5">THE BOWL</text>
      </g>
      <g class="cs-world cs-world--still" style="--cs-dur:${ms}ms">
        <g class="cs-stick-lean">
          <path d="M1008 800 L1140 270 L1158 264 L1026 802 Z" fill="#2a2116"/>
          <path d="M1026 802 Q1048 812 1074 807 L1074 817 Q1042 823 1012 812 Z" fill="#33281a"/>
          <path d="M1136 258 L1162 250 L1166 271 L1140 279 Z" fill="#3a2d1c"/>
          <path d="M1050 560 L1129 533" stroke="#c9b26a" stroke-width="8" opacity=".42"/>
          <path d="M1092 421 L1150 399" stroke="#c9b26a" stroke-width="6" opacity=".3"/>
          <path d="M1146 276 L1152 398" stroke="#5a4728" stroke-width="2" opacity=".5"/>
          <path d="M1030 802 Q1052 811 1072 808" stroke="#6b5733" stroke-width="1" fill="none" opacity=".5"/>
          <ellipse cx="1030" cy="812" rx="70" ry="11" fill="#000" opacity=".5"/>
        </g>
        <g transform="translate(1200 300)">
          <path d="M40 40 Q120 90 210 250" stroke="#020609" stroke-width="46" fill="none" stroke-linecap="round"/>
          <circle cx="26" cy="30" r="34" fill="#020609"/>
          <g stroke="#020609" stroke-width="13" stroke-linecap="round">
            <path d="M4 6 L-16 -18"/><path d="M22 -6 L12 -34"/><path d="M40 0 L44 -30"/><path d="M-2 26 L-32 12"/>
          </g>
        </g>
      </g>
      ${csGround(742, "#04080b")}
      <g fill="#f0a63c" opacity=".06"><ellipse cx="500" cy="800" rx="320" ry="30"/></g>`;
  }

  function csHome() {
    const ms = CS_MS.home;
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csSky)"/>
      <g fill="#cfe8f2" opacity=".28">
        <circle cx="160" cy="120" r="1.4"/><circle cx="330" cy="80" r="1"/><circle cx="520" cy="150" r="1.2"/>
        <circle cx="760" cy="90" r="1.5"/><circle cx="1040" cy="130" r="1.1"/><circle cx="1320" cy="92" r="1.4"/><circle cx="1500" cy="160" r="1"/>
      </g>
      <ellipse cx="1120" cy="680" rx="300" ry="80" fill="url(#csWarm)" opacity=".12"/>
      <g class="cs-world" style="--cs-dur:${ms}ms">
        ${csFence(100, 340)}
        <g fill="#070c0f">
          <path d="M520 742 q20 -64 86 -66 q56 -2 74 40 q30 -24 74 -8 q34 14 38 34 Z"/>
        </g>
        ${csShack(880, 340)}
        ${csFence(1380, 360)}
        ${csLamp(1900)}
      </g>
      <g transform="translate(1130 764) scale(1.22)" fill="#03070a" opacity=".92">
        <g class="cs-bob" style="animation-duration:1.15s">
          <circle cx="0" cy="-120" r="11"/>
          <path d="M-11 -106 Q0 -112 11 -106 L15 -60 L9 -50 L-9 -50 L-15 -60 Z"/>
          <path d="M-9 -54 L-14 -2 L-5 -2 L-1 -54 Z"/>
          <path d="M2 -54 L7 -2 L15 -2 L9 -54 Z"/>
          <path d="M11 -100 L25 -76" stroke="#03070a" stroke-width="9" stroke-linecap="round"/>
          <g fill="#03070a">
            <path d="M15 -97 L22 -99 L58 -14 L51 -12 Z"/>
            <path d="M13 -101 L23 -103 L24 -94 L15 -93 Z"/>
            <path d="M51 -16 Q59 -12 67 -14 Q70 -14 69 -10 Q61 -8 54 -11 Q50 -13 49 -16 Z"/>
          </g>
        </g>
      </g>
      ${csGround()}
      ${csBoy(620)}
      ${csSnow()}
      <ellipse cx="700" cy="800" rx="260" ry="26" fill="#f0a63c" opacity=".05"/>`;
  }

  function csCycle() {
    const ms = CS_MS.cycle;
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csSky)"/>
      ${csSkyline()}
      <ellipse cx="760" cy="690" rx="320" ry="90" fill="url(#csWarm)" opacity=".1"/>
      <g class="cs-world cs-world--still" style="--cs-dur:${ms}ms">
        ${csFence(100, 300)}
        ${csShack(820, 340)}
        <g class="cs-stick-lean">
          <path d="M1114 742 L1146 642 L1152 640 L1123 742 Z" fill="#231c13"/>
          <path d="M1123 742 Q1131 747 1141 744 L1141 748 Q1131 750 1121 746 Z" fill="#3a2d1c"/>
          <path d="M1143 632 L1153 630 L1154 639 L1144 641 Z" fill="#3a2d1c"/>
          <ellipse cx="1129" cy="746" rx="18" ry="3.4" fill="#000" opacity=".45"/>
        </g>
        ${csLamp(1460)}
      </g>
      ${csGround()}
      ${csBoy(520, 1.35, { stick: false, idle: true })}
      ${csSnow()}
      <g fill="#cfe8f2" opacity=".1"><ellipse cx="300" cy="806" rx="120" ry="6"/></g>`;
  }

  function csChase() {
    const ms = CS_MS.chase;
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csSky)"/>
      ${csSkyline()}
      <g class="cs-world" style="--cs-dur:${ms}ms">
        ${csFence(100, 320)}
        <g>
          <rect x="620" y="520" width="110" height="150" fill="#0b151a" stroke="#c9a44e" stroke-width="2" opacity=".7"/>
          <circle cx="675" cy="580" r="11" fill="#c9a44e" opacity=".35"/>
          <text x="675" y="622" text-anchor="middle" font-family="monospace" font-size="6.5" letter-spacing="1.2" fill="#f0a63c" opacity=".55">ONE GAME</text>
        </g>
        <g>
          <rect x="920" y="500" width="110" height="170" fill="#0b151a" stroke="#c9a44e" stroke-width="2" opacity=".7"/>
          <circle cx="975" cy="566" r="11" fill="#c9a44e" opacity=".35"/>
          <text x="975" y="608" text-anchor="middle" font-family="monospace" font-size="6.5" letter-spacing="1.2" fill="#f0a63c" opacity=".55">ONE CHAMPION</text>
        </g>
        ${csLamp(1280)}
        <g>
          <rect x="1510" y="700" width="10" height="42" fill="#0a1217"/>
          <rect x="1520" y="706" width="160" height="10" fill="#c3453a" opacity=".6"/>
          <path d="M1530 706 l12 10 M1558 706 l12 10 M1586 706 l12 10 M1614 706 l12 10" stroke="#f0e6d2" stroke-width="3" opacity=".45"/>
        </g>
        ${csFence(1760, 340)}
      </g>
      <path d="M0 742 H1600 V900 H0 Z" fill="#05090d"/>
      <g class="cs-speed" stroke="#cfe8f2" stroke-width="2" fill="none" opacity=".22">
        <path d="M120 560 H420"/><path d="M60 626 H330"/><path d="M200 690 H470"/>
      </g>
      ${csBoy(560, 1.4, { run: true })}
      ${csBoy(1150, 1.3, { run: true })}
      <g fill="#f0a63c" opacity=".1"><ellipse cx="500" cy="806" rx="150" ry="8"/></g>`;
  }

  function csSignal() {
    const ms = CS_MS.signal;
    const rungs = Array.from({ length: 16 }, (_, i) => `<path d="M986 ${950 - i * 58} H1094"/>`).join("");
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csSky)"/>
      ${csSkyline()}
      <g class="cs-flash" fill="#cfe8f2" opacity=".18">
        <polygon points="420,0 500,0 300,900 180,900"/>
        <polygon points="1180,0 1100,0 1300,900 1420,900"/>
      </g>
      <g stroke="#16262e" stroke-width="7">
        <path d="M900 900 L1026 120"/>
        <path d="M1200 900 L1092 120"/>
      </g>
      <g stroke="#2b4650" stroke-width="3" opacity=".55">
        <path d="M924 780 H1176"/><path d="M938 660 H1162"/><path d="M950 540 H1150"/>
        <path d="M962 420 H1138"/><path d="M974 300 H1126"/><path d="M986 180 H1114"/>
      </g>
      <g class="cs-rungs" stroke="#5c7884" stroke-width="4" opacity=".75" style="--cs-dur:${ms}ms">
        ${rungs}
      </g>
      <g fill="#0b171d" stroke="#3f5a66" stroke-width="2">
        <rect x="1000" y="92" width="84" height="26"/>
        <path d="M1000 92 L958 78 L958 118 L1000 118 Z"/>
        <path d="M1084 92 L1126 78 L1126 118 L1084 118 Z"/>
      </g>
      <circle class="cs-beacon" cx="1042" cy="80" r="4" fill="#c3453a"/>
      <ellipse cx="1040" cy="120" rx="140" ry="46" fill="url(#csCool)" opacity=".2"/>
      ${csBoy(1040, 1.15, { stick: false, idle: true, climb: true })}
      <g fill="#f0a63c" opacity=".08"><ellipse cx="800" cy="880" rx="420" ry="60"/></g>`;
  }

  function csChosen() {
    const ms = CS_MS.chosen;
    return `${csDefs()}
      <rect width="1600" height="900" fill="#04090c"/>
      <g fill="#0a171d">
        <polygon points="0,0 520,0 640,640 0,900"/>
        <polygon points="1600,0 1080,0 960,640 1600,900"/>
      </g>
      <g stroke="#2b4650" opacity=".5" fill="none">
        <path d="M520 0 L640 640"/><path d="M1080 0 L960 640"/>
      </g>
      <g stroke="#3f5a66" fill="none" opacity=".65">
        <path d="M690 640 V440 Q800 386 910 440 V640" stroke-width="6"/>
      </g>
      <ellipse cx="800" cy="640" rx="300" ry="180" fill="url(#csWarm)" opacity=".22"/>
      <path d="M0 900 L560 640 H1040 L1600 900 Z" fill="#070d10"/>
      <g fill="#f0a63c" opacity=".07"><polygon points="660,640 800,640 940,900 520,900"/></g>
      <g stroke="#9fd9e8" opacity=".08" fill="none">
        <path d="M0 900 L560 640"/><path d="M1600 900 L1040 640"/><path d="M800 900 V640"/>
      </g>
      ${csBoy(760)}
      <g fill="url(#csGoldG)" stroke="#8d6c2a" stroke-width="1">
        <ellipse cx="800" cy="404" rx="14" ry="4"/>
        <path d="M786 404 C786 420 792 427 800 430 C808 427 814 420 814 404 Z"/>
        <rect x="797" y="430" width="6" height="8"/>
        <rect x="789" y="438" width="22" height="5" rx="1"/>
      </g>
      <g class="cs-beacon" fill="#c3453a"><circle cx="800" cy="404" r="2.5"/></g>`;
  }

  function csCycleOutcome() {
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csSky)"/>
      ${csSkyline()}
      <g>
        <rect x="120" y="300" width="1360" height="442" fill="#080e12"/>
        <g fill="#0c1a21">
          <rect x="120" y="300" width="1360" height="26"/>
          <rect x="120" y="326" width="64" height="416"/>
          <rect x="1416" y="326" width="64" height="416"/>
        </g>
        <text x="800" y="372" text-anchor="middle" font-family="monospace" font-size="18" letter-spacing="9" fill="#c9a44e" opacity=".5">MOSQUITO BOWL</text>
        <path d="M620 742 V520 Q800 430 980 520 V742 Z" fill="#050b0f"/>
        <ellipse cx="800" cy="700" rx="240" ry="160" fill="url(#csWarm)" opacity=".44"/>
        <path d="M620 742 V520 Q800 430 980 520 V742" fill="none" stroke="#8d6c2a" stroke-width="3" opacity=".5"/>
        <g stroke="#9fb6c1" opacity=".14" fill="none">
          <path d="M120 300 H1480"/><path d="M120 596 H1480"/>
        </g>
        <g fill="#f0a63c" opacity=".45">
          <circle cx="700" cy="636" r="2"/><circle cx="906" cy="648" r="2"/>
        </g>
      </g>
      ${csGround()}
      ${csCrowd(560, 3, 736)}
      ${csCrowd(930, 3, 730)}
      ${csBoy(770, 1.02, { run: true })}
      ${csBoy(1440, 1.32, { idle: true, stick: false })}
      ${csSnow()}
      <g fill="#9fd9e8" opacity=".05"><ellipse cx="800" cy="806" rx="380" ry="36"/></g>`;
  }

  function csChosenOutcome() {
    return `${csDefs()}
      <rect width="1600" height="900" fill="#04090c"/>
      <g fill="#0a171d">
        <polygon points="0,0 420,0 600,700 0,900"/>
        <polygon points="1600,0 1180,0 1000,700 1600,900"/>
      </g>
      <g class="cs-flash" fill="#cfe8f2" opacity=".12">
        <polygon points="648,0 748,0 880,700 690,700"/>
        <polygon points="852,0 952,0 910,700 730,700"/>
      </g>
      <text x="800" y="206" text-anchor="middle" font-family="monospace" font-size="16" letter-spacing="10" fill="#f0a63c" opacity=".5">ONE CHAMPION</text>
      <path d="M0 900 L560 620 H1040 L1600 900 Z" fill="#070d10"/>
      <ellipse cx="800" cy="610" rx="320" ry="170" fill="url(#csWarm)" opacity=".26"/>
      <g fill="#0c171c" stroke="#8d6c2a" stroke-width="2">
        <rect x="700" y="658" width="200" height="52"/>
        <rect x="732" y="620" width="136" height="38"/>
      </g>
      ${csBoy(800, 1.35, { stick: false })}
      <g stroke="#020609" stroke-width="9" stroke-linecap="round">
        <path d="M788 668 L778 612"/><path d="M812 668 L822 612"/>
      </g>
      <g transform="translate(800 540) scale(1.3)" fill="url(#csGoldG)" stroke="#8d6c2a" stroke-width="1">
        <ellipse cx="0" cy="0" rx="14" ry="4"/>
        <path d="M-14 0 C-14 16 -8 23 0 26 C8 23 14 16 14 0 Z"/>
        <rect x="-3" y="26" width="6" height="8"/>
        <rect x="-11" y="34" width="22" height="5" rx="1"/>
      </g>
      ${csCrowd(210, 5, 752)}
      ${csCrowd(1190, 5, 752)}
      <g class="cs-confetti" fill="#f6c778">
        <circle cx="300" cy="250" r="2"/><circle cx="480" cy="180" r="1.6"/><circle cx="640" cy="300" r="2"/>
        <circle cx="980" cy="210" r="1.8"/><circle cx="1180" cy="300" r="2"/><circle cx="1320" cy="200" r="1.6"/>
        <circle cx="380" cy="420" r="1.4"/><circle cx="1240" cy="440" r="1.5"/>
      </g>
      <g class="cs-beacon" fill="#c3453a"><circle cx="800" cy="300" r="2"/></g>`;
  }

  function csSignalOutcome() {
    const arcs = Array.from({ length: 5 }, (_, i) =>
      `<circle cx="1042" cy="150" r="${80 + i * 82}" style="animation-delay:${i * 0.6}s"/>`).join("");
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csSky)"/>
      <g fill="#050b0e">
        <rect x="0" y="560" width="170" height="182"/>
        <rect x="190" y="604" width="130" height="138"/>
        <rect x="340" y="644" width="150" height="98"/>
        <rect x="1140" y="592" width="140" height="150"/>
        <rect x="1300" y="622" width="120" height="120"/>
        <rect x="1440" y="560" width="160" height="182"/>
      </g>
      <g fill="#f0a63c" opacity=".3">
        <rect x="24" y="590" width="5" height="5"/><rect x="52" y="624" width="5" height="5"/>
        <rect x="206" y="636" width="5" height="5"/><rect x="1496" y="600" width="5" height="5"/>
        <rect x="1324" y="650" width="5" height="5"/>
      </g>
      <g class="cs-broadcast" fill="none" stroke="#9fd9e8" stroke-width="2">${arcs}</g>
      <g stroke="#16262e" stroke-width="7">
        <path d="M960 742 L1026 120"/>
        <path d="M1124 742 L1092 120"/>
      </g>
      <g class="cs-rungs" stroke="#5c7884" stroke-width="4" opacity=".7" style="--cs-dur:3200ms">
        ${Array.from({ length: 11 }, (_, i) => `<path d="M992 ${950 - i * 66} H1086"/>`).join("")}
      </g>
      <g fill="#0b171d" stroke="#3f5a66" stroke-width="2">
        <rect x="1000" y="92" width="84" height="26"/>
        <path d="M1000 92 L958 78 L958 118 L1000 118 Z"/>
        <path d="M1084 92 L1126 78 L1126 118 L1084 118 Z"/>
      </g>
      <circle class="cs-beacon" cx="1042" cy="80" r="4" fill="#c3453a"/>
      <path d="M986 322 H1098" stroke="#2b4650" stroke-width="5"/>
      ${csBoy(1042, 0.52, { y: 322, idle: true, stick: false })}
      ${csGround()}
      <g fill="#9fd9e8" opacity=".08">
        <path d="M1000 380 L860 740" stroke="#9fd9e8" stroke-width="46" opacity=".05"/>
      </g>`;
  }

  function csChaseOutcome() {
    const bars = Array.from({ length: 8 }, (_, i) => `<rect x="${668 + i * 38}" y="520" width="6" height="222"/>`).join("");
    return `${csDefs()}
      <rect width="1600" height="900" fill="url(#csSky)"/>
      ${csSkyline()}
      <g>
        <rect x="240" y="330" width="1120" height="412" fill="#070d11"/>
        <text x="800" y="386" text-anchor="middle" font-family="monospace" font-size="14" letter-spacing="7" fill="#c9a44e" opacity=".38">ARENA — PLAYER ENTRANCE</text>
        <path d="M620 742 V540 Q800 470 980 540 V742 Z" fill="#050b0f"/>
        <ellipse class="cs-gate-glow" cx="800" cy="694" rx="220" ry="140" fill="url(#csWarm)"/>
        <g opacity=".8">${csBoy(800, 1.12, { idle: true })}</g>
        <g fill="#2b4650" opacity=".9">${bars}</g>
        <path d="M620 742 V540 Q800 470 980 540 V742" fill="none" stroke="#16262e" stroke-width="12"/>
        <path d="M620 742 V540 Q800 470 980 540 V742" fill="none" stroke="#8d6c2a" stroke-width="2" opacity=".35"/>
        <g fill="#05090d">
          <circle cx="1150" cy="646" r="13"/>
          <path d="M1134 660 q16 -8 32 0 l6 82 h-44 Z"/>
          <rect x="1132" y="634" width="36" height="8"/>
        </g>
      </g>
      ${csGround()}
      ${csBoy(470, 1.35, { idle: true, stick: false })}
      ${csSnow()}
      <g fill="#c3453a" opacity=".55">
        <circle cx="800" cy="486" r="3"/>
      </g>
      <g fill="#9fd9e8" opacity=".05"><ellipse cx="800" cy="806" rx="380" ry="36"/></g>`;
  }


  const CUTSCENES = {
    "to-lot": { caption: "THE LOT — BEFORE DAWN", ms: CS_MS.lot, art: csLot },
    "to-oldman": { caption: "THE OUTSKIRTS — FOOD DEPOT", ms: CS_MS.oldman, art: csOldman },
    "to-compound": { caption: "THE GOVERNMENT COMPOUND", ms: CS_MS.compound, art: csCompound },
    "to-hall": { caption: "INSIDE — HALL OF CHAMPIONS", ms: CS_MS.hall, art: csHall },
    "to-records": { caption: "THE RECORDS ROOM", ms: CS_MS.records, art: csRecords },
    "to-escape": { beats: [
      { caption: "THE DISCOVERY — TEN YEARS", ms: 4200, art: csDiscovery },
      { caption: "SIDE ENTRANCE — NIGHT", ms: 3400, art: csEscape }
    ]},
    "to-home": { caption: "NIGHTFALL — HOME", ms: CS_MS.home, art: csHome },
    "ending-cycle": { beats: [
      { caption: "THE STICK — LETTING GO", ms: 3900, art: csStick },
      { caption: "THE CYCLE", ms: 3600, art: csCycle },
      { caption: "THE CYCLE — ANOTHER MORNING", ms: 4600, art: csCycleOutcome }
    ]},
    "ending-chase": { beats: [
      { caption: "THE CHASE", ms: 3600, art: csChase },
      { caption: "THE CHASE — THE GATE CLOSES", ms: 4400, art: csChaseOutcome }
    ]},
    "ending-signal": { beats: [
      { caption: "THE ANNOUNCEMENT TOWER", ms: 4400, art: csSignal },
      { caption: "THE SIGNAL — THE CITY HEARS", ms: 5000, art: csSignalOutcome }
    ]},
    "ending-chosen": { beats: [
      { caption: "THE CHOSEN", ms: 4000, art: csChosen },
      { caption: "THE CHOSEN — THE REWARD", ms: 4600, art: csChosenOutcome }
    ]}
  };

  const SCENE_CUTSCENE = {
    "scene-lot": "to-lot",
    "scene-oldman": "to-oldman",
    "scene-compound": "to-compound",
    "scene-hall": "to-hall",
    "scene-records": "to-records",
    "scene-escape": "to-escape",
    "scene-home": "to-home"
  };

  let cutsceneSkip = null;
  const cutsceneTimers = [];

  function playCutscene(key, onSwap) {
    const info = CUTSCENES[key];
    const overlay = $("#cutscene");
    if (!info || !overlay || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onSwap();
      return;
    }

    const beats = info.beats || [{ caption: info.caption, ms: info.ms, art: info.art }];
    const total = beats.reduce((sum, beat) => sum + beat.ms, 0);
    const artEl = $("#cutsceneArt");
    const capEl = $("#cutsceneCaption");

    cutsceneTimers.forEach(clearTimeout);
    cutsceneTimers.length = 0;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      cutsceneSkip = null;
      cutsceneTimers.forEach(clearTimeout);
      cutsceneTimers.length = 0;
      onSwap();
      overlay.classList.remove("is-beat");
      overlay.classList.remove("is-visible");
      overlay.classList.add("is-leaving");
      cutsceneTimers.push(setTimeout(() => {
        overlay.hidden = true;
        overlay.classList.remove("is-leaving");
      }, 380));
    };

    const showBeat = (i) => {
      artEl.style.animation = "none";
      artEl.innerHTML = beats[i].art();
      capEl.textContent = beats[i].caption;
      void artEl.getBoundingClientRect();
      artEl.style.animation = "";
    };

    showBeat(0);
    overlay.classList.remove("is-beat");
    overlay.hidden = false;
    overlay.classList.remove("is-leaving");
    void overlay.offsetWidth;
    overlay.classList.add("is-visible");
    cutsceneSkip = finish;
    sfx.whoosh();

    let elapsed = 0;
    for (let i = 1; i < beats.length; i++) {
      elapsed += beats[i - 1].ms;
      const fadeAt = Math.max(0, elapsed - 150);
      cutsceneTimers.push(setTimeout(() => {
        overlay.classList.add("is-beat");
        cutsceneTimers.push(setTimeout(() => {
          showBeat(i);
          overlay.classList.remove("is-beat");
          sfx.page();
        }, 170));
      }, fadeAt));
    }
    cutsceneTimers.push(setTimeout(finish, total));
  }

  /* ---------------- dialogue scene ---------------- */

  const TALK_NAMES = {
    boy: "THE BOY",
    oldman: "THE OLD WINNER",
    friend: "MY FRIEND",
    official: "THE OFFICIAL"
  };

  const talkEl = $("#talk");
  const talkName = $("#talkName");
  const talkText = $("#talkText");
  const talkReplies = $("#talkReplies");
  const talkNext = $("#talkNext");
  const talkBoy = $("#talkBoy");
  const talkOther = $("#talkOther");
  const talkProp = $("#talkProp");

  let talkLines = [];
  let talkIdx = 0;
  let talkOnDone = null;
  let talkBusy = false;
  let talkActive = false;
  let talkCloseTimer = null;

  function setTalkSpeaker(who) {
    talkEl.dataset.who = who;
    talkBoy.classList.toggle("is-speaking", who === "boy");
    talkOther.classList.toggle("is-speaking", who !== "boy");
    talkName.textContent = TALK_NAMES[who] || "";
  }

  function setTalkProp(name) {
    if (!talkProp) return;
    if (!name) {
      talkProp.classList.remove("is-shown");
      talkProp.hidden = true;
      return;
    }
    if (!talkProp.hidden && talkProp.dataset.prop === name) return;
    talkProp.classList.remove("is-shown");
    talkProp.hidden = false;
    talkProp.dataset.prop = name;
    void talkProp.offsetWidth;
    talkProp.classList.add("is-shown");
  }

  function renderTalkLine() {
    const line = talkLines[talkIdx];
    setTalkSpeaker(line.who);
    if ("prop" in line) setTalkProp(line.prop || null);
    talkText.textContent = line.text;
    talkText.classList.remove("is-in");
    void talkText.offsetWidth;
    talkText.classList.add("is-in");
    talkReplies.hidden = true;
    talkReplies.innerHTML = "";
    talkNext.hidden = false;
    talkBusy = false;
  }

  function playTalk(lines, done) {
    clearTimeout(talkCloseTimer);
    talkActive = true;
    setTalkProp(null);
    talkEl.hidden = false;
    talkEl.dataset.who = lines[0].who;
    const present = lines.find(l => l.who !== "boy");
    if (present) talkEl.dataset.other = present.who;
    void talkEl.offsetWidth;
    talkEl.classList.add("is-open");
    document.body.classList.add("talk-open");
    talkLines = lines.slice();
    talkIdx = 0;
    talkOnDone = done || null;
    renderTalkLine();
  }

  function closeTalk(cb) {
    talkActive = false;
    talkBusy = false;
    setTalkProp(null);
    talkEl.classList.remove("is-open");
    document.body.classList.remove("talk-open");
    clearTimeout(talkCloseTimer);
    talkCloseTimer = setTimeout(() => {
      talkEl.hidden = true;
      talkLines = [];
      if (typeof cb === "function") cb();
    }, 340);
  }

  function hideTalkNow() {
    clearTimeout(talkCloseTimer);
    talkActive = false;
    talkBusy = false;
    talkLines = [];
    talkOnDone = null;
    setTalkProp(null);
    talkEl.classList.remove("is-open");
    talkEl.hidden = true;
    document.body.classList.remove("talk-open");
  }

  function advanceTalk() {
    if (!talkActive || talkBusy) return;
    talkIdx++;
    if (talkIdx >= talkLines.length) {
      const done = talkOnDone;
      talkOnDone = null;
      if (done) done();
      else closeTalk();
      return;
    }
    sfx.page();
    renderTalkLine();
  }

  function talkChoices(options) {
    talkBusy = true;
    talkNext.hidden = true;
    talkReplies.hidden = false;
    talkReplies.innerHTML = "";
    options.forEach(opt => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn--choice talk-reply";
      const label = document.createElement("span");
      label.textContent = opt.label;
      const arrow = document.createElement("span");
      arrow.className = "arrow";
      arrow.textContent = "›";
      b.append(label, arrow);
      if (opt.disabled) {
        b.disabled = true;
        if (opt.why) b.title = opt.why;
      }
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        if (opt.disabled) return;
        talkReplies.hidden = true;
        talkReplies.innerHTML = "";
        talkBusy = false;
        sfx.page();
        opt.run();
      });
      talkReplies.appendChild(b);
    });
    const hinted = options.find(o => o.disabled && o.why);
    if (hinted) {
      const hint = document.createElement("p");
      hint.className = "hint talk-hint";
      hint.textContent = hinted.why;
      talkReplies.appendChild(hint);
    }
  }

  talkEl.addEventListener("click", (e) => {
    if (e.target.closest("button")) return;
    advanceTalk();
  });

  document.addEventListener("keydown", (e) => {
    if (!talkActive) return;
    if (e.key === "Enter" || e.key === " " || e.key.toLowerCase() === "e") {
      if (document.activeElement && document.activeElement.tagName === "BUTTON") return;
      e.preventDefault();
      advanceTalk();
    }
  });

  /* ---------------- depth parallax ---------------- */

  (() => {
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const root = document.documentElement;

    const setDepth = (x, y) => {
      if (motionQuery.matches) { x = 0; y = 0; }
      root.style.setProperty("--px", x.toFixed(3));
      root.style.setProperty("--py", y.toFixed(3));
    };

    window.addEventListener("pointermove", (e) => {
      setDepth((e.clientX / window.innerWidth - 0.5) * 2, (e.clientY / window.innerHeight - 0.5) * 2);
    }, { passive: true });

    window.addEventListener("pointerout", (e) => {
      if (!e.relatedTarget) setDepth(0, 0);
    });
  })();

  $("#cutscene").addEventListener("click", () => {
    if (cutsceneSkip) cutsceneSkip();
  });

  function go(id, opts = {}) {
    const cut = SCENE_CUTSCENE[id];
    if (cut && !opts.noCutscene && state.currentScene !== id) {
      playCutscene(cut, () => go(id, { noCutscene: true }));
      return;
    }
    stopShotLoop();
    stopGuard();
    hideAnnounce();
    closeDoc();

    $$(".scene").forEach(s => s.classList.remove("is-active"));
    const target = document.getElementById(id);
    if (!target) return;
    target.classList.add("is-active");

    const meta = SCENE_META[id] || { label: "", mood: "exterior" };
    $("#chapterLabel").textContent = meta.label;
    document.body.dataset.mood = meta.mood;
    document.body.dataset.scene = id;
    state.currentScene = id;

    window.scrollTo(0, 0);

    if (id === "scene-lot" && !state.lotDone) startShotLoop();
    if (id === "scene-compound" && !state.guardDone) startGuard();
    if (id === "scene-home") {
      enterHome();
      announce("YOUR FUTURE BEGINS WITH VICTORY.", 700);
    }

    const h = target.querySelector("h1, h2");
    if (h) {
      h.setAttribute("tabindex", "-1");
      try { h.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    }
  }

  $$("[data-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.action;
      if (action === "go") go(btn.dataset.target);
      if (action === "ending") ending(btn.dataset.ending);
    });
  });

  $("#startBtn").addEventListener("click", () => {
    initAudio();
    go("scene-lot");
  });

  /* ---------------- chapter 01 — shooting ---------------- */

  const powerMarker = $("#powerMarker");
  const shotBtn = $("#shotBtn");
  const shotStatus = $("#shotStatus");
  const shotCount = $("#shotCount");
  const goalLights = $$(".goal-light");
  const shotCine = $("#shotCine");
  const shotCineCaption = $("#shotCineCaption");
  const reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  let shotStart = 0;
  let shotBusy = false;
  let shotCineTimers = [];

  function startShotLoop() {
    stopShotLoop();
    shotStart = performance.now();
    const tick = (now) => {
      const p = 50 - 50 * Math.cos(((now - shotStart) / 2200) * Math.PI * 2);
      state.currentShotPos = p;
      powerMarker.style.left = p + "%";
      state.shotRAF = requestAnimationFrame(tick);
    };
    state.shotRAF = requestAnimationFrame(tick);
  }

  function stopShotLoop() {
    if (state.shotRAF) cancelAnimationFrame(state.shotRAF);
    state.shotRAF = null;
  }

  function finishLot() {
    if (state.lotDone) return;
    state.lotDone = true;
    stopShotLoop();
    shotBtn.disabled = true;
    powerMarker.style.left = "69%";
    goalLights.forEach(l => l.classList.add("on"));
    shotCount.textContent = "1 / 1";
    shotStatus.textContent = "One clean shot. The arena lights flicker in the distance.";
    shotStatus.classList.add("is-good");
    skipBtn.hidden = true;
    $("#lotEnding").hidden = false;
    sfx.chime();
    announce("ONE GAME. ONE CHAMPION. A LIFETIME OF REWARD.", 500);
    $("#lotEnding").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function clearShotCineTimers() {
    shotCineTimers.forEach(clearTimeout);
    shotCineTimers = [];
  }

  function resetShotCine() {
    clearShotCineTimers();
    shotBusy = false;
    if (!shotCine) return;
    shotCine.hidden = true;
    shotCine.classList.remove("run", "hit", "miss", "is-leaving");
    shotCineCaption.textContent = "";
    shotCineCaption.className = "shot-cine-caption";
  }

  function playShotMotion(hit, onDone) {
    shotBusy = true;
    shotBtn.disabled = true;
    clearShotCineTimers();
    shotCine.hidden = false;
    shotCine.classList.remove("run", "hit", "miss", "is-leaving");
    shotCineCaption.textContent = "THE SHOT";
    shotCineCaption.className = "shot-cine-caption";
    void shotCine.offsetWidth;
    shotCine.classList.add("run");
    shotCine.classList.add(hit ? "hit" : "miss");
    sfx.whoosh();

    shotCineTimers.push(setTimeout(() => sfx.clack(), 370));
    shotCineTimers.push(setTimeout(() => {
      if (hit) sfx.hit(); else sfx.miss();
      shotCineCaption.textContent = hit ? "TARGET HIT" : "WIDE";
      shotCineCaption.classList.add(hit ? "is-hit" : "is-miss");
    }, hit ? 790 : 930));
    shotCineTimers.push(setTimeout(() => shotCine.classList.add("is-leaving"), 1220));
    shotCineTimers.push(setTimeout(() => {
      shotCine.hidden = true;
      shotCine.classList.remove("run", "hit", "miss", "is-leaving");
      shotCineCaption.textContent = "";
      shotCineCaption.className = "shot-cine-caption";
      shotBusy = false;
      onDone();
    }, 1500));
  }

  function resolveShot(hit) {
    if (hit) {
      state.shots = 1;
      goalLights[0]?.classList.add("on");
      shotCount.textContent = "1 / 1";
      shotStatus.classList.remove("is-bad");
      shotStatus.classList.add("is-good");
      shotStatus.textContent = "The puck hits the target. The post rattles.";
      finishLot();
    } else {
      state.attempts++;
      shotStatus.classList.add("is-bad");
      shotStatus.classList.remove("is-good");
      const lines = [
        "Wide. I pull the puck back again.",
        "The puck rings off the post. I do not stop.",
        "The blade catches a crack in the ice.",
        "My gloves are split. I adjust the tape and try again."
      ];
      shotStatus.textContent = lines[(state.attempts - 1) % lines.length];
      if (state.attempts >= 4) {
        state.hitMin = 56;
        state.hitMax = 80;
        $(".power-zone").style.left = "56%";
        $(".power-zone").style.width = "24%";
      }
      shotBtn.disabled = false;
      if (state.currentScene === "scene-lot" && !state.lotDone) startShotLoop();
    }
  }

  function takeShot() {
    if (state.lotDone || shotBusy) return;
    const p = state.currentShotPos;
    const hit = p >= state.hitMin && p <= state.hitMax;
    stopShotLoop();
    if (!shotCine || reduceMotionQuery.matches) {
      if (hit) sfx.hit(); else sfx.miss();
      resolveShot(hit);
      return;
    }
    playShotMotion(hit, () => resolveShot(hit));
  }

  shotBtn.addEventListener("click", takeShot);
  $("#powerTrack").addEventListener("click", takeShot);

  const skipBtn = document.createElement("button");
  skipBtn.type = "button";
  skipBtn.className = "link-btn";
  skipBtn.textContent = "Skip practice →";
  $("#shotPanel").after(skipBtn);
  skipBtn.addEventListener("click", () => {
    state.shots = 1;
    finishLot();
  });

  /* ---------------- chapter 02 — old man ---------------- */

  $("#oldmanTalkBtn").addEventListener("click", () => {
    const btn = $("#oldmanTalkBtn");
    if (btn.disabled) return;
    btn.disabled = true;
    playTalk([
      { who: "boy", text: "You're the champion from the seventeenth tournament?" },
      { who: "oldman", text: "That's what they used to call me.", prop: "medal" },
      { who: "boy", text: "I thought winners lived in the city. In those massive houses." },
      { who: "oldman", text: "That's what they want you to think." },
      { who: "oldman", text: "There are no houses. No cars. No lifetime of food. They give you money — enough to keep you comfortable for ten years or so. In return, you promise never to speak about what really happens." },
      { who: "boy", text: "That's impossible. The government wouldn't lie about something like that." },
      { who: "oldman", text: "Then why do you think I'm here?" }
    ], () => closeTalk(() => {
      $("#oldmanTalkBlock").hidden = true;
      $("#oldmanTruth").hidden = false;
      $("#oldmanTruth").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }));
  });

  $("#oldmanNextBtn").addEventListener("click", () => go("scene-compound"));

  /* ---------------- chapter 03 — guard ---------------- */

  function stopGuard() {
    state.guardTimers.forEach(t => clearTimeout(t));
    state.guardTimers = [];
  }

  function startGuard() {
    stopGuard();
    const guard = $("#guard");
    const guardState = $("#guardState");
    const guardStatus = $("#guardStatus");
    guard.style.left = "0%";
    guard.classList.remove("watching");
    guardStatus.classList.remove("is-bad", "is-good");
    guardStatus.textContent = "Wait for the patrol to turn away.";

    const later = (fn, ms) => {
      state.guardTimers.push(setTimeout(fn, ms));
    };

    const walkToDoor = () => {
      if (state.guardDone) return;
      guard.classList.add("watching");
      guard.style.left = "calc(100% - 18px)";
      guardState.textContent = "PATROL WATCHING";
      guardState.style.color = "#e09082";
      later(() => {
        if (state.guardDone) return;
        guard.classList.remove("watching");
        guard.style.left = "0%";
        guardState.textContent = "LOOKING AWAY";
        guardState.style.color = "#9fd9b0";
        later(() => {
          if (state.guardDone) return;
          walkToDoor();
        }, 1750);
      }, 2200);
    };

    later(walkToDoor, 1400);
  }

  $("#slipBtn").addEventListener("click", () => {
    if (state.guardDone) return;
    const guard = $("#guard");
    const guardStatus = $("#guardStatus");
    if (guard.classList.contains("watching")) {
      sfx.caught();
      guardStatus.textContent = "The patrol turns its head. I freeze behind a bin.";
      guardStatus.classList.remove("is-good");
      guardStatus.classList.add("is-bad");
      $(".guard-strip").classList.remove("flash");
      void $(".guard-strip").offsetWidth;
      $(".guard-strip").classList.add("flash");
    } else {
      state.guardDone = true;
      stopGuard();
      sfx.chime();
      guardStatus.textContent = "Entrance clear.";
      guardStatus.classList.add("is-good");
      guardStatus.classList.remove("is-bad");
      $("#guardPanel").hidden = true;
      $("#compoundNext").hidden = false;
      $("#compoundNext").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  });

  /* ---------------- chapter 04 — photo ---------------- */

  $("#oldPhoto").addEventListener("click", function () {
    if (this.dataset.done) return;
    this.dataset.done = "1";
    this.classList.add("is-read");
    $("#photoTruth").hidden = false;
    $(".photo-hint").textContent = "REWARD PERIOD EXPIRED";
    sfx.stamp();
    $("#photoTruth").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  /* ---------------- chapter 05 — documents ---------------- */

  const DOCS = {
    ticket: {
      num: "F-01",
      name: "GATE LEDGER",
      header: "MOSQUITO BOWL AUTHORITY",
      flag: "INTERNAL — GATE OPERATIONS",
      title: "GATE LEDGER · YEAR 34",
      sub: "All figures in credits. Not for public distribution.",
      body: `
        <p>Attendance is recorded at the gate and never released. The Bowl holds sixty-one thousand. The final held all of them.</p>
        <table class="doc-table">
          <tr><th>ITEM</th><th class="right">AMOUNT</th></tr>
          <tr><td>Ticket revenue</td><td class="right">12,200,000</td></tr>
          <tr><td>Concession revenue</td><td class="right">3,800,000</td></tr>
          <tr><td>Broadcast fees</td><td class="right">2,100,000</td></tr>
          <tr><td>Champion prize fund (allocated)</td><td class="right">240,000</td></tr>
        </table>
        <p>Note: all seats sold before the final. The result is never the product.</p>`,
      hint: "Not a reward agreement. But the numbers are interesting."
    },
    maintenance: {
      num: "F-02",
      name: "MAINTENANCE INVOICE",
      header: "ARENA SERVICES",
      flag: "WORKS ORDER — CLOSED",
      title: "QUARTERLY MAINTENANCE INVOICE",
      sub: "Facility: Mosquito Bowl. Cycle: Q4.",
      body: `
        <table class="doc-table">
          <tr><th>SERVICE</th><th class="right">QUANTITY</th></tr>
          <tr><td>Ice resurfacing</td><td class="right">4,112 sessions</td></tr>
          <tr><td>Skate blade sharpening</td><td class="right">1,204 pairs</td></tr>
          <tr><td>Trophy polish</td><td class="right">Monthly</td></tr>
          <tr><td>Champion banner replacement</td><td class="right">2 (weather damage)</td></tr>
        </table>
        <p>Note: trophy polished monthly. No entry for repairs to the champions' housing.</p>`,
      hint: "Someone polishes the trophy every month. No one repairs the champions."
    },
    merchandise: {
      num: "F-03",
      name: "LIKENESS LICENSE",
      header: "OFFICE OF CHAMPION AFFAIRS",
      flag: "EXHIBIT B — STANDARD TERMS",
      title: "CHAMPION LIKENESS LICENSE",
      sub: "Parties: the Authority and the Champion.",
      body: `
        <p>4.1 The Champion grants the Authority perpetual, irrevocable use of name, image, voice, and victory record, in any medium, in perpetuity.</p>
        <p>4.2 Royalty to the Champion: 2% of net licensed merchandise, payable during the reward period only.</p>
        <p>4.3 Upon expiration of the reward period, all use of the Champion's name and image reverts to the Authority.</p>`,
      hint: "The champion's face belongs to the government. Even after he does."
    },
    personnel: {
      num: "F-04",
      name: "PERSONNEL FILE",
      header: "AUTHORITY PERSONNEL",
      flag: "RESTRICTED — NIGHT SHIFT",
      title: "NIGHT MAINTENANCE ROSTER",
      sub: "Shift: 02:00–06:00. Ice crew.",
      body: `
        <table class="doc-table">
          <tr><th>NAME</th><th class="right">ASSIGNMENT</th></tr>
          <tr><td>E. VASQUEZ — 17TH CHAMPION</td><td class="right">Night ice crew</td></tr>
          <tr><td>Status</td><td class="right">Active</td></tr>
          <tr><td>Wage</td><td class="right">14 credits/hour</td></tr>
          <tr><td>Housing</td><td class="right">None</td></tr>
        </table>
        <p>Note: former champions are encouraged to remain useful to the Bowl.</p>`,
      hint: "He cleans the ice he once skated on."
    },
    agreement: {
      num: "F-05",
      name: "REWARD AGREEMENT",
      header: "OFFICE OF CHAMPION AFFAIRS",
      flag: "TIER 3 — SILENCE-CONDITIONED",
      title: "CONFIDENTIAL: TOURNAMENT WINNER REWARD AGREEMENTS",
      sub: "Champion: [REDACTED] · Victory: Seventeenth Annual Tournament",
      body: `
        <p><strong>WINNER BENEFITS</strong></p>
        <ul class="doc-list">
          <li>Championship recognition.</li>
          <li>Temporary financial compensation.</li>
          <li>Access to selected government amenities.</li>
          <li>Limited financial assistance.</li>
        </ul>
        <p><strong>PAYMENT AGREEMENT</strong></p>
        <ul class="doc-list">
          <li>Financial compensation lasts approximately ten years.</li>
          <li>Payments are conditional on confidentiality.</li>
          <li>Winners must not publicly disclose the actual reward arrangements.</li>
          <li>Compensation ends after the agreed period.</li>
        </ul>
        <p><strong>GOVERNMENT POLICY</strong></p>
        <ul class="doc-list">
          <li>No permanent housing entitlement.</li>
          <li>No permanent vehicle entitlement.</li>
          <li>No lifetime supply of food.</li>
        </ul>
        <p class="doc-clause">9.3 SILENCE. The Champion shall make no public statement regarding the nature, duration, or value of the reward.</p>
        <p>Signed: E. Vasquez</p>
        <div class="doc-highlight">TEN YEARS.</div>
        <div class="doc-stamp">SILENCE-CONDITIONED</div>`,
      hint: "The word “lifetime” appears eleven times in this document. It is defined once: ten years."
    }
  };

  const FOLDER_KEYS = ["ticket", "maintenance", "merchandise", "personnel", "agreement"];

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function renderFolders() {
    const grid = $("#folderGrid");
    grid.innerHTML = "";
    state.folderOrder.forEach(key => {
      const doc = DOCS[key];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "folder";
      btn.dataset.doc = key;
      btn.innerHTML = `<span class="fnum">${doc.num}</span><span class="fname">${doc.name}</span><span class="stamp" aria-hidden="true">READ</span>`;
      btn.addEventListener("click", () => openDoc(key, btn));
      grid.appendChild(btn);
    });
  }

  function updateDocCount() {
    $("#docCount").textContent = `${state.openedDocs.size} / 5 READ`;
  }

  function openDoc(key, btn) {
    const doc = DOCS[key];
    state.lastFolderBtn = btn;
    const firstRead = !state.openedDocs.has(key);
    state.openedDocs.add(key);

    btn.classList.add("read");
    if (key === "agreement") btn.classList.add("found");
    btn.querySelector(".stamp").textContent = key === "agreement" ? "FOUND" : "READ";
    updateDocCount();

    $("#docContent").innerHTML = `
      <div class="doc-head"><span>${doc.header}</span><span>FILE ${doc.num}</span></div>
      <div class="doc-flag">${doc.flag}</div>
      <h3 class="doc-title" id="docTitle">${doc.title}</h3>
      <p class="doc-sub">${doc.sub}</p>
      <div class="doc-body">${doc.body}</div>
      <p class="doc-hint">${key === "agreement" ? doc.hint : doc.hint + " This is not a reward agreement."}</p>
    `;

    const actions = $("#docActions");
    actions.innerHTML = "";

    if (key === "agreement") {
      const pocket = document.createElement("button");
      pocket.className = "btn btn--primary";
      pocket.textContent = state.evidence ? "PAGE POCKETED" : "POCKET THE PAGE";
      pocket.disabled = state.evidence;
      pocket.addEventListener("click", () => {
        state.evidence = true;
        $("#evidenceChip").hidden = false;
        pocket.textContent = "PAGE POCKETED";
        pocket.disabled = true;
        sfx.stamp();
        $("#cabinetHint").textContent = "The page is folded inside my glove. Leave before someone notices.";
        $("#cabinetHint").classList.add("is-good");
        close.focus();
      });
      actions.appendChild(pocket);
    }

    const close = document.createElement("button");
    close.className = "btn";
    close.textContent = "CLOSE FOLDER";
    close.addEventListener("click", closeDoc);
    actions.appendChild(close);

    $("#docModal").hidden = false;
    document.body.style.overflow = "hidden";
    sfx.page();

    if (key === "agreement") {
      sfx.stamp();
      $("#cabinetHint").textContent = "Agreement found. Read it, then get out.";
      $("#cabinetHint").classList.add("is-good");
      if (firstRead) state.foundAgreement = true;
    } else {
      $("#cabinetHint").textContent = doc.hint;
      $("#cabinetHint").classList.remove("is-good");
    }

    close.focus();
  }

  function closeDoc() {
    const modal = $("#docModal");
    if (modal.hidden) return;
    modal.hidden = true;
    document.body.style.overflow = "";

    if (state.foundAgreement) revealTruth();
    if (state.lastFolderBtn) {
      try { state.lastFolderBtn.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    }
  }

  function revealTruth() {
    if (state.truthShown) return;
    state.truthShown = true;
    const panel = $("#truthPanel");
    panel.hidden = false;
    $("#leaveRoomBtn").disabled = false;
    $("#cabinetHint").textContent = state.evidence
      ? "The page is folded inside my glove. Leave before someone notices."
      : "The agreement is in the drawer. Nobody knows I've seen it.";
    $("#cabinetHint").classList.add("is-good");
    sfx.reveal();
    setTimeout(() => {
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 150);
  }

  $("#leaveRoomBtn").addEventListener("click", () => {
    sfx.page();
    go("scene-escape");
  });

  /* ---------------- chapter 06 — escape ---------------- */

  $("#officialTalkBtn").addEventListener("click", () => {
    const btn = $("#officialTalkBtn");
    if (btn.disabled) return;
    btn.disabled = true;
    playTalk([
      { who: "official", text: "You're not on the visitor log." },
      { who: "boy", text: "I was just leaving." },
      { who: "official", text: "The Authority runs a prospect program. Meals. New skates. A bed inside the walls. Skip the qualifiers.", prop: "card" }
    ], () => closeTalk(() => {
      $("#officialTalkBlock").hidden = true;
      $("#officialCardLine").hidden = false;
      $("#offerCard").hidden = false;
      $("#escapingChoices").hidden = false;
      $("#escapingChoices").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }));
  });

  $("#runBtn").addEventListener("click", () => {
    $("#escapingChoices").hidden = true;
    $("#offerCard").hidden = true;
    $("#escapeRun").hidden = true;
    $("#escapeAfter").hidden = false;
    $("#escapeAfter").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  /* ---------------- chapter 07 — home ---------------- */

  const homeStory = $("#homeStory");
  const homeChoices = $("#homeChoices");

  function say(lines) {
    lines.forEach(text => {
      const p = document.createElement("p");
      p.className = "line";
      p.textContent = text;
      homeStory.appendChild(p);
      kineticLine(p);
    });
  }

  function ask(options) {
    homeChoices.innerHTML = "";
    options.forEach(opt => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn--choice";
      const label = document.createElement("span");
      label.textContent = opt.label;
      const arrow = document.createElement("span");
      arrow.className = "arrow";
      arrow.textContent = "›";
      b.append(label, arrow);
      if (opt.disabled) {
        b.disabled = true;
        if (opt.why) b.title = opt.why;
      }
      if (opt.onClick) b.addEventListener("click", opt.onClick);
      homeChoices.appendChild(b);
    });
    if (options.some(o => o.disabled && o.why)) {
      const hint = document.createElement("p");
      hint.className = "hint";
      hint.textContent = options.find(o => o.disabled && o.why).why;
      homeChoices.appendChild(hint);
    }
  }

  let finalNarrated = false;

  function finalChoices() {
    if (!finalNarrated) {
      finalNarrated = true;
      say([
        "At the end of the road, a black car idled with its lights off. The official from the compound watched me through the glass, holding a card with my name already printed on it.",
        "The offer was still open. It is always open."
      ]);
    }
    ask([
      { label: "Let him go.", onClick: () => ending("cycle") },
      { label: "Chase him.", onClick: () => ending("chase") },
      {
        label: "Run to the announcement tower.",
        disabled: !state.evidence,
        why: "I have no proof to broadcast — only a story an old man told me.",
        onClick: () => ending("signal")
      },
      { label: "Take the deal.", onClick: () => ending("chosen") }
    ]);
  }

  function enterHome() {
    if (state.homeRendered) return;
    state.homeRendered = true;
    say([
      "By the time I returned, my friend was waiting outside the shack, carrying his hockey stick.",
      "My friend's eyes were fixed on the arena, just as mine had been that morning."
    ]);
    friendDialogue();
  }

  function friendDialogue() {
    playTalk([
      { who: "friend", text: "The tournament's soon. Imagine winning. Imagine never having to live here again." }
    ], () => {
      talkChoices([
        { label: "“Don't go.”", run: friendDontGo },
        { label: "Say nothing.", run: friendSilent },
        {
          label: "Show him the page.",
          disabled: !state.evidence,
          why: "I have nothing to show him — only a story an old man told me.",
          run: friendShowPage
        }
      ]);
    });
  }

  function friendDontGo() {
    playTalk([
      { who: "friend", text: "What are you talking about? This is what we've been training for." }
    ], () => {
      talkChoices([
        { label: "“They're lying. I saw the records.”", run: friendInsist },
        { label: "Grab his shoulder.", run: friendReach }
      ]);
    });
  }

  function friendInsist() {
    playTalk([
      { who: "friend", text: "You're just scared. You've been training your whole life for this." },
      { who: "friend", text: "Soon, I'll be holding that cup. You'll see." }
    ], () => closeTalk(() => {
      say(["My friend tightened his grip on the stick and turned toward the arena."]);
      finalChoices();
    }));
  }

  function friendReach() {
    playTalk([
      { who: "boy", text: "Wait —" },
      { who: "friend", text: "Soon, I'll be holding that cup. You'll see." }
    ], () => closeTalk(() => {
      say(["I reached for his shoulder, but he stepped away. He turned and walked toward the arena."]);
      finalChoices();
    }));
  }

  function friendSilent() {
    playTalk([
      { who: "friend", text: "I'll save you a seat." }
    ], () => closeTalk(() => {
      say([
        "I said nothing. My friend smiled, turned, and walked toward the arena.",
        "The announcement followed him down the road."
      ]);
      finalChoices();
    }));
  }

  function friendShowPage() {
    playTalk([
      { who: "boy", text: "Read this.", prop: "paper" },
      { who: "friend", text: "Where did you get this?" },
      { who: "friend", text: "Then what do we do?" }
    ], () => closeTalk(() => {
      say(["My friend unfolded the page and read it twice. His grip on the stick loosened."]);
      ask([
        { label: "Go to the announcement tower.", onClick: () => ending("signal") },
        {
          label: "Tell him he has to stay home.",
          onClick: () => {
            say([
              "“If I stay home, who tells the next one?” my friend said.",
              "He tightened his grip on the stick. His eyes went back to the arena."
            ]);
            finalChoices();
          }
        },
        { label: "Say nothing more.", onClick: () => ending("cycle") }
      ]);
    }));
  }

  /* ---------------- endings ---------------- */

  const ENDINGS = {
    cycle: {
      name: "The Cycle",
      title: "The Cycle",
      body: [
        "In the distance, the arena lights came on. My friend disappeared into the evening, and I remained outside the shack, listening to the announcement I had believed my whole life.",
        "“YOUR FUTURE BEGINS WITH VICTORY.” For the first time, the words meant nothing.",
        "I looked down at the hockey stick in my hands — the same stick that had represented my future, my escape, everything I believed I could become. I placed it against the wall.",
        "Soon my friend would enter the Bowl. The crowd would cheer. The trophy would shine. Another champion would be announced. And somewhere, ten years from now, another forgotten winner would be sitting beside a dump, waiting for someone to ask what happened."
      ],
      final: "And the cycle would begin again.",
      meta: "I chose silence. The Bowl does not need me to believe. It only needs me to keep playing."
    },
    chase: {
      name: "The Chase",
      title: "The Chase",
      body: [
        "I ran. Past the empty lots, past the posters, past the checkpoint where the officials rode their spotless vehicles. I caught my friend at the edge of the arena district.",
        "Guards stopped us both. We were not arrested. We were registered — names, ages, next year's draw. “Promising,” an official said, and smiled.",
        "That night, I hid the agreement page inside the lining of my glove. I would enter the tournament next year. Not for the reward. For the microphone they give every champion — and the ten seconds before they take it away."
      ],
      final: "The Bowl had never had a champion like that.",
      meta: "I chased him. Defiance is not victory — but it is a beginning."
    },
    signal: {
      name: "The Signal",
      title: "The Signal",
      body: [
        "The announcement tower stood behind the arena, its speakers bolted to the steel. The service ladder was chained; the chain was loose. I climbed. I read clause 9.3 into the city's own broadcast.",
        "“The Champion shall make no public statement regarding the nature, duration, or value of the reward.” Below me, the streets went quiet. A woman set down her groceries. Somewhere a child asked what it meant.",
        "The power cut four seconds later. Officials pulled me down. But for four seconds, the whole city heard the thing the announcements never say.",
        "That night, in the lines outside the food depot, people repeated my words instead of the government's. It was not a revolution. It was a beginning."
      ],
      final: "The Bowl had been heard.",
      meta: "I spoke. A system built on silence cannot survive being heard."
    },
    chosen: {
      name: "The Chosen",
      title: "The Chosen",
      body: [
        "I signed. New skates. Meals every day. A bed inside the walls, where the wind could not reach me. The qualifiers were a formality.",
        "I won the next tournament the way the Bowl likes its champions: fast, grateful, and quiet. The crowd chanted my name. The trophy was heavier than I expected.",
        "At the ceremony, an official handed me a pen and a single page. I recognized clause 9.3. I signed it anyway. The money was enough to keep me comfortable for ten years or so."
      ],
      final: "Ten years from now, a boy will find me beside the dump and ask what happened. What will I say?",
      meta: "I took the deal. The system does not need villains. It needs winners who stay quiet."
    }
  };
  const ENDING_ORDER = ["cycle", "chase", "signal", "chosen"];

  function loadFound() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_ENDINGS) || "[]");
      if (Array.isArray(raw)) raw.forEach(k => { if (ENDINGS[k]) state.foundEndings.add(k); });
    } catch (e) { /* noop */ }
  }

  function saveFound() {
    try {
      localStorage.setItem(STORE_ENDINGS, JSON.stringify([...state.foundEndings]));
    } catch (e) { /* noop */ }
  }

  function updateIntroMeta() {
    const meta = document.querySelector(".intro-meta");
    if (meta) {
      meta.textContent = `≈ 5 MINUTES · ${state.foundEndings.size}/4 ENDINGS FOUND · SOUND RECOMMENDED`;
    }
  }

  function renderTracker() {
    const wrap = $("#endingTracker");
    wrap.innerHTML = "";
    const label = document.createElement("span");
    label.className = "tracker-label";
    label.textContent = `ENDINGS DISCOVERED ${state.foundEndings.size} / 4`;
    wrap.appendChild(label);
    ENDING_ORDER.forEach(key => {
      const chip = document.createElement("span");
      chip.className = "tracker-chip" + (state.foundEndings.has(key) ? " found" : "");
      chip.textContent = ENDINGS[key].name;
      wrap.appendChild(chip);
    });
  }

  function ending(key) {
    const data = ENDINGS[key];
    if (!data) return;
    state.foundEndings.add(key);
    saveFound();
    updateIntroMeta();

    const section = $("#scene-ending");
    section.dataset.ending = key;
    const canon = key === "cycle";
    $("#endingEyebrow").textContent = `ENDING ${ENDING_ORDER.indexOf(key) + 1} OF 4 · ${canon ? "CANONICAL" : "ALTERNATE PATH"}`;
    $("#endingTitle").textContent = data.title;
    $("#endingTagline").hidden = !canon;

    const body = $("#endingBody");
    body.innerHTML = "";
    data.body.forEach(text => {
      const p = document.createElement("p");
      p.className = "line";
      p.textContent = text;
      body.appendChild(p);
    });
    kineticStory(body);

    $("#endingFinal").textContent = data.final;
    $("#endingMeta").textContent = data.meta;
    renderTracker();
    sfx.reveal();
    playCutscene("ending-" + key, () => go("scene-ending"));
  }

  /* ---------------- reset / restart ---------------- */

  function resetRun() {
    state.foundAgreement = false;
    state.truthShown = false;

    stopShotLoop();
    resetShotCine();
    stopGuard();
    closeDoc();
    hideAnnounce();
    clearTimeout(announceDelayTimer);
    clearTimeout(announceHideTimer);

    state.evidence = false;
    state.lotDone = false;
    state.guardDone = false;
    state.shots = 0;
    state.attempts = 0;
    finalNarrated = false;
    state.currentShotPos = 0;
    state.hitMin = 62;
    state.hitMax = 77;
    state.homeRendered = false;
    state.openedDocs = new Set();
    state.folderOrder = shuffle(FOLDER_KEYS);
    state.lastFolderBtn = null;

    $("#evidenceChip").hidden = true;

    $("#shotPanel").hidden = false;
    $("#shotBtn").disabled = false;
    goalLights.forEach(l => l.classList.remove("on"));
    shotCount.textContent = "0 / 1";
    shotStatus.textContent = "Time it right. One clean shot is enough.";
    shotStatus.classList.remove("is-bad", "is-good");
    $("#lotEnding").hidden = true;
    skipBtn.hidden = false;
    $(".power-zone").style.left = "62%";
    $(".power-zone").style.width = "15%";

    $("#oldmanTalkBlock").hidden = false;
    $("#oldmanTalkBtn").disabled = false;
    $("#oldmanTruth").hidden = true;

    $("#guardPanel").hidden = false;
    $("#compoundNext").hidden = true;
    $("#guard").style.left = "0%";
    $("#guard").classList.remove("watching");
    $("#guardState").textContent = "PATROL ACTIVE";
    $("#guardState").style.color = "";
    $("#guardStatus").textContent = "Wait for the patrol to turn away.";
    $("#guardStatus").classList.remove("is-bad", "is-good");
    $(".guard-strip").classList.remove("flash");

    $("#photoTruth").hidden = true;
    $("#oldPhoto").dataset.done = "";
    $("#oldPhoto").classList.remove("is-read");
    $(".photo-hint").textContent = "EXAMINE THE PHOTO";

    $("#truthPanel").hidden = true;
    $("#leaveRoomBtn").disabled = true;
    $("#docCount").textContent = "0 / 5 READ";
    $("#cabinetHint").textContent = "Choose a folder to open it.";
    $("#cabinetHint").classList.remove("is-good");
    renderFolders();

    $("#escapeRun").hidden = false;
    $("#escapingChoices").hidden = true;
    $("#offerCard").hidden = true;
    $("#escapeAfter").hidden = true;
    $("#officialTalkBlock").hidden = false;
    $("#officialTalkBtn").disabled = false;
    $("#officialCardLine").hidden = true;
    hideTalkNow();

    homeStory.innerHTML = "";
    homeChoices.innerHTML = "";

    $("#endingBody").innerHTML = "";
    $("#endingTracker").innerHTML = "";
    $("#scene-ending").dataset.ending = "";

    document.body.dataset.mood = "exterior";
    document.body.dataset.scene = "scene-intro";
    updateIntroMeta();
  }

  $("#restartBtn").addEventListener("click", () => {
    if (window.confirm("Restart from the beginning? Current progress will be lost.")) {
      resetRun();
      go("scene-intro");
    }
  });

  $("#replayBtn").addEventListener("click", () => {
    resetRun();
    go("scene-lot");
  });

  $("#titleBtn").addEventListener("click", () => {
    resetRun();
    go("scene-intro");
  });

  document.addEventListener("keydown", e => {
    const modal = $("#docModal");
    if (modal.hidden) return;
    if (e.key === "Escape") {
      closeDoc();
      return;
    }
    if (e.key === "Tab") {
      const focusables = $$("#docModal button:not([disabled])");
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  $$("[data-close-doc]").forEach(el => el.addEventListener("click", closeDoc));

  /* ---------------- kinetic story text ---------------- */

  function kineticLine(p, lineIndex = 0) {
    if (!p || p.dataset.kinetic) return;
    p.dataset.kinetic = "1";
    const story = p.closest(".story");
    if (story) story.classList.add("kinetic");
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(node => {
      const frag = document.createDocumentFragment();
      node.nodeValue.split(/(\s+)/).forEach(part => {
        if (!part) return;
        if (/^\s+$/.test(part)) {
          frag.appendChild(document.createTextNode(part));
          return;
        }
        const w = document.createElement("span");
        w.className = "wd";
        w.textContent = part;
        frag.appendChild(w);
      });
      node.parentNode.replaceChild(frag, node);
    });
    p.querySelectorAll(".wd").forEach((w, i) => {
      w.style.setProperty("--wd", (lineIndex * 0.09 + i * 0.022).toFixed(3) + "s");
    });
    const plain = p.textContent.replace(/\s+/g, " ").trim();
    if (plain.length <= 48 && !p.classList.contains("turn") && !p.closest(".ending-story")) {
      p.classList.add("beat");
    }
  }

  function kineticStory(root = document) {
    const stories = [];
    if (root.matches && root.matches(".story")) stories.push(root);
    $$(".story", root).forEach(s => stories.push(s));
    stories.forEach(story => {
      const lines = Array.from(story.children).filter(el => el.matches("p.line"));
      lines.forEach((p, i) => kineticLine(p, i));
    });
  }

  /* ---------------- boot ---------------- */

  loadFound();
  updateIntroMeta();
  kineticStory(document);
  state.folderOrder = shuffle(FOLDER_KEYS);
  renderFolders();
  updateDocCount();
})();
