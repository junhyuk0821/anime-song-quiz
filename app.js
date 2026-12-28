(() => {
  // YouTube music videos block bare IPv4 origins (e.g. 192.168.x.x) with Error 150.
  // Automatically redirect non-loopback IPv4 addresses to their *.sslip.io domain!
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(window.location.hostname) && window.location.hostname !== "127.0.0.1") {
    const dashed = window.location.hostname.replace(/\./g, "-");
    const portPart = window.location.port ? `:${window.location.port}` : "";
    window.location.replace(
      `${window.location.protocol}//${dashed}.sslip.io${portPart}${window.location.pathname}${window.location.search}`
    );
    return;
  }

  const SONGS = window.ANIME_SONGS || [];
  const LYRICS = window.ANIME_LYRICS || [];
  const SONG_BY_ID = new Map(SONGS.map((s) => [s.id, s]));
  const LYRIC_SONGS = LYRICS
    .map((l) => {
      const song = SONG_BY_ID.get(l.songId);
      return song ? { ...song, lyric: l } : null;
    })
    .filter(Boolean);

  // State
  const state = {
    mode: "both",       // 'both' | 'anime' | 'song'
    count: 20,          // number or 'all'
    startPos: "start",  // 'start' | 'random'
    queue: [],
    reserve: [],
    currentIndex: 0,
    totalRounds: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    hintsUsed: 0,
    roundEnded: false,
    history: [],
    ytReady: false,
    player: null,
    isPlaying: false,
    isAdPlaying: false,
    mutedForAd: false,
    adWatchTimer: null,
    pendingVideoId: null,
    replacingBroken: false,
    brokenIds: new Set(),
    seenByMode: {
      normal: new Set(JSON.parse(sessionStorage.getItem("anime_quiz_seen_normal") || "[]")),
      lyrics: new Set(JSON.parse(sessionStorage.getItem("anime_quiz_seen_lyrics") || "[]")),
    },
    bestScore: Number(localStorage.getItem("anime_quiz_best_score") || 0),
  };

  // Elements
  const $ = (id) => document.getElementById(id);
  const startScreen = $("startScreen");
  const gameScreen = $("gameScreen");
  const resultScreen = $("resultScreen");

  const bestScoreBadge = $("bestScoreBadge");
  const totalSongCount = $("totalSongCount");
  const openListBtn = $("openListBtn");
  const logoBtn = $("logoBtn");

  const modeGroup = $("modeGroup");
  const modeHintText = $("modeHintText");
  const lyricsCountText = $("lyricsCountText");
  const countGroup = $("countGroup");
  const startPosGroup = $("startPosGroup");
  const startGameBtn = $("startGameBtn");

  const roundLabel = $("roundLabel");
  const modeBadge = $("modeBadge");
  const progressFill = $("progressFill");
  const scoreDisplay = $("scoreDisplay");
  const comboDisplay = $("comboDisplay");

  const videoStage = document.querySelector(".video-stage");
  const stageCover = $("stageCover");
  const vinylDisc = $("vinylDisc");
  const adLoaderRing = $("adLoaderRing");
  const eqBars = $("eqBars");
  const playerStatusText = $("playerStatusText");

  const playPauseBtn = $("playPauseBtn");
  const restartBtn = $("restartBtn");
  const jumpBtn = $("jumpBtn");
  const volumeSlider = $("volumeSlider");

  const lyricPromptCard = $("lyricPromptCard");
  const lyricJpLine = $("lyricJpLine");
  const lyricReadingLine = $("lyricReadingLine");
  const lyricTransLine = $("lyricTransLine");

  const hint1Btn = $("hint1Btn");
  const hint2Btn = $("hint2Btn");
  const hint3Btn = $("hint3Btn");
  const hintBox = $("hintBox");

  const answerForm = $("answerForm");
  const answerInput = $("answerInput");
  const submitBtn = $("submitBtn");
  const giveUpBtn = $("giveUpBtn");
  const feedbackBanner = $("feedbackBanner");

  const revealPanel = $("revealPanel");
  const revealMatchBadge = $("revealMatchBadge");
  const revealTagBadge = $("revealTagBadge");
  const revealAnime = $("revealAnime");
  const revealSong = $("revealSong");
  const revealArtist = $("revealArtist");
  const revealYtLink = $("revealYtLink");
  const nextBtn = $("nextBtn");

  const resultTitle = $("resultTitle");
  const finalScore = $("finalScore");
  const finalAccuracy = $("finalAccuracy");
  const finalCorrect = $("finalCorrect");
  const finalCombo = $("finalCombo");
  const playAgainBtn = $("playAgainBtn");
  const retryWrongBtn = $("retryWrongBtn");
  const backHomeBtn = $("backHomeBtn");
  const reviewList = $("reviewList");

  const listModal = $("listModal");
  const modalBackdrop = $("modalBackdrop");
  const closeListBtn = $("closeListBtn");
  const modalCount = $("modalCount");
  const searchInput = $("searchInput");
  const songListContainer = $("songListContainer");
  const toastEl = $("toast");

  // Init counts
  totalSongCount.textContent = SONGS.length;
  if (lyricsCountText) lyricsCountText.textContent = LYRIC_SONGS.length;
  openListBtn.textContent = `곡 목록 (${SONGS.length})`;
  modalCount.textContent = SONGS.length;
  bestScoreBadge.textContent = `최고 점수 ${state.bestScore}`;

  // ---------- Utility: Toast ----------
  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 3000);
  }

  // ---------- Utility: Shuffle ----------
  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  // ---------- Utility: Korean Chosung ----------
  const CHOSUNG = [
    "ㄱ","ㄲ","ㄴ","ㄷ","ㄸ","ㄹ","ㅁ","ㅂ","ㅃ","ㅅ",
    "ㅆ","ㅇ","ㅈ","ㅉ","ㅊ","ㅋ","ㅌ","ㅍ","ㅎ"
  ];
  function toChosung(text) {
    // Take main Korean/English part before parenthesis for cleaner hint
    const clean = text.replace(/\([^)]*\)/g, "").trim() || text;
    let out = "";
    for (const ch of clean) {
      const code = ch.charCodeAt(0);
      if (code >= 0xac00 && code <= 0xd7a3) {
        out += CHOSUNG[Math.floor((code - 0xac00) / 588)];
      } else if (/[a-zA-Z0-9]/.test(ch)) {
        out += ch;
      } else if (ch === " ") {
        out += " ";
      }
    }
    return out.trim() || clean.slice(0, 3) + "...";
  }

  // ---------- Utility: Answer Matching ----------
  function normalize(str) {
    return (str || "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\s\-_!?:;.,'"~`☆♡♥×✕♪♫・·/\\()\[\]{}<>〈〉「」『』【】*#&+^%$@]/g, "");
  }

  function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    let curr = new Array(n + 1);
    for (let i = 1; i <= m; i++) {
      curr[0] = i;
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      [prev, curr] = [curr, prev];
    }
    return prev[n];
  }

  function matchesAliasList(inputNorm, aliases) {
    if (!inputNorm) return false;
    for (const alias of aliases) {
      const target = normalize(alias);
      if (!target) continue;
      if (inputNorm === target) return true;

      // Allow minor typo tolerance for longer inputs
      const maxLen = Math.max(inputNorm.length, target.length);
      const minLen = Math.min(inputNorm.length, target.length);
      if (minLen >= 5 && Math.abs(inputNorm.length - target.length) <= 2) {
        const dist = levenshtein(inputNorm, target);
        if ((maxLen >= 9 && dist <= 2) || (maxLen >= 5 && dist <= 1)) {
          return true;
        }
      }

      // If user typed full title + extra (e.g., "토라도라 오렌지"), check if target >= 3 chars is contained
      if (target.length >= 3 && inputNorm.length > target.length && inputNorm.includes(target)) {
        return true;
      }
    }
    return false;
  }

  function evaluateAnswer(rawInput, song) {
    const norm = normalize(rawInput);
    if (!norm) return { ok: false, kind: null };

    if (state.mode === "lyrics" && song.lyric) {
      const lyricHit = matchesAliasList(norm, song.lyric.answers);
      return lyricHit ? { ok: true, kind: "lyrics" } : { ok: false, kind: null };
    }

    const animeHit = matchesAliasList(norm, song.animeAliases);
    const songHit = matchesAliasList(norm, song.songAliases);

    if (state.mode === "anime") {
      return animeHit ? { ok: true, kind: "anime" } : { ok: false, kind: songHit ? "wrong-mode-song" : null };
    }
    if (state.mode === "song") {
      return songHit ? { ok: true, kind: "song" } : { ok: false, kind: animeHit ? "wrong-mode-anime" : null };
    }

    // mode === 'both'
    if (animeHit && songHit) return { ok: true, kind: "both" };
    if (animeHit) return { ok: true, kind: "anime" };
    if (songHit) return { ok: true, kind: "song" };
    return { ok: false, kind: null };
  }

  // ---------- Screen Switching ----------
  function showScreen(screen) {
    [startScreen, gameScreen, resultScreen].forEach((s) => s.classList.remove("active"));
    screen.classList.add("active");
  }

  // ---------- Segmented Controls ----------
  function bindSegGroup(groupEl, onChange) {
    groupEl.addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      groupEl.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      onChange(btn.dataset.value);
    });
  }

  bindSegGroup(modeGroup, (val) => {
    state.mode = val;
    if (modeHintText) {
      modeHintText.classList.toggle("hidden", val !== "lyrics");
    }
  });
  bindSegGroup(countGroup, (val) => (state.count = val === "all" ? "all" : Number(val)));
  bindSegGroup(startPosGroup, (val) => (state.startPos = val));

  // ---------- YouTube IFrame API ----------
  window.onYouTubeIframeAPIReady = () => {
    state.ytReady = true;
    createPlayer();
  };

  function createPlayer() {
    if (state.player || !state.ytReady) return;
    state.player = new YT.Player("ytPlayer", {
      host: "https://www.youtube-nocookie.com",
      width: "0",
      height: "0",
      videoId: state.pendingVideoId || SONGS[0]?.id || "",
      playerVars: {
        autoplay: 0,
        controls: 1,
        fs: 0,
        disablekb: 1,
        rel: 0,
        modestbranding: 1,
        playsinline: 1,
        start: 0.5,
        origin: window.location.origin,
      },
      events: {
        onReady: () => {
          state.player.setVolume(Number(volumeSlider.value));
          if (state.pendingVideoId) {
            loadCurrentSong();
          }
        },
        onStateChange: (event) => {
          checkAdAndSyncUi(event.data);
        },
        onError: (event) => {
          const cur = state.queue[state.currentIndex];
          if (!cur || state.roundEnded || state.replacingBroken) return;
          state.replacingBroken = true;
          state.brokenIds.add(cur.id);
          showToast(`재생 제한 영상(코드 ${event.data})이라 다른 곡으로 교체합니다.`);
          replaceBrokenSong();
        },
      },
    });
  }

  function detectAdOrLoading() {
    if (!state.player) return true;
    const song = state.queue[state.currentIndex];
    if (!song) return false;
    try {
      const vd = typeof state.player.getVideoData === "function" ? state.player.getVideoData() : null;
      const currentVid = vd && vd.video_id ? vd.video_id : "";
      if (currentVid && currentVid !== song.id) return true;
      const dur = typeof state.player.getDuration === "function" ? state.player.getDuration() : 0;
      // Pre-roll ads are typically 5s~60s (or report 0 during transition), while anime OP/EDs are 75s+
      if (!dur || dur < 65) return true;
    } catch (_) {
      return true;
    }
    return false;
  }

  function setLoadingUi(text, isAd = false) {
    vinylDisc.classList.remove("spinning");
    eqBars.classList.remove("playing");
    if (adLoaderRing) adLoaderRing.classList.remove("hidden");
    playerStatusText.textContent = text;
    playerStatusText.classList.toggle("loading-ad", isAd);
  }

  function clearLoadingUi() {
    if (adLoaderRing) adLoaderRing.classList.add("hidden");
    playerStatusText.classList.remove("loading-ad");
  }

  function checkAdAndSyncUi(forcedState = null) {
    if (!state.player) return;
    const pState =
      forcedState !== null
        ? forcedState
        : typeof state.player.getPlayerState === "function"
        ? state.player.getPlayerState()
        : -1;

    const isAdOrNotReady = detectAdOrLoading();
    state.isAdPlaying = isAdOrNotReady;

    if (isAdOrNotReady) {
      if (!state.mutedForAd && typeof state.player.mute === "function") {
        state.player.mute();
        state.mutedForAd = true;
      }
      state.isPlaying = false;
      setLoadingUi("로딩 중...", true);
      return;
    }

    // Real song confirmed (duration >= 65s & matching video_id): restore sound
    if (state.mutedForAd && typeof state.player.unMute === "function") {
      state.player.unMute();
      state.player.setVolume(Number(volumeSlider.value));
      state.mutedForAd = false;
    }

    if (pState === YT.PlayerState.PLAYING) {
      state.isPlaying = true;
      clearLoadingUi();
      vinylDisc.classList.add("spinning");
      eqBars.classList.add("playing");
      playPauseBtn.textContent = "⏸ 일시정지";
      playerStatusText.textContent = "노래가 재생 중입니다... 🎧";
    } else if (pState === YT.PlayerState.PAUSED) {
      state.isPlaying = false;
      clearLoadingUi();
      vinylDisc.classList.remove("spinning");
      eqBars.classList.remove("playing");
      playPauseBtn.textContent = "▶ 재생";
      playerStatusText.textContent = "일시정지됨";
    } else if (pState === YT.PlayerState.BUFFERING || pState === YT.PlayerState.UNSTARTED) {
      setLoadingUi("로딩 중...", false);
    } else if (pState === YT.PlayerState.ENDED) {
      state.isPlaying = false;
      clearLoadingUi();
      vinylDisc.classList.remove("spinning");
      eqBars.classList.remove("playing");
      playPauseBtn.textContent = "▶ 다시 재생";
      playerStatusText.textContent = "재생 완료 — 다시 듣기 버튼을 눌러보세요";
    }
  }

  function startAdWatcher() {
    stopAdWatcher();
    state.adWatchTimer = setInterval(() => {
      if (!gameScreen.classList.contains("active")) return;
      checkAdAndSyncUi();
    }, 150);
  }

  function stopAdWatcher() {
    if (state.adWatchTimer) {
      clearInterval(state.adWatchTimer);
      state.adWatchTimer = null;
    }
    if (state.mutedForAd && state.player && typeof state.player.unMute === "function") {
      state.player.unMute();
      state.mutedForAd = false;
    }
  }

  function replaceBrokenSong() {
    // Pull a replacement from reserve if available
    let replacement = null;
    while (state.reserve.length > 0) {
      const candidate = state.reserve.shift();
      if (!state.brokenIds.has(candidate.id)) {
        replacement = candidate;
        break;
      }
    }
    if (replacement) {
      state.queue[state.currentIndex] = replacement;
      state.replacingBroken = false;
      markSongSeen(replacement);
      loadCurrentSong();
    } else {
      state.replacingBroken = false;
      // No reserve left, skip to next
      state.queue.splice(state.currentIndex, 1);
      state.totalRounds = state.queue.length;
      if (state.currentIndex >= state.queue.length) {
        finishGame();
      } else {
        setupRound();
      }
    }
  }

  function markSongSeen(song) {
    if (!song) return;
    const bucket = state.mode === "lyrics" ? "lyrics" : "normal";
    state.seenByMode[bucket].add(song.id);
    try {
      sessionStorage.setItem(`anime_quiz_seen_${bucket}`, JSON.stringify([...state.seenByMode[bucket]]));
    } catch (_) {}
  }

  function buildNonRepeatingPool(sourceList) {
    // 1. Deduplicate by (anime + song) key
    const uniqueMap = new Map();
    for (const s of sourceList) {
      if (state.brokenIds.has(s.id)) continue;
      const key = `${s.anime.trim().toLowerCase()}::${s.song.trim().toLowerCase()}`;
      if (!uniqueMap.has(key)) uniqueMap.set(key, s);
    }
    const uniqueList = [...uniqueMap.values()];

    // 2. Prioritize songs not yet played in this session
    const bucket = state.mode === "lyrics" ? "lyrics" : "normal";
    const seen = state.seenByMode[bucket];
    const unseen = shuffle(uniqueList.filter((s) => !seen.has(s.id)));
    const alreadySeen = shuffle(uniqueList.filter((s) => seen.has(s.id)));

    const desiredCount = state.count === "all" ? uniqueList.length : Math.min(state.count, uniqueList.length);
    if (unseen.length < desiredCount) {
      // Reset seen history once we've cycled through almost the entire playlist, keeping current unseen first
      seen.clear();
      try {
        sessionStorage.removeItem(`anime_quiz_seen_${bucket}`);
      } catch (_) {}
    }
    return [...unseen, ...alreadySeen];
  }

  // ---------- Game Flow ----------
  function startGame(customList = null) {
    const sourceList = state.mode === "lyrics" ? LYRIC_SONGS : SONGS;
    const pool = customList ? shuffle(customList) : buildNonRepeatingPool(sourceList);

    const desired = customList
      ? pool.length
      : state.count === "all"
      ? pool.length
      : Math.min(state.count, pool.length);

    state.queue = pool.slice(0, desired);
    state.reserve = pool.slice(desired);
    state.totalRounds = state.queue.length;
    state.currentIndex = 0;
    state.score = 0;
    state.combo = 0;
    state.maxCombo = 0;
    state.history = [];

    const modeLabels = {
      both: "애니 · 노래 모두",
      anime: "애니 이름만",
      song: "노래 제목만",
      lyrics: "🔥 가사 맞히기 (상위)",
    };
    modeBadge.textContent = modeLabels[state.mode];

    const placeholders = {
      both: "애니 이름 또는 노래 제목을 입력하세요... (Enter)",
      anime: "애니 이름을 입력하세요... (Enter)",
      song: "노래 제목을 입력하세요... (Enter)",
      lyrics: "빈칸에 들어갈 가사(발음 · 뜻 · 원문)를 입력하세요... (Enter)",
    };
    answerInput.placeholder = placeholders[state.mode];

    if (state.mode === "lyrics") {
      hint1Btn.textContent = "힌트 1 · 제목 / 해석";
      hint2Btn.textContent = "힌트 2 · 초성 / 글자수";
    } else {
      hint1Btn.textContent = "힌트 1 · 가수 / 구분";
      hint2Btn.textContent = "힌트 2 · 초성 보기";
    }

    showScreen(gameScreen);
    setupRound();
  }

  function renderLyricCard(song, revealed = false) {
    if (state.mode !== "lyrics" || !song.lyric) {
      lyricPromptCard.classList.add("hidden");
      return;
    }
    const l = song.lyric;
    const blankHtml = revealed
      ? `<span class="lyric-blank solved">${escapeHtml(l.answerDisplay)}</span>`
      : `<span class="lyric-blank">____</span>`;

    lyricJpLine.innerHTML = `${escapeHtml(l.before)}${blankHtml}${escapeHtml(l.after)}`;
    lyricReadingLine.innerHTML = `발음: ${escapeHtml(l.readingBefore)} ${blankHtml} ${escapeHtml(l.readingAfter)}`;
    lyricTransLine.innerHTML = `해석: ${escapeHtml(l.translationBefore)} ${blankHtml} ${escapeHtml(l.translationAfter)}`;
    lyricTransLine.classList.toggle("hidden", !revealed);
    lyricPromptCard.classList.remove("hidden");
  }

  function setupRound() {
    const song = state.queue[state.currentIndex];
    if (!song) {
      finishGame();
      return;
    }

    state.roundEnded = false;
    state.replacingBroken = false;
    state.hintsUsed = 0;
    markSongSeen(song);

    // HUD
    roundLabel.textContent = `${state.currentIndex + 1} / ${state.totalRounds}`;
    progressFill.style.width = `${((state.currentIndex) / state.totalRounds) * 100}%`;
    scoreDisplay.textContent = state.score;
    comboDisplay.textContent = state.combo;

    // Reset Cover & Hints & UI
    renderLyricCard(song, false);
    if (videoStage) videoStage.classList.add("yt-hidden");
    stageCover.classList.remove("revealed", "peek");
    setLoadingUi("노래를 불러오는 중...", false);
    startAdWatcher();

    [hint1Btn, hint2Btn, hint3Btn].forEach((b) => (b.disabled = false));
    hintBox.innerHTML = "";
    hintBox.classList.add("hidden");

    feedbackBanner.classList.add("hidden");
    feedbackBanner.className = "feedback-banner hidden";
    revealPanel.classList.add("hidden");

    answerInput.value = "";
    answerInput.disabled = false;
    submitBtn.disabled = false;
    giveUpBtn.disabled = false;
    answerInput.focus({ preventScroll: true });

    state.pendingVideoId = song.id;
    loadCurrentSong();
  }

  function getStartSeconds() {
    if (state.startPos === "random") {
      return Math.floor(30 + Math.random() * 30);
    }
    return 0.5;
  }

  function loadCurrentSong() {
    const song = state.queue[state.currentIndex];
    if (!song) return;
    if (!state.player || typeof state.player.loadVideoById !== "function") {
      createPlayer();
      return;
    }
    // Mute first before loading so any pre-roll ad starts completely silent
    if (typeof state.player.mute === "function") {
      state.player.mute();
      state.mutedForAd = true;
    }
    setLoadingUi("로딩 중...", true);
    const startSeconds = getStartSeconds();
    state.player.loadVideoById({ videoId: song.id, startSeconds });
  }

  // ---------- Hints ----------
  function useHint(level) {
    if (state.roundEnded) return;
    const song = state.queue[state.currentIndex];
    if (!song) return;

    state.hintsUsed++;
    hintBox.classList.remove("hidden");

    if (level === 1) {
      hint1Btn.disabled = true;
      const line = document.createElement("div");
      if (state.mode === "lyrics" && song.lyric) {
        lyricTransLine.classList.remove("hidden");
        line.innerHTML = `<strong>곡 정보:</strong> ${escapeHtml(song.anime)} — ${escapeHtml(song.song)} (${escapeHtml(song.artist)}) · 가사 해석이 공개되었습니다!`;
      } else {
        line.innerHTML = `<strong>가수 / 구분:</strong> ${escapeHtml(song.artist)} · ${escapeHtml(song.tag)}`;
      }
      hintBox.appendChild(line);
    } else if (level === 2) {
      hint2Btn.disabled = true;
      const line = document.createElement("div");
      if (state.mode === "lyrics" && song.lyric) {
        const koAnswer = song.lyric.answers.find((a) => /[가-힣]/.test(a)) || song.lyric.answers[0];
        line.innerHTML = `<strong>초성 / 글자수 힌트:</strong> [${escapeHtml(toChosung(koAnswer))}] (${koAnswer.replace(/\s/g, "").length}글자)`;
      } else {
        line.innerHTML = `<strong>초성 힌트:</strong> 애니 [${escapeHtml(toChosung(song.anime))}] / 노래 [${escapeHtml(toChosung(song.song))}]`;
      }
      hintBox.appendChild(line);
    } else if (level === 3) {
      hint3Btn.disabled = true;
      if (videoStage) videoStage.classList.remove("yt-hidden");
      stageCover.classList.add("peek");
      const line = document.createElement("div");
      line.innerHTML = `<strong>영상 힌트:</strong> 화면 블러를 살짝 걷어냈습니다!`;
      hintBox.appendChild(line);
    }
    answerInput.focus({ preventScroll: true });
  }

  hint1Btn.addEventListener("click", () => useHint(1));
  hint2Btn.addEventListener("click", () => useHint(2));
  hint3Btn.addEventListener("click", () => useHint(3));

  // ---------- Answer Handling ----------
  answerForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (state.roundEnded) {
      goNextRound();
      return;
    }
    const val = answerInput.value.trim();
    if (!val) return;

    const song = state.queue[state.currentIndex];
    const res = evaluateAnswer(val, song);

    if (res.ok) {
      handleCorrect(song, res.kind, val);
    } else {
      answerInput.classList.remove("shake");
      void answerInput.offsetWidth;
      answerInput.classList.add("shake");

      feedbackBanner.classList.remove("hidden", "correct");
      feedbackBanner.classList.add("wrong");
      if (res.kind === "wrong-mode-song") {
        feedbackBanner.textContent = "노래 제목은 맞지만, 현재 '애니 이름만' 모드입니다!";
      } else if (res.kind === "wrong-mode-anime") {
        feedbackBanner.textContent = "애니 이름은 맞지만, 현재 '노래 제목만' 모드입니다!";
      } else {
        feedbackBanner.textContent = `아쉽네요! "${val}" — 다시 시도하거나 힌트를 사용해보세요.`;
      }
      answerInput.select();
    }
  });

  function handleCorrect(song, kind, userInput) {
    state.roundEnded = true;
    state.combo++;
    if (state.combo > state.maxCombo) state.maxCombo = state.combo;

    const isHard = state.mode === "lyrics";
    const base = Math.max(isHard ? 60 : 40, (isHard ? 150 : 100) - state.hintsUsed * (isHard ? 30 : 20));
    const comboBonus = Math.min(isHard ? 75 : 50, (state.combo - 1) * (isHard ? 15 : 10));
    const bothBonus = kind === "both" ? 30 : 0;
    const gained = base + comboBonus + bothBonus;
    state.score += gained;

    scoreDisplay.textContent = state.score;
    comboDisplay.textContent = state.combo;

    const kindText =
      kind === "lyrics"
        ? "🔥 가사 빈칸 적중! (상위 1.5×)"
        : kind === "both"
        ? "애니 + 노래 둘 다 적중! (+30 보너스)"
        : kind === "anime"
        ? "애니 이름 정답!"
        : "노래 제목 정답!";

    feedbackBanner.classList.remove("hidden", "wrong");
    feedbackBanner.classList.add("correct");
    feedbackBanner.textContent = `정답! ${kindText} (+${gained}점)`;

    state.history.push({ song, correct: true, kind, userInput, gained });
    showReveal(song, true, kindText);
  }

  giveUpBtn.addEventListener("click", () => {
    if (state.roundEnded) return;
    const song = state.queue[state.currentIndex];
    state.roundEnded = true;
    state.combo = 0;
    comboDisplay.textContent = 0;

    feedbackBanner.classList.remove("hidden", "correct");
    feedbackBanner.classList.add("wrong");
    feedbackBanner.textContent = "정답을 공개합니다. 다음 곡에서 만회해보세요!";

    state.history.push({ song, correct: false, kind: null, userInput: "", gained: 0 });
    showReveal(song, false, "오답 / 패스");
  });

  function showReveal(song, isHit, badgeText) {
    renderLyricCard(song, true);
    if (videoStage) videoStage.classList.remove("yt-hidden");
    stageCover.classList.add("revealed");
    answerInput.disabled = true;
    submitBtn.disabled = true;
    giveUpBtn.disabled = true;
    [hint1Btn, hint2Btn, hint3Btn].forEach((b) => (b.disabled = true));

    revealMatchBadge.textContent = badgeText;
    revealMatchBadge.className = `match-badge ${isHit ? "hit" : "miss"}`;
    revealTagBadge.textContent = song.tag;
    revealAnime.textContent = song.anime;
    revealSong.textContent = `♪ ${song.song}`;
    revealArtist.textContent = song.artist;
    revealYtLink.href = `https://www.youtube.com/watch?v=${song.id}`;

    nextBtn.textContent =
      state.currentIndex + 1 >= state.totalRounds ? "결과 보기 (Enter) →" : "다음 곡 (Enter) →";

    revealPanel.classList.remove("hidden");
    nextBtn.focus();
  }

  function goNextRound() {
    state.currentIndex++;
    if (state.currentIndex >= state.totalRounds) {
      finishGame();
    } else {
      setupRound();
    }
  }

  nextBtn.addEventListener("click", goNextRound);

  // Enter to advance when round ended
  document.addEventListener("keydown", (e) => {
    if (!gameScreen.classList.contains("active")) return;
    if (e.key === "Enter" && state.roundEnded && document.activeElement !== nextBtn) {
      e.preventDefault();
      goNextRound();
    }
  });

  // ---------- Audio Controls ----------
  playPauseBtn.addEventListener("click", () => {
    if (!state.player) return;
    if (state.isPlaying) {
      state.player.pauseVideo();
    } else {
      state.player.playVideo();
    }
  });

  restartBtn.addEventListener("click", () => {
    if (!state.player) return;
    state.player.seekTo(0, true);
    state.player.playVideo();
  });

  jumpBtn.addEventListener("click", () => {
    if (!state.player || typeof state.player.getCurrentTime !== "function") return;
    const now = state.player.getCurrentTime() || 0;
    state.player.seekTo(now + 15, true);
    state.player.playVideo();
  });

  volumeSlider.addEventListener("input", () => {
    if (state.player && typeof state.player.setVolume === "function") {
      state.player.setVolume(Number(volumeSlider.value));
    }
  });

  // ---------- Finish & Results ----------
  function finishGame() {
    stopAdWatcher();
    if (state.player && typeof state.player.stopVideo === "function") {
      state.player.stopVideo();
    }
    progressFill.style.width = "100%";

    const correctCount = state.history.filter((h) => h.correct).length;
    const total = state.history.length || 1;
    const acc = Math.round((correctCount / total) * 100);

    if (state.score > state.bestScore) {
      state.bestScore = state.score;
      localStorage.setItem("anime_quiz_best_score", String(state.bestScore));
      bestScoreBadge.textContent = `최고 점수 ${state.bestScore}`;
    }

    if (acc >= 90) resultTitle.textContent = "진정한 애니송 마스터! 🏆";
    else if (acc >= 70) resultTitle.textContent = "엄청난 실력이에요! 🔥";
    else if (acc >= 40) resultTitle.textContent = "좋아요! 꽤 많이 아시네요 🎵";
    else resultTitle.textContent = "다음엔 더 많이 맞혀봐요! 💪";

    finalScore.textContent = `${state.score}점`;
    finalAccuracy.textContent = `${acc}%`;
    finalCorrect.textContent = `${correctCount} / ${total}`;
    finalCombo.textContent = `${state.maxCombo}콤보`;

    const wrongSongs = state.history.filter((h) => !h.correct).map((h) => h.song);
    if (wrongSongs.length > 0) {
      retryWrongBtn.classList.remove("hidden");
      retryWrongBtn.textContent = `틀린 곡만 다시 풀기 (${wrongSongs.length}곡)`;
      retryWrongBtn.onclick = () => startGame(wrongSongs);
    } else {
      retryWrongBtn.classList.add("hidden");
    }

    reviewList.innerHTML = state.history
      .map(
        (item, idx) => `
      <div class="review-item ${item.correct ? "ok" : "fail"}">
        <div class="review-main">
          <strong>${idx + 1}. ${escapeHtml(item.song.anime)}</strong>
          <span>${escapeHtml(item.song.song)} · ${escapeHtml(item.song.artist)} (${escapeHtml(item.song.tag)})${item.song.lyric ? ` · 가사: ${escapeHtml(item.song.lyric.answerDisplay)}` : ""}</span>
        </div>
        <div class="review-right">
          <span class="match-badge ${item.correct ? "hit" : "miss"}">${item.correct ? "정답" : "오답"}</span>
          <a class="ghost-btn" href="https://www.youtube.com/watch?v=${item.song.id}" target="_blank" rel="noopener">↗</a>
        </div>
      </div>`
      )
      .join("");

    showScreen(resultScreen);
  }

  // Navigation
  startGameBtn.addEventListener("click", () => startGame());
  playAgainBtn.addEventListener("click", () => startGame());
  backHomeBtn.addEventListener("click", () => {
    stopAdWatcher();
    if (state.player && typeof state.player.stopVideo === "function") state.player.stopVideo();
    showScreen(startScreen);
  });
  logoBtn.addEventListener("click", () => {
    stopAdWatcher();
    if (state.player && typeof state.player.stopVideo === "function") state.player.stopVideo();
    showScreen(startScreen);
  });

  // ---------- Song List Modal ----------
  function renderSongList(filter = "") {
    const q = filter.trim().toLowerCase();
    const filtered = q
      ? SONGS.filter(
          (s) =>
            s.anime.toLowerCase().includes(q) ||
            s.song.toLowerCase().includes(q) ||
            s.artist.toLowerCase().includes(q) ||
            s.animeAliases.some((a) => a.toLowerCase().includes(q)) ||
            s.songAliases.some((a) => a.toLowerCase().includes(q))
        )
      : SONGS;

    songListContainer.innerHTML = filtered
      .map(
        (s) => `
      <div class="song-row">
        <div class="song-row-info">
          <strong>${s.index}. ${escapeHtml(s.anime)}</strong>
          <span>${escapeHtml(s.song)} · ${escapeHtml(s.artist)} [${escapeHtml(s.tag)}]</span>
        </div>
        <a class="ghost-btn" href="https://www.youtube.com/watch?v=${s.id}" target="_blank" rel="noopener">듣기 ↗</a>
      </div>`
      )
      .join("");
  }

  openListBtn.addEventListener("click", () => {
    listModal.classList.remove("hidden");
    searchInput.value = "";
    renderSongList("");
    searchInput.focus();
  });

  function closeModal() {
    listModal.classList.add("hidden");
  }
  closeListBtn.addEventListener("click", closeModal);
  modalBackdrop.addEventListener("click", closeModal);
  searchInput.addEventListener("input", () => renderSongList(searchInput.value));

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
})();
