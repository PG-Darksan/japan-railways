/* ==========================================================================
   日本鉄道大鑑 — Japan Railway Atlas
   Main Interactive Application Logic
   ========================================================================== */

(function () {
  "use strict";

  const RAILWAYS = window.RAILWAYS_DATA || [];
  const REGIONS = window.RAILWAY_REGIONS || [];
  const ERAS = window.RAILWAY_ERAS || [];
  const TIMELINE = window.RAILWAY_TIMELINE || [];
  const GLOSSARY = window.RAILWAY_GLOSSARY || [];
  const QUIZ = window.RAILWAY_QUIZ || [];
  const VIDEOS = window.RAILWAY_VIDEOS || [];

  const VIDEO_BY_ID = Object.create(null);
  const VIDEO_BY_KEY = Object.create(null);
  VIDEOS.forEach((v) => {
    VIDEO_BY_ID[v.id] = v;
    VIDEO_BY_KEY[`${v.section}:${v.targetId}`] = v;
  });

  const CAT_LABELS = {
    all: "すべて",
    shinkansen: "新幹線",
    jr: "JR幹線・特急",
    private: "大手私鉄",
    subway: "地下鉄・モノレール",
    local: "ローカル・観光鉄道"
  };

  const VIDEO_GROUPS = [
    { id: "all", label: "すべて" },
    { id: "overview", label: "総合" },
    { id: "shinkansen", label: "新幹線" },
    { id: "jr", label: "JR幹線・特急" },
    { id: "private", label: "大手私鉄" },
    { id: "subway", label: "地下鉄・モノレール" },
    { id: "local", label: "ローカル・観光" },
    { id: "region", label: "全国8地方" },
    { id: "era", label: "7つの時代" },
    { id: "timeline", label: "155年年表" },
    { id: "glossary", label: "仕組み・技術" },
    { id: "quiz", label: "鉄道検定" }
  ];

  /* Application State */
  const state = {
    activeRegionMap: "kanto",
    category: "all",
    regionFilter: "all",
    operatorFilter: "all",
    searchQuery: "",
    selectedLineId: RAILWAYS[0] ? RAILWAYS[0].id : null,
    selectedServiceIdx: 0,
    detailMode: "diagram", // "diagram" | "matrix" | "history" | "video"
    highlightedStationName: null,
    tripFromIdx: 0,
    tripToIdx: 1,
    activeEra: "all", // "all" or era.id
    activeTimelineTag: "all",
    quizIndex: 0,
    quizScore: 0,
    quizAnswered: false,
    videoGroup: "all",
    videoSearch: "",
    videoVisibleLimit: 16,
    modalVideoId: null,
    modalPlaylist: []
  };

  /* Utility: Safe HTML escaping */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function norm(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/\s+/g, "")
      .replace(/[ー－‐―]/g, "-");
  }

  function getLineById(id) {
    return RAILWAYS.find((l) => l.id === id) || RAILWAYS[0];
  }

  function getVideo(section, targetId) {
    return VIDEO_BY_KEY[`${section}:${String(targetId)}`] || null;
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, "0")}`;
  }

  function pauseAllVideos(exceptEl) {
    document.querySelectorAll("video").forEach((v) => {
      if (exceptEl && v === exceptEl) return;
      if (!v.paused) {
        try {
          v.pause();
        } catch (_) {
          // ignore
        }
      }
    });
  }

  function createVideoElement(video, autoplay) {
    const v = document.createElement("video");
    v.className = "inline-video-el";
    v.controls = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.preload = "metadata";
    if (video.poster) v.poster = video.poster;

    const src = document.createElement("source");
    src.src = video.src;
    src.type = "video/mp4";
    v.appendChild(src);

    if (video.vtt) {
      const tr = document.createElement("track");
      tr.kind = "subtitles";
      tr.srclang = "ja";
      tr.label = "日本語字幕";
      tr.src = video.vtt;
      v.appendChild(tr);
    }

    v.addEventListener("play", () => pauseAllVideos(v));
    if (autoplay) {
      const p = v.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    }
    return v;
  }

  function buildInlineVideoCardHtml(video, compactLabel) {
    if (!video) return "";
    const dur = formatDuration(video.duration);
    return `
      <div class="inline-video-card" data-inline-video-id="${esc(video.id)}">
        <div class="inline-video-preview">
          <button type="button" class="inline-video-thumb-btn" data-inline-play aria-label="${esc(video.title)}を再生">
            <img class="inline-video-thumb" src="${esc(video.poster)}" alt="" loading="lazy" decoding="async" />
            <span class="inline-video-play-ring" aria-hidden="true">▶</span>
            <span class="inline-video-dur">${esc(dur)}</span>
          </button>
          <div class="inline-video-info">
            <div class="inline-video-meta">
              <span class="inline-video-badge">▶ ${esc(compactLabel || "解説ショート動画")}</span>
              <span class="inline-video-submeta mono">${esc(dur)} ・ 音声・字幕付</span>
            </div>
            <div class="inline-video-title">${esc(video.title)}</div>
            <div class="inline-video-actions">
              <button type="button" class="inline-video-btn" data-inline-play>▶ ここで再生</button>
              <button type="button" class="inline-video-btn is-ghost" data-modal-play="${esc(video.id)}">シアターで拡大</button>
            </div>
          </div>
        </div>
        <div class="inline-video-stage" hidden>
          <div class="inline-video-mount"></div>
          <div class="inline-video-stage-bar">
            <span>${esc(video.title)}</span>
            <button type="button" class="inline-video-close" data-inline-close>閉じる</button>
          </div>
        </div>
      </div>
    `;
  }

  function bindInlineVideoCards(root) {
    if (!root) return;
    root.querySelectorAll(".inline-video-card[data-inline-video-id]").forEach((card) => {
      if (card.dataset.videoBound === "1") return;
      card.dataset.videoBound = "1";
      const vidId = card.dataset.inlineVideoId;
      const video = VIDEO_BY_ID[vidId];
      if (!video) return;
      const stage = card.querySelector(".inline-video-stage");
      const mount = card.querySelector(".inline-video-mount");
      let videoEl = null;

      const openInline = () => {
        if (!stage || !mount) return;
        if (!videoEl) {
          videoEl = createVideoElement(video, true);
          mount.innerHTML = "";
          mount.appendChild(videoEl);
        } else {
          pauseAllVideos(videoEl);
          const p = videoEl.play();
          if (p && typeof p.catch === "function") p.catch(() => {});
        }
        stage.hidden = false;
      };

      const closeInline = () => {
        if (videoEl && !videoEl.paused) {
          try {
            videoEl.pause();
          } catch (_) {}
        }
        if (stage) stage.hidden = true;
      };

      card.querySelectorAll("[data-inline-play]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (stage && !stage.hidden) {
            closeInline();
          } else {
            openInline();
          }
        });
      });

      const closeBtn = card.querySelector("[data-inline-close]");
      if (closeBtn) closeBtn.addEventListener("click", closeInline);

      card.querySelectorAll("[data-modal-play]").forEach((btn) => {
        btn.addEventListener("click", () => {
          closeInline();
          openVideoModal(btn.dataset.modalPlay);
        });
      });
    });
  }

  function getStopStatus(station, serviceIdx) {
    const ch = (station.stopPattern || "S").charAt(serviceIdx) || "S";
    if (ch === "S") return "stop";
    if (ch === "M") return "some";
    return "pass";
  }

  function getStopLabel(status) {
    if (status === "stop") return "停車";
    if (status === "some") return "一部停車";
    return "通過";
  }

  /* ========================================================================
     0. Hero Stats & Mobile Navigation
     ======================================================================== */
  function initHeroStats() {
    const linesEl = document.getElementById("stat-lines-count");
    const stationsEl = document.getElementById("stat-stations-count");
    const videosEl = document.getElementById("stat-videos-count");
    const headingCountEl = document.getElementById("videos-heading-count");
    const totalStations = RAILWAYS.reduce((sum, l) => sum + l.stations.length, 0);
    if (linesEl) linesEl.innerHTML = `${RAILWAYS.length}<small>路線</small>`;
    if (stationsEl) stationsEl.innerHTML = `${totalStations.toLocaleString("ja-JP")}<small>駅</small>`;
    if (videosEl && VIDEOS.length > 0) videosEl.innerHTML = `${VIDEOS.length}<small>本</small>`;
    if (headingCountEl && VIDEOS.length > 0) headingCountEl.textContent = String(VIDEOS.length);

    const heroPlayBtn = document.getElementById("hero-overview-play-btn");
    if (heroPlayBtn) {
      if (VIDEOS.length === 0) {
        const bar = document.getElementById("hero-video-bar");
        if (bar) bar.hidden = true;
      } else {
        heroPlayBtn.addEventListener("click", () => {
          const ov = VIDEO_BY_ID["overview-japan-railways"] || VIDEOS[0];
          if (ov) openVideoModal(ov.id);
        });
      }
    }
  }

  function initMobileMenu() {
    const btn = document.getElementById("mobile-menu-btn");
    const nav = document.getElementById("site-nav");
    if (!btn || !nav) return;

    btn.addEventListener("click", () => {
      const open = nav.classList.toggle("is-open");
      btn.setAttribute("aria-expanded", String(open));
      btn.setAttribute("aria-label", open ? "メニューを閉じる" : "メニューを開く");
    });

    nav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        nav.classList.remove("is-open");
        btn.setAttribute("aria-expanded", "false");
      });
    });
  }

  /* ========================================================================
     1. Nationwide Quick Search (Lines, Stations, Prefectures)
     ======================================================================== */
  function initGlobalSearch() {
    const form = document.getElementById("hero-search-form");
    const input = document.getElementById("global-search-input");
    const clearBtn = document.getElementById("global-search-clear");
    const dropdown = document.getElementById("global-search-dropdown");
    const wrap = document.getElementById("hero-search-wrap");

    if (!form || !input || !dropdown) return;

    function computeMatches(rawQuery) {
      const q = norm(rawQuery);
      if (!q) return [];
      const results = [];

      // 1) Matching railway lines
      for (const line of RAILWAYS) {
        const hay = norm(
          `${line.name} ${line.kana} ${line.en} ${line.operator} ${line.section} ${line.services.map((s) => s.name).join(" ")}`
        );
        if (hay.includes(q)) {
          results.push({
            type: "line",
            lineId: line.id,
            stationName: null,
            color: line.color,
            title: line.name,
            sub: `${line.operator} ｜ ${line.section}`,
            badge: CAT_LABELS[line.category] || "路線"
          });
        }
      }

      // 2) Matching stations & prefectures
      for (const line of RAILWAYS) {
        for (const st of line.stations) {
          const hay = norm(`${st.name} ${st.kana} ${st.pref} ${st.code} ${st.transfers}`);
          if (hay.includes(q)) {
            results.push({
              type: "station",
              lineId: line.id,
              stationName: st.name,
              color: line.color,
              title: `${st.name}駅`,
              sub: `${line.name}（${st.pref}・${st.kana}）`,
              badge: st.pref
            });
          }
          if (results.length >= 24) break;
        }
        if (results.length >= 24) break;
      }

      return results.slice(0, 18);
    }

    function renderDropdown(rawQuery) {
      const q = rawQuery.trim();
      if (clearBtn) clearBtn.classList.toggle("is-visible", q.length > 0);
      if (!q) {
        dropdown.classList.remove("is-open");
        dropdown.innerHTML = "";
        return;
      }

      const matches = computeMatches(q);
      if (matches.length === 0) {
        dropdown.innerHTML = `<div class="search-empty">「${esc(q)}」に一致する路線・駅は見つかりませんでした。別の駅名や都道府県名をお試しください。</div>`;
        dropdown.classList.add("is-open");
        return;
      }

      dropdown.innerHTML = matches
        .map(
          (m, idx) => `
          <button
            type="button"
            class="search-result-item"
            role="option"
            data-idx="${idx}"
            data-line-id="${esc(m.lineId)}"
            data-station="${esc(m.stationName || "")}"
          >
            <span class="sri-left">
              <span class="sri-bar" style="background:${esc(m.color)}"></span>
              <span style="min-width:0;">
                <span class="sri-title">${esc(m.title)}</span>
                <span class="sri-sub" style="display:block;">${esc(m.sub)}</span>
              </span>
            </span>
            <span class="sri-badge">${esc(m.badge)}</span>
          </button>
        `
        )
        .join("");

      dropdown.classList.add("is-open");
    }

    function jumpToResult(lineId, stationName) {
      dropdown.classList.remove("is-open");
      state.category = "all";
      state.regionFilter = "all";
      state.operatorFilter = "all";
      state.searchQuery = "";
      syncExplorerFilterControls();
      selectLine(lineId, stationName || null);
      const explorerEl = document.getElementById("explorer");
      if (explorerEl) explorerEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    input.addEventListener("input", () => renderDropdown(input.value));
    input.addEventListener("focus", () => {
      if (input.value.trim()) renderDropdown(input.value);
    });

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        input.value = "";
        renderDropdown("");
        input.focus();
      });
    }

    dropdown.addEventListener("click", (e) => {
      const btn = e.target.closest(".search-result-item");
      if (!btn) return;
      jumpToResult(btn.dataset.lineId, btn.dataset.station || null);
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      const matches = computeMatches(q);
      if (matches.length > 0) {
        jumpToResult(matches[0].lineId, matches[0].stationName);
      } else {
        renderDropdown(q);
      }
    });

    document.addEventListener("click", (e) => {
      if (wrap && !wrap.contains(e.target)) {
        dropdown.classList.remove("is-open");
      }
    });

    document.querySelectorAll(".quick-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const kw = chip.dataset.quick || "";
        input.value = kw;
        const matches = computeMatches(kw);
        if (matches.length > 0) {
          jumpToResult(matches[0].lineId, matches[0].stationName);
        } else {
          renderDropdown(kw);
        }
      });
    });
  }

  /* ========================================================================
     2. Nationwide Region Map (8 Regions SVG + Info Panel)
     ======================================================================== */
  function initRegionMap() {
    const svg = document.getElementById("japan-region-svg");
    const quickWrap = document.getElementById("region-quick-btns");
    if (!svg || !quickWrap) return;

    // Render quick buttons
    quickWrap.innerHTML = REGIONS.map(
      (r) => `
      <button
        type="button"
        class="region-mini-btn ${r.id === state.activeRegionMap ? "is-active" : ""}"
        data-region="${esc(r.id)}"
      >
        ${esc(r.name)}
      </button>
    `
    ).join("");

    function setRegion(regionId) {
      state.activeRegionMap = regionId;
      svg.querySelectorAll(".map-region-group").forEach((g) => {
        g.classList.toggle("is-active", g.dataset.region === regionId);
      });
      quickWrap.querySelectorAll(".region-mini-btn").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.region === regionId);
      });
      renderRegionDetail(regionId);
    }

    svg.querySelectorAll(".map-region-group").forEach((g) => {
      g.addEventListener("click", () => setRegion(g.dataset.region));
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setRegion(g.dataset.region);
        }
      });
    });

    quickWrap.addEventListener("click", (e) => {
      const btn = e.target.closest(".region-mini-btn");
      if (!btn) return;
      setRegion(btn.dataset.region);
    });

    renderRegionDetail(state.activeRegionMap);
  }

  function renderRegionDetail(regionId) {
    const card = document.getElementById("region-detail-card");
    const reg = REGIONS.find((r) => r.id === regionId) || REGIONS[0];
    if (!card || !reg) return;

    const regionLines = RAILWAYS.filter(
      (l) => l.region === reg.id || (Array.isArray(l.regions) && l.regions.includes(reg.id))
    );
    const regionVideo = getVideo("region", reg.id);

    card.innerHTML = `
      <div>
        <div class="region-head-bar" style="border-bottom-color:${esc(reg.color)}">
          <div>
            <div class="region-en">${esc(reg.en)}</div>
            <h3 class="region-name">${esc(reg.name)}エリアの鉄道</h3>
          </div>
          <span class="region-count-badge">${regionLines.length}路線収録</span>
        </div>
        <p class="region-opened" style="margin-top:10px;">鉄道史の始まり：${esc(reg.opened)}</p>
        <p class="region-summary" style="margin-top:8px;">${esc(reg.highlight)}</p>

        ${buildInlineVideoCardHtml(regionVideo, `${reg.name}エリア解説動画`)}

        <div class="region-meta-block" style="margin-top:14px;">
          <span class="region-meta-label">対象都道府県（${reg.prefs.length}）</span>
          <div class="tag-list">
            ${reg.prefs.map((p) => `<span class="tag-chip">${esc(p)}</span>`).join("")}
          </div>
        </div>

        <div class="region-meta-block" style="margin-top:14px;">
          <span class="region-meta-label">主要ターミナル駅</span>
          <div class="tag-list">
            ${reg.hubs.map((h) => `<span class="tag-chip">${esc(h)}駅</span>`).join("")}
          </div>
        </div>

        <div class="region-meta-block" style="margin-top:14px;">
          <span class="region-meta-label">この地方を通る収録路線（クリックで停車駅へ）</span>
          <div class="region-line-preview">
            ${regionLines
              .map(
                (l) => `
              <button type="button" class="region-line-link" data-jump-line="${esc(l.id)}">
                <span class="rll-left">
                  <span class="rll-dot" style="background:${esc(l.color)}"></span>
                  <span class="rll-name">${esc(l.name)}</span>
                </span>
                <span class="rll-op">${esc(l.operator)}</span>
              </button>
            `
              )
              .join("")}
          </div>
        </div>
      </div>

      <button type="button" class="btn-primary" id="region-filter-apply-btn" data-region="${esc(reg.id)}">
        ${esc(reg.name)}エリアの路線で絞り込む ↓
      </button>
    `;

    bindInlineVideoCards(card);

    card.querySelectorAll("[data-jump-line]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.category = "all";
        state.regionFilter = reg.id;
        state.operatorFilter = "all";
        state.searchQuery = "";
        syncExplorerFilterControls();
        selectLine(btn.dataset.jumpLine, null);
        document.getElementById("explorer").scrollIntoView({ behavior: "smooth" });
      });
    });

    const applyBtn = document.getElementById("region-filter-apply-btn");
    if (applyBtn) {
      applyBtn.addEventListener("click", () => {
        state.category = "all";
        state.regionFilter = reg.id;
        state.operatorFilter = "all";
        state.searchQuery = "";
        syncExplorerFilterControls();
        renderLineCatalog(true);
        document.getElementById("explorer").scrollIntoView({ behavior: "smooth" });
      });
    }
  }

  /* ========================================================================
     3. Explorer: Filters, Catalog, Stopping Pattern Visualizer & Trip Checker
     ======================================================================== */
  function initExplorer() {
    // Populate category counts
    const cats = ["all", "shinkansen", "jr", "private", "subway", "local"];
    cats.forEach((c) => {
      const el = document.getElementById(`cnt-${c}`);
      if (!el) return;
      const count = c === "all" ? RAILWAYS.length : RAILWAYS.filter((l) => l.category === c).length;
      el.textContent = `(${count})`;
    });

    // Populate operator select
    const opSelect = document.getElementById("operator-filter-select");
    if (opSelect) {
      const ops = Array.from(new Set(RAILWAYS.map((l) => l.operator)));
      opSelect.innerHTML =
        `<option value="all">すべての鉄道会社（${ops.length}事業者）</option>` +
        ops.map((op) => `<option value="${esc(op)}">${esc(op)}</option>`).join("");
    }

    // Category tabs
    const catTabs = document.getElementById("category-tabs");
    if (catTabs) {
      catTabs.addEventListener("click", (e) => {
        const btn = e.target.closest(".cat-tab");
        if (!btn) return;
        state.category = btn.dataset.cat;
        syncExplorerFilterControls();
        renderLineCatalog(true);
      });
    }

    // Search / Region / Operator filters
    const filterInput = document.getElementById("line-filter-input");
    const regionSelect = document.getElementById("region-filter-select");

    if (filterInput) {
      filterInput.addEventListener("input", () => {
        state.searchQuery = filterInput.value;
        renderLineCatalog(true);
      });
    }
    if (regionSelect) {
      regionSelect.addEventListener("change", () => {
        state.regionFilter = regionSelect.value;
        renderLineCatalog(true);
      });
    }
    if (opSelect) {
      opSelect.addEventListener("change", () => {
        state.operatorFilter = opSelect.value;
        renderLineCatalog(true);
      });
    }

    renderLineCatalog(false);
    renderLineDetail();
  }

  function syncExplorerFilterControls() {
    document.querySelectorAll("#category-tabs .cat-tab").forEach((btn) => {
      const active = btn.dataset.cat === state.category;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    const regionSelect = document.getElementById("region-filter-select");
    const opSelect = document.getElementById("operator-filter-select");
    const filterInput = document.getElementById("line-filter-input");
    if (regionSelect) regionSelect.value = state.regionFilter;
    if (opSelect) opSelect.value = state.operatorFilter;
    if (filterInput) filterInput.value = state.searchQuery;
  }

  function getFilteredLines() {
    const q = norm(state.searchQuery);
    return RAILWAYS.filter((line) => {
      if (state.category !== "all" && line.category !== state.category) return false;
      if (state.regionFilter !== "all") {
        const inReg =
          line.region === state.regionFilter ||
          (Array.isArray(line.regions) && line.regions.includes(state.regionFilter));
        if (!inReg) return false;
      }
      if (state.operatorFilter !== "all" && line.operator !== state.operatorFilter) return false;
      if (q) {
        const lineHay = norm(
          `${line.name} ${line.kana} ${line.en} ${line.operator} ${line.section} ${line.services.map((s) => s.name).join(" ")}`
        );
        const stMatch = line.stations.some((st) => norm(`${st.name} ${st.kana} ${st.pref}`).includes(q));
        if (!lineHay.includes(q) && !stMatch) return false;
      }
      return true;
    });
  }

  function renderLineCatalog(autoSelectFirstIfMissing) {
    const listEl = document.getElementById("line-list");
    const statusEl = document.getElementById("explorer-count-status");
    const countLabel = document.getElementById("catalog-count-label");
    if (!listEl) return;

    const filtered = getFilteredLines();
    if (statusEl) statusEl.textContent = `表示中：${filtered.length}路線`;
    if (countLabel) countLabel.textContent = `${filtered.length} / ${RAILWAYS.length}`;

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="search-empty">条件に一致する路線が見つかりません。フィルタをリセットしてお試しください。</div>`;
      return;
    }

    if (autoSelectFirstIfMissing && !filtered.some((l) => l.id === state.selectedLineId)) {
      selectLine(filtered[0].id, null, false);
    }

    listEl.innerHTML = filtered
      .map((line) => {
        const active = line.id === state.selectedLineId;
        return `
          <button
            type="button"
            class="line-card-btn ${active ? "is-active" : ""}"
            data-line-id="${esc(line.id)}"
            aria-pressed="${active ? "true" : "false"}"
          >
            <span class="line-color-stripe" style="background:${esc(line.color)}"></span>
            <span class="line-card-body">
              <span class="line-card-top">
                <span class="line-card-name">${esc(line.name)}</span>
                <span class="line-card-op">${esc(line.operator)}</span>
              </span>
              <span class="line-card-section" style="display:block;">${esc(line.section)}</span>
              <span class="line-card-meta">
                <span>${line.openedYear}年開業</span>
                <span>${line.lengthKm.toFixed(1)}km</span>
                <span>${line.stations.length}駅</span>
              </span>
            </span>
          </button>
        `;
      })
      .join("");

    listEl.querySelectorAll(".line-card-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectLine(btn.dataset.lineId, null, true);
        if (window.innerWidth <= 1040) {
          const panel = document.getElementById("line-detail-panel");
          if (panel) panel.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });
  }

  function selectLine(lineId, highlightStation, rerenderCatalog = true) {
    const line = getLineById(lineId);
    if (!line) return;
    state.selectedLineId = line.id;
    state.selectedServiceIdx = 0;
    state.detailMode = "diagram";
    state.highlightedStationName = highlightStation || null;
    state.tripFromIdx = 0;
    state.tripToIdx = Math.max(0, line.stations.length - 1);

    if (rerenderCatalog) {
      renderLineCatalog(false);
    }
    renderLineDetail();

    // Scroll highlighted station into view if jumped from search
    if (highlightStation) {
      window.setTimeout(() => {
        const hl = document.querySelector(".station-row.is-highlighted");
        if (hl) {
          hl.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 120);
    }
  }

  function renderLineDetail() {
    const panel = document.getElementById("line-detail-panel");
    const line = getLineById(state.selectedLineId);
    if (!panel || !line) return;

    const activeService = line.services[state.selectedServiceIdx] || line.services[0];
    const lineVideo = getVideo("line", line.id);

    panel.innerHTML = `
      <div class="signboard-accent-bar" style="background:${esc(line.color)}"></div>
      <div class="line-signboard">
        <div class="signboard-top">
          <div>
            <div class="signboard-badges">
              <span class="line-code-badge" style="background:${esc(line.color)}">${esc(line.code)}</span>
              <span class="operator-pill">${esc(line.operator)}</span>
              <span class="scope-pill">${esc(line.stationScope)}</span>
            </div>
            <h3 class="signboard-title">${esc(line.name)}</h3>
            <div class="signboard-sub">${esc(line.en)} / ${esc(line.kana)}</div>
            <div class="signboard-section">区間：${esc(line.section)}</div>
          </div>
          ${
            lineVideo
              ? `<button type="button" class="signboard-video-btn" id="signboard-video-btn" data-video-id="${esc(lineVideo.id)}">▶ 解説動画（${esc(formatDuration(lineVideo.duration))}）</button>`
              : ""
          }
        </div>

        <p class="signboard-summary">${esc(line.summary)}</p>

        <div class="spec-grid">
          <div class="spec-box">
            <span class="spec-label">開業年・歴史</span>
            <span class="spec-val">${esc(line.openedDate)}</span>
          </div>
          <div class="spec-box">
            <span class="spec-label">営業キロ</span>
            <span class="spec-val mono">${line.lengthKm.toFixed(1)} km</span>
          </div>
          <div class="spec-box">
            <span class="spec-label">軌間（線路幅）</span>
            <span class="spec-val">${esc(line.gauge)}</span>
          </div>
          <div class="spec-box">
            <span class="spec-label">電化方式</span>
            <span class="spec-val">${esc(line.electrification)}</span>
          </div>
        </div>
      </div>

      <div class="detail-body">
        <div class="detail-mode-bar">
          <div class="mode-tabs" role="tablist" aria-label="詳細表示切替">
            <button type="button" class="mode-tab ${state.detailMode === "diagram" ? "is-active" : ""}" data-mode="diagram" role="tab" aria-selected="${state.detailMode === "diagram"}">
              停車駅路線図（${line.stations.length}駅）
            </button>
            <button type="button" class="mode-tab ${state.detailMode === "matrix" ? "is-active" : ""}" data-mode="matrix" role="tab" aria-selected="${state.detailMode === "matrix"}">
              全種別・停車一覧表
            </button>
            <button type="button" class="mode-tab ${state.detailMode === "history" ? "is-active" : ""}" data-mode="history" role="tab" aria-selected="${state.detailMode === "history"}">
              路線の歴史年表（${line.history.length}）
            </button>
            ${
              lineVideo
                ? `<button type="button" class="mode-tab ${state.detailMode === "video" ? "is-active" : ""}" data-mode="video" role="tab" aria-selected="${state.detailMode === "video"}">
                    ▶ 解説動画（${esc(formatDuration(lineVideo.duration))}）
                  </button>`
                : ""
            }
          </div>
        </div>

        <div id="detail-mode-content">
          ${renderDetailModeContent(line, activeService, lineVideo)}
        </div>
      </div>
    `;

    // Bind signboard quick video modal button
    const sbVidBtn = document.getElementById("signboard-video-btn");
    if (sbVidBtn) {
      sbVidBtn.addEventListener("click", () => {
        const lineIds = VIDEOS.filter((v) => v.section === "line").map((v) => v.id);
        openVideoModal(sbVidBtn.dataset.videoId, lineIds);
      });
    }

    // Mount inline player when on video tab
    if (state.detailMode === "video" && lineVideo) {
      const mount = document.getElementById("line-video-tab-mount");
      if (mount) {
        mount.innerHTML = "";
        mount.appendChild(createVideoElement(lineVideo, false));
      }
      const openModalBtn = document.getElementById("line-video-modal-open");
      if (openModalBtn) {
        openModalBtn.addEventListener("click", () => {
          pauseAllVideos();
          const lineIds = VIDEOS.filter((v) => v.section === "line").map((v) => v.id);
          openVideoModal(lineVideo.id, lineIds);
        });
      }
    }

    // Bind mode switch tabs
    panel.querySelectorAll(".mode-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        pauseAllVideos();
        state.detailMode = btn.dataset.mode;
        renderLineDetail();
      });
    });

    // Bind service pills
    panel.querySelectorAll(".service-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        state.selectedServiceIdx = parseInt(pill.dataset.svcIdx, 10) || 0;
        renderLineDetail();
      });
    });

    // Bind 2-station trip checker selects
    const fromSel = document.getElementById("trip-from-select");
    const toSel = document.getElementById("trip-to-select");
    if (fromSel && toSel) {
      const updateTrip = () => {
        state.tripFromIdx = parseInt(fromSel.value, 10);
        state.tripToIdx = parseInt(toSel.value, 10);
        const resEl = document.getElementById("trip-result-box");
        if (resEl) resEl.innerHTML = buildTripResultHtml(line, state.tripFromIdx, state.tripToIdx);
      };
      fromSel.addEventListener("change", updateTrip);
      toSel.addEventListener("change", updateTrip);
    }
  }

  function renderDetailModeContent(line, activeService, lineVideo) {
    if (state.detailMode === "matrix") {
      return renderStoppingMatrixHtml(line);
    }
    if (state.detailMode === "history") {
      return renderLineHistoryHtml(line);
    }
    if (state.detailMode === "video" && lineVideo) {
      return `
        <div class="line-video-tab-wrap">
          <div id="line-video-tab-mount"></div>
          <p class="line-video-tab-caption">${esc(lineVideo.summary)}</p>
          <button type="button" class="btn-secondary" id="line-video-modal-open">シアターモーダルで大きく再生</button>
        </div>
      `;
    }
    return renderDiagramHtml(line, activeService);
  }

  function buildTripResultHtml(line, fromIdx, toIdx) {
    const stA = line.stations[fromIdx];
    const stB = line.stations[toIdx];
    if (!stA || !stB) return "";
    if (fromIdx === toIdx) {
      return `<span>出発駅と到着駅に異なる駅を選択すると、区間距離と停車する最速種別を表示</span>`;
    }

    const start = Math.min(fromIdx, toIdx);
    const end = Math.max(fromIdx, toIdx);
    const sectionCount = end - start;
    const dist =
      stA.km != null && stB.km != null ? `${Math.abs(stB.km - stA.km).toFixed(1)} km` : "—";

    // Find services that stop (or partially stop) at BOTH stations
    const usableFull = [];
    const usableSome = [];
    line.services.forEach((svc, idx) => {
      const sA = getStopStatus(stA, idx);
      const sB = getStopStatus(stB, idx);
      if (sA === "stop" && sB === "stop") {
        usableFull.push({ svc, idx });
      } else if (sA !== "pass" && sB !== "pass") {
        usableSome.push({ svc, idx });
      }
    });

    let recHtml = "";
    if (usableFull.length > 0) {
      const fastest = usableFull[0];
      let stopsBetween = 0;
      for (let i = start + 1; i < end; i++) {
        if (getStopStatus(line.stations[i], fastest.idx) === "stop") stopsBetween++;
      }
      recHtml = `<span>最速利用種別：<strong style="color:${esc(fastest.svc.color)}">${esc(fastest.svc.name)}</strong>（途中停車 ${stopsBetween}駅）</span>`;
    } else if (usableSome.length > 0) {
      recHtml = `<span>利用可能種別：<strong>${esc(usableSome[0].svc.name)}</strong>（一部列車停車・時刻要確認）</span>`;
    } else {
      recHtml = `<span>系統が分岐する区間、または途中駅での乗換が必要</span>`;
    }

    return `
      <span>区間：<strong>${esc(stA.name)} → ${esc(stB.name)}</strong></span>
      <span>営業キロ目安：<strong class="mono">${dist}</strong></span>
      <span>収録区間駅数：<strong class="mono">${sectionCount}駅間</strong></span>
      ${recHtml}
    `;
  }

  function renderDiagramHtml(line, activeService) {
    const svcIdx = state.selectedServiceIdx;
    const stopCount = line.stations.filter((st) => getStopStatus(st, svcIdx) === "stop").length;
    const someCount = line.stations.filter((st) => getStopStatus(st, svcIdx) === "some").length;

    const servicePillsHtml = line.services
      .map((svc, idx) => {
        const isActive = idx === svcIdx;
        const style = isActive
          ? `background:${esc(svc.color)};border-color:${esc(svc.color)};color:#ffffff;`
          : `color:${esc(svc.color)};border-color:${esc(svc.color)};`;
        return `
          <button
            type="button"
            class="service-pill ${isActive ? "is-active" : ""}"
            data-svc-idx="${idx}"
            style="${style}"
          >
            <span class="service-pill-dot"></span>
            ${esc(svc.name)}
          </button>
        `;
      })
      .join("");

    const stOptionsHtml = (selectedIdx) =>
      line.stations
        .map(
          (st, idx) =>
            `<option value="${idx}" ${idx === selectedIdx ? "selected" : ""}>${esc(st.name)}（${esc(st.pref)}）</option>`
        )
        .join("");

    const rowsHtml = line.stations
      .map((st) => {
        const status = getStopStatus(st, svcIdx);
        const isHl = state.highlightedStationName && st.name === state.highlightedStationName;
        const trackColor = status === "pass" ? "#cfc7b8" : activeService.color || line.color;
        const nodeBorderColor =
          status === "stop"
            ? activeService.color || line.color
            : status === "some"
            ? "#c24126"
            : "#a69c8b";

        return `
          <div class="station-row is-${status} ${isHl ? "is-highlighted" : ""}">
            <div class="st-km-col">
              <span>${st.km != null ? st.km.toFixed(1) : "--"}</span>
              <span style="font-size:0.65rem;opacity:0.75;">km</span>
            </div>
            <div class="st-track-col">
              <span class="st-track-line" style="background:${esc(line.color)};opacity:${status === "pass" ? "0.35" : "0.9"};"></span>
              <span class="st-node" style="border-color:${esc(nodeBorderColor)};"></span>
            </div>
            <div class="st-info-col">
              <div class="st-header-line">
                ${st.code ? `<span class="st-code" style="border-color:${esc(line.color)}">${esc(st.code)}</span>` : ""}
                <span class="st-name">${esc(st.name)}</span>
                <span class="st-kana">${esc(st.kana)}</span>
                <span class="st-pref">${esc(st.pref)}</span>
                <span class="st-stop-badge ${status}">${esc(getStopLabel(status))}</span>
              </div>
              <div class="st-meta-line">
                ${st.opened ? `<span class="mono">${st.opened}年開業</span>` : ""}
                ${st.transfers && st.transfers !== "なし" ? `<span class="st-transfers"><strong>乗換：</strong>${esc(st.transfers)}</span>` : ""}
              </div>
              ${st.note ? `<p class="st-note">${esc(st.note)}</p>` : ""}
            </div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="service-bar">
        <div class="service-bar-head">
          <span class="service-bar-title">列車種別を切り替えて「止まる駅」を確認</span>
          <div class="service-legend">
            <span class="legend-item"><span class="legend-dot stop" style="background:${esc(activeService.color)}"></span>停車（${stopCount}駅）</span>
            ${someCount > 0 ? `<span class="legend-item"><span class="legend-dot some"></span>一部停車（${someCount}駅）</span>` : ""}
            <span class="legend-item"><span class="legend-dot pass"></span>通過</span>
          </div>
        </div>
        <div class="service-pills">${servicePillsHtml}</div>
        <div class="service-note">
          <strong style="color:${esc(activeService.color)}">${esc(activeService.name)}：</strong>${esc(activeService.note)}
        </div>
      </div>

      <div class="trip-checker">
        <div class="trip-checker-head">
          <span>2駅間の停車駅・距離チェッカー</span>
          <span class="mono" style="font-size:0.74rem;color:var(--ink-muted);">出発駅 → 到着駅</span>
        </div>
        <div class="trip-checker-grid">
          <select id="trip-from-select" class="filter-select" aria-label="出発駅を選択">
            ${stOptionsHtml(state.tripFromIdx)}
          </select>
          <span class="trip-arrow" aria-hidden="true">→</span>
          <select id="trip-to-select" class="filter-select" aria-label="到着駅を選択">
            ${stOptionsHtml(state.tripToIdx)}
          </select>
        </div>
        <div class="trip-result" id="trip-result-box">
          ${buildTripResultHtml(line, state.tripFromIdx, state.tripToIdx)}
        </div>
      </div>

      <div class="route-diagram" aria-label="${esc(line.name)}の停車駅路線図">
        ${rowsHtml}
      </div>
    `;
  }

  function renderStoppingMatrixHtml(line) {
    const headerServices = line.services
      .map(
        (svc) => `
        <th class="center">
          <span style="display:inline-block;padding:2px 8px;border-radius:4px;background:${esc(svc.color)};color:#fff;font-size:0.75rem;">
            ${esc(svc.name)}
          </span>
        </th>
      `
      )
      .join("");

    const bodyRows = line.stations
      .map((st) => {
        const cells = line.services
          .map((svc, idx) => {
            const status = getStopStatus(st, idx);
            if (status === "stop") {
              return `<td class="center"><span class="mtx-mark stop" style="background:${esc(svc.color)}" title="停車">●</span></td>`;
            }
            if (status === "some") {
              return `<td class="center"><span class="mtx-mark some" style="color:${esc(svc.color)}" title="一部停車">▲</span></td>`;
            }
            return `<td class="center"><span class="mtx-mark pass" title="通過">レ</span></td>`;
          })
          .join("");

        return `
          <tr>
            <td class="mono" style="font-size:0.76rem;color:var(--ink-muted);white-space:nowrap;">${st.km != null ? st.km.toFixed(1) + " km" : "—"}</td>
            <td style="white-space:nowrap;">
              <strong>${esc(st.name)}</strong>
              <span style="font-size:0.73rem;color:var(--ink-muted);margin-left:5px;">${esc(st.pref)}</span>
            </td>
            ${cells}
            <td style="font-size:0.77rem;color:var(--ink-secondary);">${esc(st.transfers || "—")}</td>
          </tr>
        `;
      })
      .join("");

    return `
      <p style="font-size:0.83rem;color:var(--ink-muted);margin-bottom:12px;">
        凡例：<strong>● 停車</strong> ／ <strong>▲ 一部列車停車</strong> ／ <strong>レ 通過</strong>（標準的な定期列車の停車パターン）
      </p>
      <div class="matrix-wrap">
        <table class="matrix-table">
          <thead>
            <tr>
              <th>営業キロ</th>
              <th>駅名・所在地</th>
              ${headerServices}
              <th>主な乗換路線</th>
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    `;
  }

  function renderLineHistoryHtml(line) {
    return `
      <div class="line-history-list">
        ${line.history
          .map(
            (h) => `
          <div class="line-history-item" style="border-left-color:${esc(line.color)}">
            <span class="lh-year">${esc(h.year)}</span>
            <p class="lh-text">${esc(h.text)}</p>
          </div>
        `
          )
          .join("")}
      </div>
    `;
  }

  /* ========================================================================
     4. 155-Year Japanese Railway History Chronicle
     ======================================================================== */
  function initHistorySection() {
    const eraGrid = document.getElementById("era-grid");
    const tagWrap = document.getElementById("timeline-tag-btns");
    const showAllBtn = document.getElementById("timeline-show-all-btn");
    if (!eraGrid || !tagWrap) return;

    eraGrid.innerHTML = ERAS.map(
      (era) => `
      <button type="button" class="era-card-btn" data-era="${esc(era.id)}" role="tab" aria-selected="false">
        <span class="era-years">${esc(era.years)}</span>
        <span class="era-label">${esc(era.label)}</span>
      </button>
    `
    ).join("");

    const tags = ["all", ...Array.from(new Set(TIMELINE.map((t) => t.tag)))];
    tagWrap.innerHTML = tags
      .map(
        (tag) => `
      <button type="button" class="tl-tag-btn ${tag === "all" ? "is-active" : ""}" data-tag="${esc(tag)}">
        ${tag === "all" ? "全テーマ" : esc(tag)}
      </button>
    `
      )
      .join("");

    eraGrid.addEventListener("click", (e) => {
      const btn = e.target.closest(".era-card-btn");
      if (!btn) return;
      state.activeEra = btn.dataset.era;
      renderHistory();
    });

    tagWrap.addEventListener("click", (e) => {
      const btn = e.target.closest(".tl-tag-btn");
      if (!btn) return;
      state.activeTimelineTag = btn.dataset.tag;
      renderHistory();
    });

    if (showAllBtn) {
      showAllBtn.addEventListener("click", () => {
        state.activeEra = "all";
        state.activeTimelineTag = "all";
        renderHistory();
      });
    }

    // Default to showing all eras on initial load for full overview
    renderHistory();
  }

  function renderHistory() {
    const overviewBox = document.getElementById("era-overview-box");
    const listEl = document.getElementById("timeline-list");
    const showAllBtn = document.getElementById("timeline-show-all-btn");
    if (!overviewBox || !listEl) return;

    pauseAllVideos();

    document.querySelectorAll("#era-grid .era-card-btn").forEach((btn) => {
      const active = btn.dataset.era === state.activeEra;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    document.querySelectorAll("#timeline-tag-btns .tl-tag-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.tag === state.activeTimelineTag);
    });

    if (state.activeEra === "all") {
      const ovVideo = getVideo("overview", "top");
      overviewBox.innerHTML = `
        <h3>日本の鉄道 155年の全体像（1872〜2026）</h3>
        <p>上の7つの時代区分ボタンを選ぶと、各時代の詳細解説と該当する出来事だけを表示。今はすべての時代（全${TIMELINE.length}件）を表示中</p>
        ${buildInlineVideoCardHtml(ovVideo, "155年史ダイジェスト動画")}
      `;
      if (showAllBtn) showAllBtn.textContent = "全時代を表示中";
    } else {
      const era = ERAS.find((e) => e.id === state.activeEra);
      const eraVideo = era ? getVideo("era", era.id) : null;
      if (era) {
        overviewBox.innerHTML = `
          <h3>${esc(era.label)}（${esc(era.years)}）— ${esc(era.title)}</h3>
          <p>${esc(era.summary)}</p>
          ${buildInlineVideoCardHtml(eraVideo, `${era.label} 解説動画`)}
        `;
      }
      if (showAllBtn) showAllBtn.textContent = "全時代を一覧表示に戻す";
    }
    bindInlineVideoCards(overviewBox);

    const indexedItems = TIMELINE.map((t, idx) => ({ item: t, idx })).filter(({ item: t }) => {
      if (state.activeEra !== "all" && t.era !== state.activeEra) return false;
      if (state.activeTimelineTag !== "all" && t.tag !== state.activeTimelineTag) return false;
      return true;
    });

    if (indexedItems.length === 0) {
      listEl.innerHTML = `<div class="search-empty">選択した時代・テーマに該当する年表項目はありません。「全テーマ」または「全時代」をお試しください。</div>`;
      return;
    }

    const timelinePlaylist = indexedItems
      .map(({ idx }) => getVideo("timeline", idx))
      .filter(Boolean)
      .map((v) => v.id);

    listEl.innerHTML = indexedItems
      .map(({ item, idx }) => {
        const relLine = item.relatedLine ? RAILWAYS.find((l) => l.id === item.relatedLine) : null;
        const tlVideo = getVideo("timeline", idx);
        return `
          <article class="timeline-item">
            <div class="tl-top">
              <span class="tl-date">${esc(item.date)}</span>
              <span class="tl-tag">${esc(item.tag)}</span>
            </div>
            <h4 class="tl-title">${esc(item.title)}</h4>
            <p class="tl-text">${esc(item.text)}</p>
            ${
              tlVideo || relLine
                ? `
              <div class="tl-action">
                ${
                  tlVideo
                    ? `<button type="button" class="tl-video-btn" data-tl-video="${esc(tlVideo.id)}">▶ 動画で解説（${esc(formatDuration(tlVideo.duration))}）</button>`
                    : ""
                }
                ${
                  relLine
                    ? `<button type="button" class="tl-line-jump" data-tl-line="${esc(relLine.id)}">${esc(relLine.name)}の停車駅・路線図を見る →</button>`
                    : ""
                }
              </div>
            `
                : ""
            }
          </article>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-tl-video]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openVideoModal(btn.dataset.tlVideo, timelinePlaylist);
      });
    });

    listEl.querySelectorAll("[data-tl-line]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.category = "all";
        state.regionFilter = "all";
        state.operatorFilter = "all";
        state.searchQuery = "";
        syncExplorerFilterControls();
        selectLine(btn.dataset.tlLine, null);
        document.getElementById("explorer").scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  /* ========================================================================
     5. Railway Technology & Terminology Glossary
     ======================================================================== */
  function initGlossary() {
    const grid = document.getElementById("glossary-grid");
    if (!grid) return;

    grid.innerHTML = GLOSSARY.map((g, idx) => {
      const gVideo = getVideo("glossary", idx);
      return `
        <article class="glossary-card">
          <span class="glossary-tag">${esc(g.tag)}</span>
          <h3>${esc(g.term)}</h3>
          <p class="glossary-lead">${esc(g.lead)}</p>
          <p class="glossary-body">${esc(g.body)}</p>
          ${buildInlineVideoCardHtml(gVideo, "図解アニメーション動画")}
        </article>
      `;
    }).join("");

    bindInlineVideoCards(grid);
  }

  /* ========================================================================
     6. Japan Railway Quiz (12 Questions)
     ======================================================================== */
  function renderQuiz() {
    const shell = document.getElementById("quiz-shell");
    if (!shell || QUIZ.length === 0) return;

    pauseAllVideos();

    if (state.quizIndex >= QUIZ.length) {
      const ratio = state.quizScore / QUIZ.length;
      let rank = "見習い車掌";
      let msg = "路線図と155年史を見て再挑戦";
      if (ratio === 1) {
        rank = "名誉 鉄道博士（満点！）";
        msg = "全問正解。陸蒸気から整備新幹線・軌間まで把握している";
      } else if (ratio >= 0.75) {
        rank = "新幹線・特急 運転士級";
        msg = "主要路線と歴史トピックをよく把握している";
      } else if (ratio >= 0.5) {
        rank = "全国乗り鉄・旅人級";
        msg = "路線の停車駅や技術図鑑を見て、さらに上を目指す";
      }

      shell.innerHTML = `
        <div class="quiz-result-box">
          <span class="quiz-rank">認定称号：${esc(rank)}</span>
          <div class="quiz-score-big">${state.quizScore} / ${QUIZ.length} 問正解</div>
          <p style="color:var(--ink-secondary);max-width:520px;margin:0 auto 20px;">${esc(msg)}</p>
          <button type="button" class="btn-primary" id="quiz-retry-btn">もういちど挑戦する</button>
        </div>
      `;

      const retryBtn = document.getElementById("quiz-retry-btn");
      if (retryBtn) {
        retryBtn.addEventListener("click", () => {
          state.quizIndex = 0;
          state.quizScore = 0;
          state.quizAnswered = false;
          renderQuiz();
        });
      }
      return;
    }

    const item = QUIZ[state.quizIndex];
    const qVideo = getVideo("quiz", state.quizIndex);
    const pct = Math.round(((state.quizIndex + (state.quizAnswered ? 1 : 0)) / QUIZ.length) * 100);

    shell.innerHTML = `
      <div class="quiz-progress-bar">
        <span class="mono"><strong>Q.${state.quizIndex + 1}</strong> / ${QUIZ.length}</span>
        <span class="mono">現在の正解数：${state.quizScore}</span>
      </div>
      <div class="quiz-track">
        <div class="quiz-track-fill" style="width:${pct}%"></div>
      </div>
      <h3 class="quiz-question">${esc(item.q)}</h3>
      <div class="quiz-choices" id="quiz-choices">
        ${item.choices
          .map(
            (c, idx) => `
          <button type="button" class="quiz-choice-btn" data-choice="${idx}">
            ${String.fromCharCode(65 + idx)}. ${esc(c)}
          </button>
        `
          )
          .join("")}
      </div>
      <div class="quiz-feedback" id="quiz-feedback" aria-live="polite"></div>
      <div class="quiz-footer">
        <button type="button" class="btn-primary" id="quiz-next-btn" style="display:none;">
          ${state.quizIndex === QUIZ.length - 1 ? "結果を見る" : "次の問題へ →"}
        </button>
      </div>
    `;

    const choicesWrap = document.getElementById("quiz-choices");
    const feedback = document.getElementById("quiz-feedback");
    const nextBtn = document.getElementById("quiz-next-btn");

    choicesWrap.addEventListener("click", (e) => {
      if (state.quizAnswered) return;
      const btn = e.target.closest(".quiz-choice-btn");
      if (!btn) return;

      const picked = parseInt(btn.dataset.choice, 10);
      state.quizAnswered = true;
      const isRight = picked === item.answer;
      if (isRight) state.quizScore += 1;

      choicesWrap.querySelectorAll(".quiz-choice-btn").forEach((b, idx) => {
        b.disabled = true;
        if (idx === item.answer) b.classList.add("is-correct");
        else if (idx === picked) b.classList.add("is-wrong");
      });

      feedback.innerHTML = `
        <strong>${isRight ? "正解！" : "残念… 正解は「" + esc(item.choices[item.answer]) + "」"}</strong>
        <span>${esc(item.explain)}</span>
        ${buildInlineVideoCardHtml(qVideo, `Q.${state.quizIndex + 1} 解説ショート動画`)}
      `;
      bindInlineVideoCards(feedback);
      feedback.classList.add("is-visible");
      nextBtn.style.display = "inline-flex";
    });

    nextBtn.addEventListener("click", () => {
      pauseAllVideos();
      state.quizIndex += 1;
      state.quizAnswered = false;
      renderQuiz();
    });
  }

  /* ========================================================================
     7. Section 06: Short Explainer Video Theater Gallery & Global Modal
     ======================================================================== */
  function getFilteredVideos() {
    const q = norm(state.videoSearch);
    return VIDEOS.filter((v) => {
      if (state.videoGroup !== "all" && v.group !== state.videoGroup) return false;
      if (q) {
        const hay = norm(`${v.title} ${v.summary} ${v.categoryLabel} ${(v.topics || []).join(" ")}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function initVideoTheater() {
    const tabsEl = document.getElementById("video-group-tabs");
    const searchInput = document.getElementById("video-search-input");
    const moreBtn = document.getElementById("video-gallery-more-btn");
    const sectionEl = document.getElementById("videos");
    if (!tabsEl || !sectionEl) return;

    if (VIDEOS.length === 0) {
      sectionEl.hidden = true;
      return;
    }

    tabsEl.innerHTML = VIDEO_GROUPS.map((g) => {
      const count = g.id === "all" ? VIDEOS.length : VIDEOS.filter((v) => v.group === g.id).length;
      if (count === 0 && g.id !== "all") return "";
      const active = g.id === state.videoGroup;
      return `
        <button type="button" class="cat-tab ${active ? "is-active" : ""}" data-vgroup="${esc(g.id)}" role="tab" aria-selected="${active}">
          ${esc(g.label)} <span class="cat-count">(${count})</span>
        </button>
      `;
    }).join("");

    tabsEl.addEventListener("click", (e) => {
      const btn = e.target.closest(".cat-tab");
      if (!btn) return;
      state.videoGroup = btn.dataset.vgroup;
      state.videoVisibleLimit = state.videoGroup === "all" ? 16 : 48;
      tabsEl.querySelectorAll(".cat-tab").forEach((b) => {
        const act = b.dataset.vgroup === state.videoGroup;
        b.classList.toggle("is-active", act);
        b.setAttribute("aria-selected", String(act));
      });
      renderVideoGallery();
    });

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        state.videoSearch = searchInput.value;
        state.videoVisibleLimit = 48;
        renderVideoGallery();
      });
    }

    if (moreBtn) {
      moreBtn.addEventListener("click", () => {
        state.videoVisibleLimit += 24;
        renderVideoGallery();
      });
    }

    renderVideoGallery();
  }

  function renderVideoGallery() {
    const gridEl = document.getElementById("video-gallery-grid");
    const statusEl = document.getElementById("video-count-status");
    const moreWrap = document.getElementById("video-gallery-more-wrap");
    const moreBtn = document.getElementById("video-gallery-more-btn");
    if (!gridEl) return;

    const filtered = getFilteredVideos();
    const visible = filtered.slice(0, state.videoVisibleLimit);
    if (statusEl) statusEl.textContent = `表示中：${visible.length} / ${filtered.length}本`;

    if (filtered.length === 0) {
      gridEl.innerHTML = `<div class="search-empty" style="grid-column:1 / -1;">条件に一致する解説動画が見つかりません。別のキーワードやカテゴリをお試しください。</div>`;
      if (moreWrap) moreWrap.hidden = true;
      return;
    }

    const playlistIds = filtered.map((v) => v.id);
    gridEl.innerHTML = visible
      .map(
        (v) => `
      <button type="button" class="video-card" data-open-video="${esc(v.id)}" aria-label="${esc(v.title)}を再生">
        <span class="video-card-poster-wrap">
          <img class="video-card-poster" src="${esc(v.poster)}" alt="" loading="lazy" decoding="async" />
          <span class="video-card-cat">${esc(v.categoryLabel)}</span>
          <span class="video-card-play" aria-hidden="true">▶</span>
          <span class="video-card-dur">${esc(formatDuration(v.duration))}</span>
        </span>
        <span class="video-card-body">
          <span class="video-card-title">${esc(v.title)}</span>
          <span class="video-card-topics">
            ${(v.topics || []).slice(0, 3).map((tp) => `<span class="video-card-topic">#${esc(tp)}</span>`).join("")}
          </span>
        </span>
      </button>
    `
      )
      .join("");

    gridEl.querySelectorAll("[data-open-video]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openVideoModal(btn.dataset.openVideo, playlistIds);
      });
    });

    if (moreWrap && moreBtn) {
      const rem = filtered.length - visible.length;
      if (rem > 0) {
        moreWrap.hidden = false;
        moreBtn.textContent = `さらに動画を表示（残り${rem}本）`;
      } else {
        moreWrap.hidden = true;
      }
    }
  }

  function initVideoModal() {
    const modal = document.getElementById("video-modal");
    const backdrop = document.getElementById("video-modal-backdrop");
    const closeBtn = document.getElementById("video-modal-close");
    const prevBtn = document.getElementById("video-modal-prev");
    const nextBtn = document.getElementById("video-modal-next");
    if (!modal) return;

    if (backdrop) backdrop.addEventListener("click", closeVideoModal);
    if (closeBtn) closeBtn.addEventListener("click", closeVideoModal);

    if (prevBtn) {
      prevBtn.addEventListener("click", () => stepModalVideo(-1));
    }
    if (nextBtn) {
      nextBtn.addEventListener("click", () => stepModalVideo(1));
    }

    document.addEventListener("keydown", (e) => {
      if (modal.hidden) return;
      if (e.key === "Escape") {
        closeVideoModal();
      } else if (e.key === "ArrowLeft") {
        stepModalVideo(-1);
      } else if (e.key === "ArrowRight") {
        stepModalVideo(1);
      }
    });
  }

  function stepModalVideo(delta) {
    const list = state.modalPlaylist.length > 0 ? state.modalPlaylist : VIDEOS.map((v) => v.id);
    if (list.length === 0) return;
    const idx = list.indexOf(state.modalVideoId);
    const nextIdx = idx < 0 ? 0 : (idx + delta + list.length) % list.length;
    openVideoModal(list[nextIdx], list);
  }

  function openVideoModal(videoId, playlistIds) {
    const modal = document.getElementById("video-modal");
    const stage = document.getElementById("video-modal-stage");
    const catEl = document.getElementById("video-modal-cat");
    const durEl = document.getElementById("video-modal-dur");
    const titleEl = document.getElementById("video-modal-title");
    const sumEl = document.getElementById("video-modal-summary");
    const topicsEl = document.getElementById("video-modal-topics");
    const jumpWrap = document.getElementById("video-modal-jump-wrap");
    const video = VIDEO_BY_ID[videoId];
    if (!modal || !stage || !video) return;

    pauseAllVideos();
    state.modalVideoId = video.id;
    state.modalPlaylist = Array.isArray(playlistIds) && playlistIds.length > 0 ? playlistIds : VIDEOS.map((v) => v.id);

    stage.innerHTML = "";
    const videoEl = createVideoElement(video, true);
    stage.appendChild(videoEl);

    if (catEl) catEl.textContent = video.categoryLabel;
    if (durEl) durEl.textContent = `${formatDuration(video.duration)} ・ 音声＆日本語字幕`;
    if (titleEl) titleEl.textContent = video.title;
    if (sumEl) sumEl.textContent = video.summary;
    if (topicsEl) {
      topicsEl.innerHTML = (video.topics || [])
        .map((tp) => `<span class="tag-chip">#${esc(tp)}</span>`)
        .join("");
    }

    if (jumpWrap) {
      jumpWrap.innerHTML = "";
      if (video.section === "line") {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn-primary";
        b.textContent = "この路線の停車駅・路線図を見る →";
        b.addEventListener("click", () => {
          closeVideoModal();
          state.category = "all";
          state.regionFilter = "all";
          state.operatorFilter = "all";
          state.searchQuery = "";
          syncExplorerFilterControls();
          selectLine(video.targetId, null);
          document.getElementById("explorer").scrollIntoView({ behavior: "smooth" });
        });
        jumpWrap.appendChild(b);
      } else if (video.section === "region") {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn-primary";
        b.textContent = "全国マップでこの地方を見る →";
        b.addEventListener("click", () => {
          closeVideoModal();
          const regionBtn = document.querySelector(`.region-mini-btn[data-region="${video.targetId}"]`);
          if (regionBtn) regionBtn.click();
          document.getElementById("region-map").scrollIntoView({ behavior: "smooth" });
        });
        jumpWrap.appendChild(b);
      } else if (video.section === "era" || video.section === "timeline") {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn-primary";
        b.textContent = "鉄道155年史クロニクルで見る →";
        b.addEventListener("click", () => {
          closeVideoModal();
          if (video.section === "era") {
            state.activeEra = video.targetId;
            state.activeTimelineTag = "all";
            renderHistory();
          }
          document.getElementById("history").scrollIntoView({ behavior: "smooth" });
        });
        jumpWrap.appendChild(b);
      } else if (video.section === "glossary") {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn-primary";
        b.textContent = "仕組み・技術図鑑を読む →";
        b.addEventListener("click", () => {
          closeVideoModal();
          document.getElementById("glossary").scrollIntoView({ behavior: "smooth" });
        });
        jumpWrap.appendChild(b);
      }
    }

    modal.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeVideoModal() {
    const modal = document.getElementById("video-modal");
    const stage = document.getElementById("video-modal-stage");
    if (!modal || modal.hidden) return;
    pauseAllVideos();
    if (stage) stage.innerHTML = "";
    modal.hidden = true;
    document.body.style.overflow = "";
  }

  /* ========================================================================
     Bootstrap
     ======================================================================== */
  document.addEventListener("DOMContentLoaded", () => {
    initHeroStats();
    initMobileMenu();
    initGlobalSearch();
    initRegionMap();
    initExplorer();
    initHistorySection();
    initGlossary();
    renderQuiz();
    initVideoTheater();
    initVideoModal();

    if (typeof window.initRailwayVisitorCounter === "function") {
      window.initRailwayVisitorCounter();
    }
  });
})();
