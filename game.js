const DIRS_2 = ['LEFT', 'RIGHT'];
const DIRS_4 = ['LEFT', 'RIGHT', 'UP', 'DOWN'];

const ARROW_SYMBOL = {
    LEFT: '←',
    RIGHT: '→',
    UP: '↑',
    DOWN: '↓',
};

const OPPOSITE_DIR = {
    LEFT: 'RIGHT',
    RIGHT: 'LEFT',
    UP: 'DOWN',
    DOWN: 'UP',
};

const KEY_TO_DIR = {
    ArrowLeft: 'LEFT',
    ArrowRight: 'RIGHT',
    ArrowUp: 'UP',
    ArrowDown: 'DOWN',
};

const titleScreen = document.getElementById('title-screen');
const gameScreen = document.getElementById('game-screen');
const startPcBtn = document.getElementById('start-pc-btn');
const startMobileBtn = document.getElementById('start-mobile-btn');
const rulesBtn = document.getElementById('rules-btn');
const ingameRulesBtn = document.getElementById('ingame-rules-btn');
const homeBtn = document.getElementById('home-btn');
const mobilePadArea = document.getElementById('mobile-pad-area');

const scoreEl = document.getElementById('score');
const countdownEl = document.getElementById('countdown');
const floatLayer = document.getElementById('float-layer');
const judgeTextEl = document.getElementById('judge-text');
const arrowContainer = document.getElementById('arrow-container');
const rhythmBar = document.getElementById('rhythm-bar');
const livesEl = document.getElementById('lives');
const gameoverModal = document.getElementById('gameover-modal');
const finalStats = document.getElementById('final-stats');
const reviveAdBtn = document.getElementById('revive-ad-btn');
const retryBtn = document.getElementById('retry-btn');
const shareBtn = document.getElementById('share-btn');
const shareToast = document.getElementById('share-toast');

const guideModal = document.getElementById('guide-modal');
const guideCloseBtn = document.getElementById('guide-close-btn');
const dpadBtns = document.querySelectorAll('.dpad-btn');

let audioCtx = null;

function ensureAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

function playTone(freq, duration = 0.08, type = 'sine', gainVal = 0.15) {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
}

const state = {
    running: false,
    mobileMode: false,
    phase: 'IDLE',
    score: 0,
    combo: 0,
    maxCombo: 0,
    lives: 3,
    best: Number(localStorage.getItem('rhythm_skull_best') || 0),
    clearedBundles: 0,
    bundleLength: 4,
    fourDirUnlocked: false,
    bpm: 110,
    bundle: [],
    expectedOffsets: [],
    inputStartTime: 0,
    inputIndex: 0,
    timers: [],
    missTimeout: null,
};

function clearAllTimers() {
    state.timers.forEach((id) => clearTimeout(id));
    state.timers = [];
    if (state.missTimeout) {
        clearTimeout(state.missTimeout);
        state.missTimeout = null;
    }
}

async function shareRecord() {
    const scoreToShare = Math.max(state.score, state.best);
    const shareText = `💀 BEAT TRAP 점수: ${state.score}점 (최고 ${scoreToShare}점 · MAX COMBO ${state.maxCombo}) — 내 리듬감 이길 수 있음?`;
    const shareUrl = window.location.href.startsWith('http') ? window.location.href : '';

    if (navigator.share) {
        try {
            await navigator.share({
                title: 'BEAT TRAP',
                text: shareText,
                url: shareUrl || undefined,
            });
            return;
        } catch (_) {
            // 취소 시 클립보드 복사로 폴백
        }
    }

    try {
        await navigator.clipboard.writeText(shareUrl ? `${shareText}\n${shareUrl}` : shareText);
        shareToast.classList.remove('hidden');
        setTimeout(() => shareToast.classList.add('hidden'), 2600);
    } catch (_) {
        prompt('아래 텍스트를 복사해 공유하세요:', shareText);
    }
}

function setJudgeText(text, cls = '') {
    judgeTextEl.textContent = text;
    judgeTextEl.className = `judge-text ${cls}`.trim();
}

function spawnFloatScore(text, isComboBonus = false) {
    const el = document.createElement('div');
    el.className = `float-pop ${isComboBonus ? 'combo-bonus' : ''}`.trim();
    el.textContent = text;
    floatLayer.appendChild(el);
    setTimeout(() => el.remove(), 650);
}

function updateHUD() {
    scoreEl.textContent = state.score;
    const hearts = livesEl.querySelectorAll('.heart');
    hearts.forEach((h, idx) => {
        h.classList.toggle('lost', idx >= state.lives);
    });
}

function generateBundle() {
    const dirs = state.fourDirUnlocked ? DIRS_4 : DIRS_2;
    const trapChance = state.clearedBundles >= 3 ? 0.32 : 0.2;
    const beatMs = 60000 / state.bpm;
    const stepChoices = [0.55, 0.75, 1.0, 1.35, 1.6];

    const bundle = [];
    const offsets = [];
    let currentOffset = 0;
    let hasSyncopation = false;

    for (let i = 0; i < state.bundleLength; i++) {
        const displayDir = dirs[Math.floor(Math.random() * dirs.length)];
        const isTrap = Math.random() < trapChance;
        const expectedDir = isTrap ? OPPOSITE_DIR[displayDir] : displayDir;

        if (i > 0) {
            let stepRatio = stepChoices[Math.floor(Math.random() * stepChoices.length)];
            // 마지막 칸까지 전부 정박이면 강제로 엇박 부여해 매 판 다른 리듬 보장
            if (i === state.bundleLength - 1 && !hasSyncopation) {
                stepRatio = Math.random() < 0.5 ? 0.6 : 1.45;
            }
            if (stepRatio !== 1.0) hasSyncopation = true;
            currentOffset += beatMs * stepRatio;
        }

        bundle.push({
            displayDir,
            expectedDir,
            isTrap,
        });
        offsets.push(currentOffset);
    }

    state.bundle = bundle;
    state.expectedOffsets = offsets;
}

function renderBundle() {
    arrowContainer.innerHTML = '';
    state.bundle.forEach((item, idx) => {
        const card = document.createElement('div');
        card.className = 'arrow-card';
        card.dataset.index = idx;

        const sym = document.createElement('span');
        sym.textContent = ARROW_SYMBOL[item.displayDir];
        card.appendChild(sym);

        if (item.isTrap) {
            const skull = document.createElement('span');
            skull.className = 'skull';
            skull.textContent = '💀';
            card.appendChild(skull);
        }

        arrowContainer.appendChild(card);
    });
}

function startRound() {
    if (!state.running) return;
    clearAllTimers();
    countdownEl.classList.add('hidden');

    generateBundle();
    renderBundle();
    updateHUD();

    state.phase = 'LISTEN';
    state.inputIndex = 0;
    rhythmBar.style.width = '0%';
    setJudgeText('LISTEN', 'listen');

    const cards = arrowContainer.querySelectorAll('.arrow-card');
    const beatMs = 60000 / state.bpm;
    const leadIn = 380;

    // 1. 박자 제시
    state.expectedOffsets.forEach((offset, idx) => {
        const t = setTimeout(() => {
            cards.forEach((c) => c.classList.remove('beat-active'));
            cards[idx].classList.add('beat-active');
            playTone(state.bundle[idx].isTrap ? 340 : 540, 0.08, 'triangle', 0.16);
        }, leadIn + offset);
        state.timers.push(t);
    });

    const lastOffset = state.expectedOffsets[state.expectedOffsets.length - 1];
    const countStart = leadIn + lastOffset + beatMs * 0.85;

    // 2. 3 -> 2 -> 1 -> GO! 카운트다운
    const steps = ['3', '2', '1', 'GO!'];
    steps.forEach((label, i) => {
        const t = setTimeout(() => {
            cards.forEach((c) => c.classList.remove('beat-active'));
            state.phase = 'COUNTDOWN';
            countdownEl.textContent = label;
            countdownEl.classList.remove('hidden');
            countdownEl.style.animation = 'none';
            void countdownEl.offsetWidth;
            countdownEl.style.animation = '';

            if (label === 'GO!') {
                playTone(880, 0.09, 'sine', 0.18);
                beginInputPhase();
            } else {
                playTone(440, 0.06, 'sine', 0.12);
            }
        }, countStart + i * (beatMs * 0.75));
        state.timers.push(t);
    });
}

function beginInputPhase() {
    if (!state.running) return;
    state.phase = 'INPUT';
    state.inputIndex = 0;
    state.inputStartTime = performance.now();

    setJudgeText('YOUR TURN', '');
    setTimeout(() => {
        if (state.phase === 'INPUT') countdownEl.classList.add('hidden');
    }, 260);

    highlightCurrentTarget();
    scheduleMissTimeout();
}

function highlightCurrentTarget() {
    const cards = arrowContainer.querySelectorAll('.arrow-card');
    cards.forEach((c, idx) => {
        c.classList.toggle('target-current', idx === state.inputIndex);
    });
    const progress = (state.inputIndex / state.bundle.length) * 100;
    rhythmBar.style.width = `${progress}%`;
}

function scheduleMissTimeout() {
    if (state.missTimeout) clearTimeout(state.missTimeout);
    const beatMs = 60000 / state.bpm;
    const tolerance = Math.max(290, beatMs * 0.65);
    const expectedTime = state.expectedOffsets[state.inputIndex];
    const elapsed = performance.now() - state.inputStartTime;
    const waitMs = Math.max(120, expectedTime + tolerance - elapsed);

    state.missTimeout = setTimeout(() => {
        if (state.phase === 'INPUT') {
            const cards = arrowContainer.querySelectorAll('.arrow-card');
            const card = cards[state.inputIndex];
            if (card) card.classList.add('fail');
            handleStepFail('MISS');
        }
    }, waitMs);
}

function advanceOrFinishBundle() {
    state.inputIndex += 1;
    updateHUD();

    if (state.inputIndex >= state.bundle.length) {
        rhythmBar.style.width = '100%';
        onBundleCleared();
    } else {
        highlightCurrentTarget();
        scheduleMissTimeout();
    }
}

function handleStepFail(label) {
    if (state.missTimeout) clearTimeout(state.missTimeout);

    const cards = arrowContainer.querySelectorAll('.arrow-card');
    const card = cards[state.inputIndex];
    if (card) card.classList.remove('target-current');

    // 다음 화살표가 연쇄 MISS 나지 않도록 현재 화살표의 예정 박자 시점으로 기준 시간 동기화
    const expectedTime = state.expectedOffsets[state.inputIndex];
    state.inputStartTime = performance.now() - expectedTime;

    state.lives -= 1;
    state.combo = 0;

    playTone(165, 0.18, 'sawtooth', 0.2);
    setJudgeText(label, 'miss');
    updateHUD();

    if (state.lives <= 0) {
        endGame();
        return;
    }

    advanceOrFinishBundle();
}

function handleDirectionInput(dir) {
    if (!state.running || state.phase !== 'INPUT') return;

    const currentItem = state.bundle[state.inputIndex];
    const cards = arrowContainer.querySelectorAll('.arrow-card');
    const card = cards[state.inputIndex];

    if (state.inputIndex === 0) {
        state.inputStartTime = performance.now();
    }

    const elapsed = performance.now() - state.inputStartTime;
    const expectedTime = state.expectedOffsets[state.inputIndex];
    const diff = state.inputIndex === 0 ? 0 : Math.abs(elapsed - expectedTime);
    const beatMs = 60000 / state.bpm;
    const maxTolerance = Math.max(290, beatMs * 0.65);

    if (dir !== currentItem.expectedDir || diff > maxTolerance) {
        card.classList.add('fail');
        handleStepFail('MISS');
        return;
    }

    if (state.missTimeout) clearTimeout(state.missTimeout);
    card.classList.remove('target-current');
    card.classList.add('done');

    // 현재 입력 시점으로 박자 기준 미세 동기화
    state.inputStartTime = performance.now() - expectedTime;

    state.score += 1;
    state.combo += 1;
    if (state.combo > state.maxCombo) state.maxCombo = state.combo;

    if (state.combo % 10 === 0) {
        const bonus = state.combo;
        state.score += bonus;
        spawnFloatScore(`${state.combo} COMBO +${bonus}`, true);
        playTone(987, 0.13, 'triangle', 0.22);
    } else {
        spawnFloatScore(`+1`, false);
        playTone(diff < 130 ? 680 : 600, 0.06, 'sine', 0.15);
    }

    advanceOrFinishBundle();
}

function onBundleCleared() {
    state.phase = 'IDLE';
    clearAllTimers();
    countdownEl.classList.add('hidden');
    state.clearedBundles += 1;

    // 5묶음마다 다음 단계 (화살표 +1, 7개 돌파 시 4개로 리셋 + 4방향 확장)
    if (state.clearedBundles % 5 === 0) {
        if (state.bundleLength < 7) {
            state.bundleLength += 1;
        } else {
            state.bundleLength = 4;
            state.fourDirUnlocked = true;
        }
    }

    // 매 단계마다 속도(BPM) 변화
    const deltaChoices = [-18, -12, 10, 14, 18];
    const delta = deltaChoices[Math.floor(Math.random() * deltaChoices.length)];
    state.bpm = Math.min(170, Math.max(85, state.bpm + delta));

    setJudgeText('SUCCESS!', 'success');
    updateHUD();

    const nextTimer = setTimeout(startRound, 760);
    state.timers.push(nextTimer);
}

function launchGame(isMobileMode) {
    ensureAudio();
    clearAllTimers();

    state.running = true;
    state.mobileMode = isMobileMode;
    state.phase = 'IDLE';
    state.score = 0;
    state.combo = 0;
    state.maxCombo = 0;
    state.lives = 3;
    state.clearedBundles = 0;
    state.bundleLength = 4;
    state.fourDirUnlocked = false;
    state.bpm = 110;

    titleScreen.classList.add('hidden');
    gameoverModal.classList.add('hidden');
    gameScreen.classList.remove('hidden');
    mobilePadArea.classList.toggle('hidden', !isMobileMode);

    updateHUD();
    startRound();
}

function goHome() {
    state.running = false;
    state.phase = 'IDLE';
    clearAllTimers();
    gameoverModal.classList.add('hidden');
    gameScreen.classList.add('hidden');
    titleScreen.classList.remove('hidden');
}

function endGame() {
    state.running = false;
    state.phase = 'IDLE';
    clearAllTimers();

    if (state.score > state.best) {
        state.best = state.score;
        localStorage.setItem('rhythm_skull_best', state.best);
    }

    finalStats.innerHTML = `
        SCORE <strong>${state.score}</strong> &nbsp;·&nbsp; BEST <strong>${state.best}</strong><br />
        MAX COMBO <strong>${state.maxCombo}</strong>
    `;
    shareToast.classList.add('hidden');
    gameoverModal.classList.remove('hidden');
}

// 광고 시청 후 목숨 +1 부활 (추후 실제 보상형 광고 SDK 연동 지점)
function reviveWithAd() {
    // TODO: 실제 보상형 광고 연동 시 광고 시청 완료 콜백 내부에서 아래 로직 실행
    ensureAudio();
    gameoverModal.classList.add('hidden');
    state.lives = 1;
    state.running = true;
    updateHUD();
    startRound();
}

startPcBtn.addEventListener('click', () => launchGame(false));
startMobileBtn.addEventListener('click', () => launchGame(true));
homeBtn.addEventListener('click', goHome);
retryBtn.addEventListener('click', () => launchGame(state.mobileMode));
reviveAdBtn.addEventListener('click', reviveWithAd);
shareBtn.addEventListener('click', shareRecord);

rulesBtn.addEventListener('click', () => guideModal.classList.remove('hidden'));
ingameRulesBtn.addEventListener('click', () => guideModal.classList.remove('hidden'));
guideCloseBtn.addEventListener('click', () => guideModal.classList.add('hidden'));
guideModal.addEventListener('click', (e) => {
    if (e.target === guideModal) guideModal.classList.add('hidden');
});

window.addEventListener('keydown', (e) => {
    if (!guideModal.classList.contains('hidden')) {
        if (e.key === 'Escape') guideModal.classList.add('hidden');
        return;
    }
    const dir = KEY_TO_DIR[e.key];
    if (!dir) return;
    e.preventDefault();

    const btn = document.querySelector(`.dpad-btn[data-dir="${dir}"]`);
    if (btn) {
        btn.classList.add('pressed');
        setTimeout(() => btn.classList.remove('pressed'), 90);
    }
    handleDirectionInput(dir);
});

// 닌텐도 십자키: 모바일 터치 + PC 마우스 클릭 모두 즉각 반응 (pointerdown 사용)
dpadBtns.forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        ensureAudio();
        const dir = btn.dataset.dir;
        btn.classList.add('pressed');
        setTimeout(() => btn.classList.remove('pressed'), 90);
        handleDirectionInput(dir);
    });
});
