(() => {
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  // HUD & Overlay elements
  const levelVal = document.getElementById('levelVal');
  const livesVal = document.getElementById('livesVal');
  const scoreVal = document.getElementById('scoreVal');
  const timerVal = document.getElementById('timerVal');
  const bestVal = document.getElementById('bestVal');
  const polarityBadge = document.getElementById('polarityBadge');
  const polarityArrows = document.getElementById('polarityArrows');
  const polarityText = document.getElementById('polarityText');
  const flipCountdown = document.getElementById('flipCountdown');
  const timerFill = document.getElementById('timerFill');
  const flipWarning = document.getElementById('flipWarning');
  const muteBtn = document.getElementById('muteBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const hudStartBtn = document.getElementById('hudStartBtn');
  const hudRestartBtn = document.getElementById('hudRestartBtn');

  const startOverlay = document.getElementById('startOverlay');
  const pauseOverlay = document.getElementById('pauseOverlay');
  const victoryOverlay = document.getElementById('victoryOverlay');
  const victoryScoreEl = document.getElementById('victoryScore');
  const victoryBestEl = document.getElementById('victoryBest');
  const continueBtn = document.getElementById('continueBtn');
  const victoryRestartBtn = document.getElementById('victoryRestartBtn');
  const gameOverOverlay = document.getElementById('gameOverOverlay');
  const deathReasonEl = document.getElementById('deathReason');
  const finalScoreEl = document.getElementById('finalScore');
  const finalBestEl = document.getElementById('finalBest');

  const startBtn = document.getElementById('startBtn');
  const tutorialBtn = document.getElementById('tutorialBtn');
  const resumeBtn = document.getElementById('resumeBtn');
  const restartBtn = document.getElementById('restartBtn');

  const W = canvas.width;
  const H = canvas.height;
  const BEST_KEY = 'flip_run_best_v1';

  // --- Audio (Web Audio API, zero external assets) ---
  let audioCtx = null;
  let muted = false;
  let musicTimer = null;
  let musicStep = 0;

  const BASS_NOTES = [110, 110, 130.81, 146.83, 110, 110, 164.81, 146.83];

  function startMusic() {
    if (musicTimer || !audioCtx) return;
    musicTimer = setInterval(() => {
      if (muted || state !== 'playing' || !audioCtx) return;
      const freq = BASS_NOTES[musicStep % BASS_NOTES.length];
      playTone(reversed ? freq * 1.12 : freq, 0.16, 'triangle', 0.045);
      if (musicStep % 2 === 0) {
        playTone(freq * 2, 0.09, 'sine', 0.025);
      }
      musicStep++;
    }, 220);
  }

  function stopMusic() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
  }

  function ensureAudio() {
    if (!audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) audioCtx = new AudioContext();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
  }

  function playTone(freq, duration, type = 'sine', gainVal = 0.12, slideTo = null) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  const sfx = {
    jump: () => playTone(320, 0.14, 'triangle', 0.14, 580),
    doubleJump: () => playTone(440, 0.14, 'sine', 0.14, 780),
    bounce: () => playTone(260, 0.22, 'triangle', 0.18, 860),
    orb: () => playTone(680, 0.12, 'sine', 0.12, 1020),
    warn: () => playTone(520, 0.07, 'square', 0.05),
    flip: (toReversed) =>
      playTone(toReversed ? 540 : 280, 0.24, 'sawtooth', 0.1, toReversed ? 220 : 560),
    levelUp: () => playTone(520, 0.32, 'triangle', 0.15, 1040),
    die: () => playTone(220, 0.35, 'sawtooth', 0.15, 55),
  };

  // --- Input ---
  const keys = new Set();
  let jumpPressedThisFrame = false;

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (!keys.has(e.code)) {
      if (e.code === 'Space' || e.code === 'KeyW' || e.code === 'ArrowUp') {
        jumpPressedThisFrame = true;
      }
      if (e.code === 'KeyP' && (state === 'playing' || state === 'paused')) {
        togglePause();
      }
      if (e.code === 'KeyM') {
        toggleMute();
      }
      if (e.code === 'KeyR' && (state === 'gameover' || state === 'victory')) {
        startGame(tutorialMode);
      }
      if (e.code === 'Enter' && state === 'start') {
        startGame();
      }
    }
    keys.add(e.code);
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  // --- Game State ---
  let state = 'start'; // 'start' | 'playing' | 'paused' | 'gameover'
  let tutorialMode = false;
  let tutorialFlips = 0;
  let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);
  bestVal.textContent = bestScore;

  const BASE_FLIP_INTERVAL = 4.2; // shorter base interval between polarity flips
  const MIN_FLIP_INTERVAL = 1.8;  // fastest flip interval at high levels
  const WARN_WINDOW = 1.2;        // warning seconds before flip

  function getFlipInterval() {
    const base = Math.max(MIN_FLIP_INTERVAL, BASE_FLIP_INTERVAL - (level - 1) * 0.45);
    // Add slight unpredictability (-0.35s to +0.35s) on level 2+
    const jitter = level >= 2 ? (Math.random() - 0.5) * 0.7 : 0;
    return Math.max(MIN_FLIP_INTERVAL, base + jitter);
  }

  let reversed = false;
  let flipTimer = BASE_FLIP_INTERVAL;
  let warnTickAccum = 0;
  let flashAlpha = 0;
  let shakeTime = 0;
  let flipEffect = null; // { x, y, r, alpha, text, color }
  let levelTransition = null; // { text, alpha }

  let scrollSpeed = 230; // px/sec, scales up gently
  let distance = 0;
  let bonusScore = 0;
  let elapsedTime = 0;
  let level = 1;
  let lives = 3;
  let invulnTimer = 0;
  let lastTime = 0;

  const player = {
    x: 200,
    y: 260,
    w: 30,
    h: 36,
    vx: 0,
    vy: 0,
    onGround: false,
    wasOnGround: false,
    coyoteTimer: 0,
    jumpBuffer: 0,
    jumpsLeft: 2,
    facing: 1,
    scaleX: 1,
    scaleY: 1,
    animTime: 0,
    lean: 0,
  };

  let platforms = [];
  let spikes = [];
  let hazards = [];
  let orbs = [];
  let particles = [];
  let bgStars = [];

  function initStars() {
    bgStars = [];
    for (let i = 0; i < 65; i++) {
      bgStars.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: Math.random() * 1.8 + 0.6,
        speed: Math.random() * 0.35 + 0.1,
        alpha: Math.random() * 0.5 + 0.2,
      });
    }
  }
  initStars();

  function resetWorld() {
    reversed = false;
    flipTimer = BASE_FLIP_INTERVAL;
    warnTickAccum = 0;
    flashAlpha = 0;
    shakeTime = 0;
    flipEffect = null;
    levelTransition = null;
    scrollSpeed = 230;
    distance = 0;
    bonusScore = 0;
    elapsedTime = 0;
    level = 1;
    lives = 3;
    invulnTimer = 0;
    levelVal.textContent = '1';
    livesVal.textContent = '❤️❤️❤️';
    timerVal.textContent = '15.0s';
    scoreVal.textContent = '0';

    player.x = 220;
    player.y = 260;
    player.vx = 0;
    player.vy = 0;
    player.onGround = false;
    player.wasOnGround = false;
    player.coyoteTimer = 0;
    player.jumpBuffer = 0;
    player.jumpsLeft = 2;
    player.facing = 1;
    player.scaleX = 1;
    player.scaleY = 1;
    player.animTime = 0;
    player.lean = 0;

    platforms = [
      { x: 40, y: 390, w: 460, h: 24, type: 'normal' },
      { x: 560, y: 350, w: 220, h: 22, type: 'normal' },
      { x: 840, y: 310, w: 200, h: 22, type: 'normal' },
    ];
    spikes = [];
    hazards = [];
    orbs = [
      { x: 660, y: 310, r: 9, collected: false },
      { x: 930, y: 270, r: 9, collected: false },
    ];
    particles = [];
    updatePolarityHUD();
  }

  function spawnParticles(x, y, color, count = 10, speed = 150) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.3 + Math.random() * 0.7) * speed;
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        color,
        size: 2 + Math.random() * 3,
      });
    }
  }

  function generateAhead() {
    let rightmost = 0;
    let lastY = 340;
    for (const p of platforms) {
      if (p.x + p.w > rightmost) {
        rightmost = p.x + p.w;
        lastY = p.y;
      }
    }

    while (rightmost < W + 420) {
      if (tutorialMode) {
        const x = rightmost + (60 + Math.random() * 20);
        const y = Math.max(330, Math.min(390, lastY + (Math.random() - 0.5) * 40));
        const w = 260;
        platforms.push({ x, y, w, h: 22, type: 'normal', baseY: y, phase: 0 });
        orbs.push({ x: x + w * 0.5, y: y - 42, r: 9, collected: false });
        // Simple single spike on some tutorial platforms after the start
        if (x > 900 && Math.random() < 0.4) {
          spikes.push({ x: x + w * 0.5 - 14, y: y - 16, w: 28, h: 16 });
        }
        rightmost = x + w;
        lastY = y;
        continue;
      }

      const difficulty = Math.min(1, (level - 1) * 0.12);
      const gap = 85 + Math.random() * (95 + difficulty * 65);
      const w = Math.max(95, 190 - difficulty * 55 + (Math.random() - 0.5) * 90);
      const deltaY = (Math.random() - 0.5) * (150 + difficulty * 45);
      const y = Math.max(155, Math.min(445, lastY + deltaY));
      const x = rightmost + gap;

      const roll = Math.random();
      let type = 'normal';
      if (roll < 0.14) type = 'bounce';
      else if (roll < 0.28) type = 'moving';

      const plat = {
        x,
        y,
        w,
        h: 22,
        type,
        baseY: y,
        phase: Math.random() * Math.PI * 2,
      };
      platforms.push(plat);

      // Spikes: unpredictable placement & double-spikes on level 2+
      if (type === 'normal' && w > 165 && Math.random() < 0.65) {
        if (level >= 2 && w > 220 && Math.random() < 0.6) {
          const offsetA = 0.22 + Math.random() * 0.14;
          const offsetB = 0.64 + Math.random() * 0.14;
          spikes.push({ x: x + w * offsetA - 14, y: y - 16, w: 28, h: 16 });
          spikes.push({ x: x + w * offsetB - 14, y: y - 16, w: 28, h: 16 });
        } else {
          const offset = 0.25 + Math.random() * 0.5;
          spikes.push({ x: x + w * offset - 14, y: y - 16, w: 28, h: 16 });
        }
      }

      // Moving sawblade / drone hazard (with competing patterns on level 2+)
      if (Math.random() < 0.38 + difficulty * 0.25) {
        hazards.push({
          x: x + w * 0.5,
          y: y - 75,
          baseY: y - 75,
          r: 14,
          phase: Math.random() * Math.PI * 2,
          amp: 32 + Math.random() * 24,
          angle: 0,
        });
        if (level >= 2 && Math.random() < 0.4) {
          hazards.push({
            x: x + w + gap * 0.5,
            y: y - 55,
            baseY: y - 55,
            r: 13,
            phase: Math.random() * Math.PI * 2 + Math.PI,
            amp: 38,
            angle: 0,
          });
        }
      }

      // Moving sawblades
    for (const h of hazards) {
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(h.angle);
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const nextA = ((i + 0.5) / 8) * Math.PI * 2;
        ctx.lineTo(Math.cos(a) * (h.r + 5), Math.sin(a) * (h.r + 5));
        ctx.lineTo(Math.cos(nextA) * (h.r - 3), Math.sin(nextA) * (h.r - 3));
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffe4e6';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Orbs above platform
      if (Math.random() < 0.7) {
        const orbCount = Math.random() < 0.35 ? 3 : 1;
        for (let i = 0; i < orbCount; i++) {
          orbs.push({
            x: x + w * 0.3 + i * 28,
            y: y - 42 - (i % 2) * 14,
            r: 9,
            collected: false,
          });
        }
      }

      rightmost = x + w;
      lastY = y;
    }
  }

  function updatePolarityHUD() {
    polarityBadge.classList.toggle('normal', !reversed);
    polarityBadge.classList.toggle('reversed', reversed);
    polarityText.textContent = reversed ? 'REVERSED' : 'NORMAL';
    polarityArrows.textContent = reversed ? '→ ←' : '← →';
    timerFill.style.backgroundColor = reversed ? '#f43f5e' : '#22d3ee';
  }

  function startGame(isTutorial = false) {
    ensureAudio();
    startMusic();
    tutorialMode = isTutorial === true;
    tutorialFlips = 0;
    resetWorld();
    state = 'playing';
    pauseBtn.textContent = '⏸ Pause';
    startOverlay.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    victoryOverlay.classList.add('hidden');
    gameOverOverlay.classList.add('hidden');
    lastTime = performance.now();
    requestAnimationFrame(loop);
  }

  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      keys.clear();
      pauseBtn.textContent = '▶ Resume';
      pauseOverlay.classList.remove('hidden');
    } else if (state === 'paused') {
      state = 'playing';
      pauseBtn.textContent = '⏸ Pause';
      pauseOverlay.classList.add('hidden');
      lastTime = performance.now();
      requestAnimationFrame(loop);
    }
  }

  function toggleMute() {
    muted = !muted;
    muteBtn.textContent = muted ? '🔇' : '🔊';
  }

  function loseLife(reason) {
    lives -= 1;
    livesVal.textContent = lives > 0 ? '❤️'.repeat(lives) : '💀';
    if (lives <= 0) {
      triggerGameOver(reason);
      return;
    }
    invulnTimer = 1.5;
    shakeTime = 0.25;
    flashAlpha = 0.28;
    sfx.die();
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, '#ef4444', 16, 200);
  }

  function triggerVictory() {
    state = 'victory';
    keys.clear();
    const total = Math.floor(distance / 10) + bonusScore;
    if (total > bestScore) {
      bestScore = total;
      localStorage.setItem(BEST_KEY, String(bestScore));
      bestVal.textContent = bestScore;
    }
    victoryScoreEl.textContent = total;
    victoryBestEl.textContent = bestScore;
    victoryOverlay.classList.remove('hidden');
  }

  function triggerGameOver(reason) {
    state = 'gameover';
    sfx.die();
    const total = Math.floor(distance / 10) + bonusScore;
    if (total > bestScore) {
      bestScore = total;
      localStorage.setItem(BEST_KEY, String(bestScore));
      bestVal.textContent = bestScore;
    }
    deathReasonEl.textContent = reason;
    finalScoreEl.textContent = total;
    finalBestEl.textContent = bestScore;
    gameOverOverlay.classList.remove('hidden');
  }

  // --- Update ---
  function update(dt) {
    // Scroll speed scales gently
    scrollSpeed = Math.min(390, 230 + distance * 0.008);
    distance += scrollSpeed * dt;
    elapsedTime += dt;

    const levelDuration = 15;
    const levelTimeLeft = Math.max(0, levelDuration - (elapsedTime % levelDuration));
    timerVal.textContent = `${levelTimeLeft.toFixed(1)}s`;

    const newLevel = 1 + Math.floor(elapsedTime / 15);
    if (newLevel !== level) {
      level = newLevel;
      levelVal.textContent = String(level);
      const levelBonus = 150;
      bonusScore += levelBonus;
      sfx.levelUp();

      if (level === 3 && !tutorialMode) {
        triggerVictory();
        return;
      }

      levelTransition = {
        text: level === 2
          ? `LEVEL 2 — +${levelBonus} BONUS!`
          : `LEVEL ${level} — +${levelBonus} BONUS!`,
        alpha: 1.4,
      };
    }

    // Polarity timer
    flipTimer -= dt;
    if (flipTimer <= WARN_WINDOW) {
      polarityBadge.classList.add('warning');
      flipWarning.classList.remove('hidden');
      warnTickAccum += dt;
      if (warnTickAccum >= 0.45) {
        warnTickAccum = 0;
        sfx.warn();
      }
    } else {
      polarityBadge.classList.remove('warning');
      flipWarning.classList.add('hidden');
    }

    if (flipTimer <= 0) {
      reversed = !reversed;
      if (tutorialMode) tutorialFlips++;
      flipTimer = getFlipInterval();
      warnTickAccum = 0;
      flashAlpha = 0.35;
      shakeTime = 0.22;
      sfx.flip(reversed);
      updatePolarityHUD();
      const flipColor = reversed ? '#f43f5e' : '#22d3ee';
      flipEffect = {
        x: player.x + player.w / 2,
        y: player.y + player.h / 2,
        r: 16,
        alpha: 1,
        text: reversed ? '⇄ CONTROLS REVERSED!' : '⇄ NORMAL CONTROLS!',
        color: flipColor,
      };
      spawnParticles(
        player.x + player.w / 2,
        player.y + player.h / 2,
        flipColor,
        18,
        220
      );
    }

    timerFill.style.width = `${Math.max(0, (flipTimer / getFlipInterval()) * 100)}%`;
    flipCountdown.textContent = `${Math.max(0, flipTimer).toFixed(1)}s`;

    if (flashAlpha > 0) flashAlpha = Math.max(0, flashAlpha - dt * 1.4);
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
    if (invulnTimer > 0) invulnTimer = Math.max(0, invulnTimer - dt);
    if (flipEffect) {
      flipEffect.r += dt * 420;
      flipEffect.alpha -= dt * 1.35;
      if (flipEffect.alpha <= 0) flipEffect = null;
    }
    if (levelTransition) {
      levelTransition.alpha -= dt * 0.7;
      if (levelTransition.alpha <= 0) levelTransition = null;
    }

    // Input (horizontal reverses when `reversed` is true)
    let moveDir = 0;
    const leftHeld = keys.has('ArrowLeft') || keys.has('KeyA');
    const rightHeld = keys.has('ArrowRight') || keys.has('KeyD');
    if (leftHeld) moveDir -= 1;
    if (rightHeld) moveDir += 1;
    if (reversed) moveDir *= -1;

    const maxSpeed = 320;
    const isTurning = moveDir !== 0 && Math.sign(player.vx) !== 0 && Math.sign(player.vx) !== moveDir;
    const accelRate = player.onGround
      ? moveDir !== 0
        ? isTurning
          ? 3400
          : 2200
        : 1900 // smooth ground deceleration
      : moveDir !== 0
      ? isTurning
        ? 2200
        : 1450
      : 550; // subtle air drag

    const targetVx = moveDir * maxSpeed;
    if (player.vx < targetVx) {
      player.vx = Math.min(targetVx, player.vx + accelRate * dt);
    } else if (player.vx > targetVx) {
      player.vx = Math.max(targetVx, player.vx - accelRate * dt);
    }
    if (moveDir !== 0) player.facing = moveDir;

    // Jump buffer & coyote time
    if (jumpPressedThisFrame) {
      player.jumpBuffer = 0.12;
      jumpPressedThisFrame = false;
    } else if (player.jumpBuffer > 0) {
      player.jumpBuffer -= dt;
    }

    if (player.onGround) {
      player.coyoteTimer = 0.1;
      player.jumpsLeft = 2;
    } else if (player.coyoteTimer > 0) {
      player.coyoteTimer -= dt;
    }

    if (player.jumpBuffer > 0 && (player.coyoteTimer > 0 || player.jumpsLeft > 0)) {
      const isFirst = player.coyoteTimer > 0;
      player.vy = isFirst ? -560 : -500;
      player.onGround = false;
      player.coyoteTimer = 0;
      player.jumpBuffer = 0;
      player.jumpsLeft = isFirst ? 1 : 0;
      player.scaleX = 0.8;
      player.scaleY = 1.25;
      if (isFirst) sfx.jump();
      else sfx.doubleJump();
      spawnParticles(
        player.x + player.w / 2,
        player.y + player.h,
        reversed ? '#f43f5e' : '#22d3ee',
        8,
        110
      );
    }

    // Variable jump height: release jump early for a shorter hop
    const jumpHeld = keys.has('Space') || keys.has('KeyW') || keys.has('ArrowUp');
    if (!jumpHeld && player.vy < -180) {
      player.vy *= Math.pow(0.45, dt * 10);
    }

    // Gravity
    player.vy += 1450 * dt;
    if (player.vy > 820) player.vy = 820;

    // Scroll world left
    const scrollDx = scrollSpeed * dt;
    for (const p of platforms) {
      p.x -= scrollDx;
      if (p.type === 'moving') {
        p.phase += dt * 2.2;
        p.y = p.baseY + Math.sin(p.phase) * 42;
      }
    }
    for (const s of spikes) s.x -= scrollDx;
    for (const h of hazards) {
      h.x -= scrollDx;
      h.phase += dt * 3.2;
      h.y = h.baseY + Math.sin(h.phase) * h.amp;
      h.angle += dt * 8;
    }
    for (const o of orbs) o.x -= scrollDx;

    // Move player horizontally (player also drifts slightly with world if standing still? No, player moves freely in screen space, but must keep up with platforms)
    player.x += player.vx * dt;
    if (player.x + player.w > W - 12) player.x = W - 12 - player.w;

    // Vertical movement & platform collision
    const prevBottom = player.y + player.h;
    player.wasOnGround = player.onGround;
    player.y += player.vy * dt;
    player.onGround = false;

    for (const p of platforms) {
      const withinX = player.x + player.w > p.x + 4 && player.x < p.x + p.w - 4;
      if (withinX && player.vy >= 0 && prevBottom <= p.y + 10 && player.y + player.h >= p.y) {
        player.y = p.y - player.h;
        if (p.type === 'bounce') {
          player.vy = -760;
          player.jumpsLeft = 1;
          player.scaleX = 0.75;
          player.scaleY = 1.3;
          sfx.bounce();
          spawnParticles(player.x + player.w / 2, p.y, '#f59e0b', 12, 160);
        } else {
          player.vy = 0;
          player.onGround = true;
        }
      }
    }

    // Landing squash & dust
    if (player.onGround && !player.wasOnGround) {
      player.scaleX = 1.28;
      player.scaleY = 0.74;
      spawnParticles(player.x + player.w / 2, player.y + player.h, '#94a3b8', 6, 90);
    }

    // Animation timers & smooth lean
    player.animTime += dt * (Math.abs(player.vx) > 20 ? 11 : 3.5);
    const targetLean = Math.max(-0.16, Math.min(0.16, player.vx / 2000));
    player.lean += (targetLean - player.lean) * Math.min(1, dt * 14);

    // Recover squash/stretch
    player.scaleX += (1 - player.scaleX) * Math.min(1, dt * 14);
    player.scaleY += (1 - player.scaleY) * Math.min(1, dt * 14);

    // Collect orbs
    const px = player.x + player.w / 2;
    const py = player.y + player.h / 2;
    for (const o of orbs) {
      if (!o.collected) {
        const dx = px - o.x;
        const dy = py - o.y;
        if (dx * dx + dy * dy < (o.r + 18) * (o.r + 18)) {
          o.collected = true;
          bonusScore += 25;
          sfx.orb();
          spawnParticles(o.x, o.y, '#fbbf24', 10, 130);
        }
      }
    }

    // Spike collision
    if (invulnTimer <= 0) {
      for (const s of spikes) {
        if (
          player.x + player.w - 6 > s.x &&
          player.x + 6 < s.x + s.w &&
          player.y + player.h - 4 > s.y &&
          player.y + 6 < s.y + s.h
        ) {
          loseLife('Hit a plasma spike');
          if (state !== 'playing') return;
          break;
        }
      }
    }

    // Moving hazard collision
    if (invulnTimer <= 0) {
      for (const h of hazards) {
        const dx = px - h.x;
        const dy = py - h.y;
        const hitR = h.r + 12;
        if (dx * dx + dy * dy < hitR * hitR) {
          loseLife('Sliced by a plasma saw');
          if (state !== 'playing') return;
          break;
        }
      }
    }

    // Bounds check
    if (player.y > H + 40) {
      triggerGameOver('Fell into the void');
      return;
    }
    if (player.x + player.w < -10) {
      triggerGameOver('Swept off-screen');
      return;
    }

    // Cleanup offscreen entities & generate ahead
    platforms = platforms.filter((p) => p.x + p.w > -120);
    spikes = spikes.filter((s) => s.x + s.w > -120);
    hazards = hazards.filter((h) => h.x + h.r > -120);
    orbs = orbs.filter((o) => !o.collected && o.x > -80);
    generateAhead();

    // Update particles & stars
    for (const pt of particles) {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
    }
    particles = particles.filter((pt) => pt.life > 0);

    for (const st of bgStars) {
      st.x -= scrollSpeed * st.speed * dt;
      if (st.x < 0) {
        st.x = W;
        st.y = Math.random() * H;
      }
    }

    scoreVal.textContent = Math.floor(distance / 10) + bonusScore;
  }

  function drawPlayer() {
    const cx = player.x + player.w / 2;
    const cy = player.y + player.h;
    const isMoving = Math.abs(player.vx) > 25;
    const isJumping = !player.onGround && player.vy < -20;
    const isFalling = !player.onGround && player.vy >= -20;

    const bodyColor = reversed ? '#f43f5e' : '#22d3ee';
    const limbColor = reversed ? '#fb7185' : '#67e8f9';

    ctx.save();
    if (invulnTimer > 0 && Math.floor(invulnTimer * 12) % 2 === 0) {
      ctx.globalAlpha = 0.35;
    }
    ctx.translate(cx, cy);
    ctx.rotate(player.lean);
    ctx.scale(player.scaleX, player.scaleY);

    // Subtle idle bob or walk bounce
    const bob = player.onGround
      ? isMoving
        ? Math.abs(Math.sin(player.animTime)) * -3
        : Math.sin(player.animTime) * 1.2
      : 0;

    // Legs
    ctx.fillStyle = limbColor;
    if (isJumping) {
      // Tucked legs when jumping
      ctx.fillRect(-9, -9, 6, 7);
      ctx.fillRect(3, -11, 6, 7);
    } else if (isFalling) {
      // Extended legs when falling
      ctx.fillRect(-9, -8, 6, 9);
      ctx.fillRect(3, -6, 6, 9);
    } else if (isMoving) {
      const stride = Math.sin(player.animTime) * 5;
      ctx.fillRect(-8 + stride, -9, 6, 9);
      ctx.fillRect(2 - stride, -9, 6, 9);
    } else {
      ctx.fillRect(-8, -8, 6, 8);
      ctx.fillRect(2, -8, 6, 8);
    }

    // Torso & head
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.roundRect(-13, -34 + bob, 26, 26, 6);
    ctx.fill();

    // Arms
    ctx.fillStyle = limbColor;
    const armY = isJumping ? -30 : isFalling ? -27 : -22 + bob;
    const armSwing = player.onGround && isMoving ? Math.cos(player.animTime) * 4 : 0;
    ctx.fillRect(-16, armY + armSwing, 4, 10);
    ctx.fillRect(12, armY - armSwing, 4, 10);

    // Eyes
    ctx.fillStyle = '#06101d';
    const eyeOffsetX = player.facing * 4;
    const eyeY = isFalling ? -24 + bob : -26 + bob;
    ctx.fillRect(-5 + eyeOffsetX, eyeY, 4, 6);
    ctx.fillRect(3 + eyeOffsetX, eyeY, 4, 6);

    ctx.restore();
  }

  function drawMountains(parallax, baseY, height, color) {
    const span = 240;
    const offset = -((distance * parallax) % span);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = offset - span; x <= W + span; x += span) {
      ctx.lineTo(x, baseY);
      ctx.lineTo(x + span * 0.5, baseY - height);
      ctx.lineTo(x + span, baseY);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  }

  // --- Render ---
  function render() {
    ctx.save();
    if (shakeTime > 0) {
      const mag = 6 * (shakeTime / 0.22);
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    // Sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
    if (reversed) {
      skyGrad.addColorStop(0, '#1e0b2b');
      skyGrad.addColorStop(0.6, '#3b1238');
      skyGrad.addColorStop(1, '#120a1f');
    } else {
      skyGrad.addColorStop(0, '#0b1736');
      skyGrad.addColorStop(0.6, '#142c54');
      skyGrad.addColorStop(1, '#091124');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, H);

    // Horizon sun/moon
    ctx.fillStyle = reversed ? 'rgba(244, 63, 94, 0.25)' : 'rgba(56, 189, 248, 0.22)';
    ctx.beginPath();
    ctx.arc(W * 0.75, H * 0.34, 72, 0, Math.PI * 2);
    ctx.fill();

    // Stars
    for (const st of bgStars) {
      ctx.fillStyle = `rgba(226, 232, 240, ${st.alpha})`;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant parallax mountains
    drawMountains(0.15, H - 150, 90, reversed ? '#2a1238' : '#132446');
    drawMountains(0.32, H - 90, 65, reversed ? '#1f0d2b' : '#0e1b36');

    // Platforms
    for (const p of platforms) {
      ctx.fillStyle = p.type === 'bounce' ? '#78350f' : p.type === 'moving' ? '#3b0764' : '#1e293b';
      ctx.beginPath();
      ctx.roundRect(p.x, p.y, p.w, p.h, 6);
      ctx.fill();

      // Colourful top cap
      ctx.fillStyle =
        p.type === 'bounce'
          ? '#fbbf24'
          : p.type === 'moving'
          ? '#c084fc'
          : reversed
          ? '#fb7185'
          : '#34d399';
      ctx.beginPath();
      ctx.roundRect(p.x, p.y, p.w, 6, [6, 6, 0, 0]);
      ctx.fill();
    }

    // Spikes
    ctx.fillStyle = '#ef4444';
    for (const s of spikes) {
      const count = 2;
      const sw = s.w / count;
      for (let i = 0; i < count; i++) {
        const sx = s.x + i * sw;
        ctx.beginPath();
        ctx.moveTo(sx, s.y + s.h);
        ctx.lineTo(sx + sw / 2, s.y);
        ctx.lineTo(sx + sw, s.y + s.h);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Moving sawblades
    for (const h of hazards) {
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(h.angle);
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const nextA = ((i + 0.5) / 8) * Math.PI * 2;
        ctx.lineTo(Math.cos(a) * (h.r + 5), Math.sin(a) * (h.r + 5));
        ctx.lineTo(Math.cos(nextA) * (h.r - 3), Math.sin(nextA) * (h.r - 3));
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffe4e6';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Orbs
    for (const o of orbs) {
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Particles
    for (const pt of particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;

    // Player
    drawPlayer();

    // Visual warning on canvas when flip is imminent
    if (state === 'playing' && flipTimer <= WARN_WINDOW) {
      const pulse = 0.45 + 0.55 * Math.abs(Math.sin(elapsedTime * 10));
      ctx.save();
      ctx.strokeStyle = `rgba(245, 158, 11, ${pulse * 0.85})`;
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, W - 8, H - 8);

      const nextMode = reversed ? 'NORMAL' : 'REVERSED';
      const msg = `⚠ CONTROLS FLIPPING TO ${nextMode} IN ${Math.max(0, flipTimer).toFixed(1)}s ⚠`;
      ctx.font = '800 16px "Segoe UI", system-ui, sans-serif';
      const textW = ctx.measureText(msg).width;
      const boxW = textW + 32;
      const boxX = (W - boxW) / 2;

      ctx.fillStyle = `rgba(15, 20, 34, ${0.85 * pulse + 0.1})`;
      ctx.beginPath();
      ctx.roundRect(boxX, 16, boxW, 34, 999);
      ctx.fill();

      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#fbbf24';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(msg, W / 2, 33);
      ctx.restore();
    }

    // Expanding shockwave & mode banner on polarity flip
    if (flipEffect) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, flipEffect.alpha);
      ctx.strokeStyle = flipEffect.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(flipEffect.x, flipEffect.y, flipEffect.r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = '900 26px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = flipEffect.color;
      ctx.fillText(flipEffect.text, W / 2, H * 0.28 - (1 - flipEffect.alpha) * 20);
      ctx.restore();
    }

    // Tutorial banner
    if (state === 'playing' && tutorialMode) {
      let tutMsg = 'TUTORIAL: Use A/D or ←/→ to move, SPACE to jump (NORMAL)';
      if (tutorialFlips === 1) {
        tutMsg = 'TUTORIAL: Controls REVERSED! Press ← to go RIGHT, → to go LEFT';
      } else if (tutorialFlips >= 2) {
        tutMsg = 'TUTORIAL COMPLETE! You mastered the flip — keep running!';
      }
      ctx.save();
      ctx.fillStyle = 'rgba(15, 20, 34, 0.85)';
      ctx.beginPath();
      ctx.roundRect(W / 2 - 270, H - 52, 540, 34, 10);
      ctx.fill();
      ctx.strokeStyle = reversed ? '#f43f5e' : '#22d3ee';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#e8eefc';
      ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tutMsg, W / 2, H - 35);
      ctx.restore();
    }

    // Smooth level-up transition banner
    if (levelTransition) {
      const a = Math.min(1, levelTransition.alpha);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(15, 20, 34, 0.82)';
      ctx.beginPath();
      ctx.roundRect(W / 2 - 210, H * 0.42 - 24, 420, 48, 12);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#e0f2fe';
      ctx.font = '900 22px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(levelTransition.text, W / 2, H * 0.42);
      ctx.restore();
    }

    // Flip flash overlay
    if (flashAlpha > 0) {
      ctx.fillStyle = reversed
        ? `rgba(244, 63, 94, ${flashAlpha})`
        : `rgba(34, 211, 238, ${flashAlpha})`;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.restore();
  }

  function loop(now) {
    if (state !== 'playing') return;
    const dt = Math.min(0.033, (now - lastTime) / 1000);
    lastTime = now;
    update(dt);
    if (state === 'playing') {
      render();
      requestAnimationFrame(loop);
    } else {
      render();
    }
  }

  // Button bindings
  startBtn.addEventListener('click', () => startGame(false));
  tutorialBtn.addEventListener('click', () => startGame(true));
  hudStartBtn.addEventListener('click', () => startGame(false));
  resumeBtn.addEventListener('click', togglePause);
  continueBtn.addEventListener('click', () => {
    state = 'playing';
    victoryOverlay.classList.add('hidden');
    lastTime = performance.now();
    requestAnimationFrame(loop);
  });
  victoryRestartBtn.addEventListener('click', () => startGame(false));
  restartBtn.addEventListener('click', () => startGame(tutorialMode));
  hudRestartBtn.addEventListener('click', () => startGame(tutorialMode));
  pauseBtn.addEventListener('click', togglePause);
  muteBtn.addEventListener('click', toggleMute);

  // Touch / mobile controls
  function bindTouchHold(el, code, isJump = false) {
    if (!el) return;
    const press = (e) => {
      e.preventDefault();
      if (isJump && !keys.has(code)) jumpPressedThisFrame = true;
      keys.add(code);
    };
    const release = (e) => {
      e.preventDefault();
      keys.delete(code);
    };
    el.addEventListener('touchstart', press, { passive: false });
    el.addEventListener('touchend', release, { passive: false });
    el.addEventListener('touchcancel', release, { passive: false });
    el.addEventListener('mousedown', press);
    el.addEventListener('mouseup', release);
    el.addEventListener('mouseleave', release);
  }

  bindTouchHold(document.getElementById('touchLeft'), 'ArrowLeft');
  bindTouchHold(document.getElementById('touchRight'), 'ArrowRight');
  bindTouchHold(document.getElementById('touchJump'), 'Space', true);

  // Initial render behind start overlay
  resetWorld();
  render();
})();
