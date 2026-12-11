#!/usr/bin/env node
/**
 * Build tools/video-scripts.json for ALL 133 Japan Railway Atlas short explainer videos:
 *   - 1  Site Overview video
 *   - 55 Railway Line videos (100% of RAILWAYS_DATA)
 *   - 8  Region videos (100% of RAILWAY_REGIONS)
 *   - 7  Historical Era videos (100% of RAILWAY_ERAS)
 *   - 42 Historical Chronicle Milestone videos (100% of RAILWAY_TIMELINE)
 *   - 8  Technology & Mechanics Glossary videos (100% of RAILWAY_GLOSSARY)
 *   - 12 Railway Quiz Explainer videos (100% of RAILWAY_QUIZ)
 *
 * Every video ends with a silent 3.5s HisatorNotebook ad end-card (icon + text only).
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const sandbox = { window: {} };
vm.createContext(sandbox);
for (const rel of ["js/data-railways-1.js", "js/data-railways-2.js", "js/data-history.js"]) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, rel), "utf8"), sandbox);
}

const RAILWAYS = sandbox.window.RAILWAYS_DATA || [];
const REGIONS = sandbox.window.RAILWAY_REGIONS || [];
const ERAS = sandbox.window.RAILWAY_ERAS || [];
const TIMELINE = sandbox.window.RAILWAY_TIMELINE || [];
const GLOSSARY = sandbox.window.RAILWAY_GLOSSARY || [];
const QUIZ = sandbox.window.RAILWAY_QUIZ || [];

const LINE_BY_ID = Object.fromEntries(RAILWAYS.map((l) => [l.id, l]));
const ERA_BY_ID = Object.fromEntries(ERAS.map((e) => [e.id, e]));

const CAT_LABELS = {
  shinkansen: "新幹線",
  jr: "JR幹線・特急",
  private: "大手私鉄",
  subway: "地下鉄・モノレール",
  local: "ローカル・観光鉄道",
};

const BGM_KEYS = ["C", "D", "F", "G", "A", "E"];

function pickBgmKey(idx) {
  return BGM_KEYS[idx % BGM_KEYS.length];
}

function cleanEnd(str) {
  return String(str || "").trim().replace(/[。．.]+$/, "");
}

function stripTrailingParen(str) {
  return cleanEnd(str).replace(/（[^）]*）$/, "").trim();
}

function politeSentence(str) {
  let s = stripTrailingParen(str);
  if (!s) return "";
  if (/(です|ます|ました|ません|でしょう|ください)$/.test(s)) return s + "。";
  if (/だ$/.test(s)) return s.slice(0, -1) + "です。";
  if (/である$/.test(s)) return s.slice(0, -3) + "です。";
  if (/(開業|開通|全通|延伸|承継|拡大|誕生|完成|発足|開始|復旧|導入|達成|統合|復活|終了|改軌|移行|実施|公布|直結|実現|ヒット)$/.test(s)) {
    return s + "しました。";
  }
  if (/起工式$/.test(s)) return s + "が行われました。";
  if (/った$/.test(s)) return s + "のです。";
  if (/した$/.test(s)) return s.slice(0, -2) + "しました。";
  if (/えた$/.test(s)) return s.slice(0, -1) + "ました。";
  if (/れた$/.test(s)) return s.slice(0, -1) + "ました。";
  if (/きた$/.test(s)) return s.slice(0, -1) + "ました。";
  if (/た$/.test(s)) return s + "のです。";
  if (/いる$/.test(s)) return s.slice(0, -2) + "います。";
  if (/ある$/.test(s)) return s.slice(0, -2) + "あります。";
  if (/走る$/.test(s)) return s.slice(0, -2) + "走ります。";
  if (/結ぶ$/.test(s)) return s.slice(0, -2) + "結びます。";
  if (/誇る$/.test(s)) return s.slice(0, -2) + "誇ります。";
  if (/支える$/.test(s)) return s.slice(0, -2) + "支えます。";
  if (/成す$/.test(s)) return s.slice(0, -2) + "成します。";
  if (/登る$/.test(s)) return s.slice(0, -2) + "登ります。";
  if (/並ぶ$/.test(s)) return s.slice(0, -2) + "並びます。";
  if (/多い$/.test(s)) return s + "のが特徴です。";
  if (/高い$/.test(s)) return s + "のが特徴です。";
  if (/近い$/.test(s)) return s + "のが特徴です。";
  if (/強い$/.test(s)) return s + "のが特徴です。";
  return s + "です。";
}

function trimShort(str, maxLen) {
  const s = cleanEnd(str);
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen - 1) + "…";
}

function wrapCaption(str, maxPerLine = 22) {
  const s = String(str || "").trim();
  if (s.includes("\n") || s.length <= maxPerLine) return s;
  const mid = Math.floor(s.length / 2);
  let best = -1;
  let bestDist = 999;
  const breakChars = ["、", "。", "！", "？", "・", "）", "」", "を", "に", "は", "が", "で", "と", "へ", "の"];
  for (let i = Math.max(6, mid - 8); i <= Math.min(s.length - 5, mid + 8); i++) {
    if (breakChars.includes(s[i])) {
      const dist = Math.abs(i - mid);
      if (dist < bestDist) {
        bestDist = dist;
        best = i + 1;
      }
    }
  }
  if (best > 0 && best < s.length - 2) {
    return s.slice(0, best) + "\n" + s.slice(best);
  }
  return s;
}

/**
 * Split a long sentence cleanly at a Japanese comma if > 48 chars, so captions never truncate with "...".
 */
function splitLongSentence(sent) {
  const s = String(sent || "").trim();
  if (s.length <= 48) return [s];
  const mid = Math.floor(s.length / 2);
  let best = -1;
  let bestDist = 999;
  for (let i = 10; i < s.length - 10; i++) {
    if (s[i] === "、" || s[i] === "・") {
      const d = Math.abs(i - mid);
      if (d < bestDist) {
        bestDist = d;
        best = i + 1;
      }
    }
  }
  if (best > 0) {
    return [s.slice(0, best).trim(), s.slice(best).trim()];
  }
  return [s];
}

function makeCuesFromParagraph(paragraph, maxSentences = 2) {
  const rawSentences = String(paragraph || "")
    .split(/(?<=[。！？])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const picked = rawSentences.slice(0, maxSentences);
  const cues = [];
  for (const sent of picked) {
    const clean = politeSentence(sent);
    const parts = splitLongSentence(clean);
    for (const part of parts) {
      cues.push({
        text: wrapCaption(part, 22),
        tts: part,
      });
    }
  }
  return cues.slice(0, 3);
}

function pickHistoryMilestones(history) {
  const list = history || [];
  if (list.length <= 3) return list;
  const mid = Math.floor((list.length - 1) / 2);
  return [list[0], list[mid], list[list.length - 1]];
}

function formatYearsForTts(yearsStr) {
  return String(yearsStr || "")
    .replace(/(\d{4})s/g, "$1年代")
    .replace(/(\d{4})[〜～](\d{4}年代?)/g, "$1年から$2")
    .replace(/(\d{4})[〜～](\d{4})/g, "$1年から$2年");
}

function detectTrainType(line) {
  if (line.category === "shinkansen") return "shinkansen";
  if (line.id === "yui-rail") return "monorail";
  if (line.id === "oigawa-main") return "sl";
  if (line.id === "hiroden" || line.id === "enoden" || line.id === "hakone-tozan") return "tram";
  if (line.category === "subway") return "subway";
  return "commuter";
}

function darkenHex(hex, factor = 0.22) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "#14263D");
  if (!m) return "#0D1B2E";
  const r = Math.max(10, Math.round(parseInt(m[1], 16) * factor));
  const g = Math.max(18, Math.round(parseInt(m[2], 16) * factor));
  const b = Math.max(30, Math.round(parseInt(m[3], 16) * factor));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function themeForColor(lineColor, pattern = "rails") {
  return {
    bg1: darkenHex(lineColor, 0.22),
    bg2: darkenHex(lineColor, 0.42),
    accent: "#E8C468",
    lineColor: lineColor || "#C24126",
    secondary: "#38BDF8",
    highlight: "#34D399",
    pattern,
  };
}

function pickKeyStations(line, maxCount = 5) {
  const sts = line.stations || [];
  if (sts.length <= maxCount) {
    return sts.map((st, idx) => ({
      name: `${st.name}駅`,
      meta: `${st.pref}${st.km != null ? " / " + st.km.toFixed(1) + "km" : ""}`,
      major: idx === 0 || idx === sts.length - 1 || (st.stopPattern && st.stopPattern[0] === "S"),
    }));
  }
  const selected = new Set([0, sts.length - 1]);
  const fastestStops = [];
  for (let i = 1; i < sts.length - 1; i++) {
    if ((sts[i].stopPattern || "S").charAt(0) === "S") fastestStops.push(i);
  }
  const pool = fastestStops.length >= maxCount - 2 ? fastestStops : sts.map((_, i) => i).slice(1, -1);
  const need = maxCount - 2;
  for (let k = 1; k <= need; k++) {
    const pos = Math.min(pool.length - 1, Math.floor((k * pool.length) / (need + 1)));
    selected.add(pool[pos]);
  }
  const idxs = Array.from(selected).sort((a, b) => a - b).slice(0, maxCount);
  return idxs.map((i) => {
    const st = sts[i];
    return {
      name: `${st.name}駅`,
      meta: `${st.pref} / ${st.km != null ? st.km.toFixed(1) + "km" : ""}`,
      major: i === 0 || i === sts.length - 1 || (st.stopPattern || "S").charAt(0) === "S",
    };
  });
}

function computeServiceCounts(line) {
  return (line.services || []).slice(0, 4).map((svc, idx) => {
    let stops = 0;
    for (const st of line.stations || []) {
      const ch = (st.stopPattern || "S").charAt(idx) || "S";
      if (ch === "S" || ch === "M") stops++;
    }
    return { name: svc.name, color: svc.color || line.color, stops };
  });
}

function splitPosterName(name) {
  const s = String(name || "").trim();
  if (s.includes("\n") || s.length <= 10) return s;
  if (s.includes(" ")) {
    const parts = s.split(" ");
    if (parts[0].length >= 2 && parts.slice(1).join(" ").length >= 3) {
      return parts[0] + "\n" + parts.slice(1).join(" ");
    }
  }
  const idx = s.indexOf("（");
  if (idx >= 4) return s.slice(0, idx) + "\n" + s.slice(idx);
  const mid = Math.ceil(s.length / 2);
  return s.slice(0, mid) + "\n" + s.slice(mid);
}

const scripts = [];
let seq = 0;

/* ==========================================================================
   0. SITE OVERVIEW VIDEO (1 video)
   ========================================================================== */
scripts.push({
  id: "overview-japan-railways",
  section: "overview",
  targetId: "top",
  group: "overview",
  categoryLabel: "日本鉄道大鑑",
  title: "155年でたどる日本の鉄道 — 新橋〜横浜から全国新幹線網まで",
  posterHeadline: "日本の鉄道\n155年の歩み",
  posterSub: "全47都道府県・55路線・979駅をひと目でたどる",
  summary: "1872年の新橋〜横浜開業から全国新幹線ネットワーク・JR6社・大手私鉄16社・沖縄ゆいレールまで、日本鉄道の全体像を総覧。",
  topics: ["全47都道府県", "55路線・979駅", "鉄道155年史"],
  bgmKey: "C",
  theme: themeForColor("#14263D", "shinkansen"),
  intro: {
    kicker: "1872 — 2026 / ALL 47 PREFECTURES",
    headline: "日本の鉄道 155年の軌跡",
    pillMain: "北海道から沖縄まで 全47都道府県を網羅",
    pillSub: "55路線・延べ979駅の停車駅と歴史を収録",
    visual: { kind: "japan_region", regionId: "all", badge: "全国55路線・979駅" },
    lines: [
      {
        text: "1872年の新橋〜横浜開業から<hl>155年</hl>。\n日本の鉄道は世界屈指の路線網へ進化しました。",
        tts: "1872年の新橋から横浜の開業から155年。日本の鉄道は世界屈指の路線網へと進化しました。",
      },
    ],
  },
  insights: [
    {
      step: "日本鉄道のスケール",
      hudLabel: "全国網",
      headline: "新幹線・JR・大手私鉄・\n地域の足まで",
      visual: {
        kind: "stats",
        items: [
          { val: "10系統", unit: "新幹線", eyebrow: "時速320kmの大動脈", title: "北海道から長崎・鹿児島まで", desc: "フル規格8路線＋ミニ新幹線2路線" },
          { val: "JR6社", unit: "+私鉄16社", eyebrow: "世界最大の都市輸送", title: "複々線と相互直通運転", desc: "関東・中部・関西・九州で高頻度運行" },
          { val: "47県", unit: "完全網羅", eyebrow: "沖縄ゆいレールまで", title: "路面電車や秘境ローカル線も", desc: "全国55路線・延べ979駅の停車駅を収録" },
        ],
      },
      lines: [
        {
          text: "最高時速320キロの<hl>新幹線10系統</hl>に加え、\nJR旅客6社と<hl>大手私鉄16社</hl>が全国を結びます。",
          tts: "最高時速320キロの新幹線10系統に加え、JR旅客6社と大手私鉄16社が全国を結びます。",
        },
      ],
    },
    {
      step: "155年の歴史ハイライト",
      hudLabel: "歴史",
      headline: "陸蒸気からリニア時代へ",
      visual: {
        kind: "timeline",
        items: [
          { year: "1872年", text: "日本初の鉄道（新橋〜横浜）が開業" },
          { year: "1927年", text: "東洋初の地下鉄・銀座線が開業" },
          { year: "1964年", text: "世界初の高速鉄道・東海道新幹線が誕生" },
          { year: "2024年", text: "北陸新幹線が福井・敦賀まで延伸開業" },
        ],
      },
      lines: [
        {
          text: "1927年の<hl>銀座線</hl>、1964年の<hl>東海道新幹線</hl>を経て、\n2024年には北陸新幹線が敦賀へ延伸しました。",
          tts: "1927年の銀座線、1964年の東海道新幹線を経て、2024年には北陸新幹線が敦賀へ延伸しました。",
        },
      ],
    },
  ],
  outro: {
    headline: "日本鉄道大鑑の見どころ",
    points: [
      "55路線の種別ごとの停車駅＆2駅間チェッカー",
      "1872年〜現代まで7つの時代と42件の鉄道史年表",
      "軌間・電化・スイッチバックなど技術図鑑と検定クイズ",
    ],
    lines: [
      {
        text: "気になる路線や駅を検索して、\n日本の鉄道の<hl>奥深い歴史と仕組み</hl>をたどりましょう！",
        tts: "気になる路線や駅を検索して、日本の鉄道の奥深い歴史と仕組みをたどってみましょう。",
      },
    ],
  },
});

/* ==========================================================================
   1. ALL 55 RAILWAY LINE VIDEOS
   ========================================================================== */
for (const line of RAILWAYS) {
  seq++;
  const trainType = detectTrainType(line);
  const keyStops = pickKeyStations(line, 5);
  const serviceCounts = computeServiceCounts(line);
  const fastest = line.services[0];
  const localSvc = line.services[line.services.length - 1];
  const fastestStops = serviceCounts[0] ? serviceCounts[0].stops : line.stations.length;
  const histSlice = pickHistoryMilestones(line.history);
  const startSt = line.stations[0];
  const endSt = line.stations[line.stations.length - 1];

  const firstSummarySent = cleanEnd(String(line.summary || "").split("。")[0]);
  const summaryPolite = politeSentence(firstSummarySent);

  const isLoop = startSt.name === endSt.name || /環状|山手線/.test(line.name);
  const sectionShort = isLoop ? `${startSt.name}発着（環状）` : `${startSt.name}〜${endSt.name}`;
  const routePhraseTts = isLoop
    ? `${startSt.name}駅を起点とする環状ルートで、営業キロ${line.lengthKm.toFixed(1)}キロメートルを結びます。`
    : `${startSt.name}駅から${endSt.name}駅まで、営業キロ${line.lengthKm.toFixed(1)}キロメートルを結びます。`;

  const introLine = {
    text: `<hl>${line.name}</hl>は${line.operator}の路線。\n${sectionShort}・<hl>${line.lengthKm.toFixed(1)}km</hl>を結びます。`,
    tts: `${line.name}は、${line.operator}が運行する路線です。${routePhraseTts}`,
  };

  const stopsInsightLine =
    line.services.length > 1
      ? {
          text: `最速<hl>「${fastest.name}」</hl>は収録${line.stations.length}駅中<hl>${fastestStops}駅</hl>に停車。\n${localSvc.name}など種別で停車駅が変わります。`,
          tts: `最速種別、${fastest.name}は、収録${line.stations.length}駅のうち${fastestStops}駅に停車します。${localSvc.name}など種別ごとに停車駅が大きく異なります。`,
        }
      : {
          text: `収録全<hl>${line.stations.length}駅</hl>に停車する<hl>「${fastest.name}」</hl>が運行。\n${startSt.name}駅から${endSt.name}駅まで結んでいます。`,
          tts: `収録全${line.stations.length}駅に停車する${fastest.name}が運行され、${startSt.name}駅から${endSt.name}駅まで地域を支えています。`,
        };

  const histFirst = histSlice[0];
  const histLast = histSlice[histSlice.length - 1];
  const histFirstShort = cleanEnd(String(histFirst?.text || "").split("。")[0]);
  const histLastShort = cleanEnd(String(histLast?.text || "").split("。")[0]);
  const histLines =
    histSlice.length >= 2
      ? [
          {
            text: wrapCaption(`<hl>${histFirst.year}</hl>：${histFirstShort}`, 22),
            tts: `歴史をたどると、${histFirst.year}には${politeSentence(histFirstShort)}`,
          },
          {
            text: wrapCaption(`<hl>${histLast.year}</hl>：${histLastShort}`, 22),
            tts: `そして${histLast.year}には${politeSentence(histLastShort)}`,
          },
        ]
      : [
          {
            text: `<hl>${line.openedYear}年</hl>に開業し、\n地域の大動脈として活躍しています。`,
            tts: `${line.openedDate}に開業し、${summaryPolite}`,
          },
        ];

  const gaugeShort = line.gauge.split("（")[0];
  const elecShort = line.electrification.split("（")[0];

  scripts.push({
    id: `line-${line.id}`,
    section: "line",
    targetId: line.id,
    group: line.category,
    categoryLabel: CAT_LABELS[line.category] || "路線ガイド",
    title: `${line.name}（${line.operator}）— 停車駅・スペック・歴史解説`,
    posterHeadline: splitPosterName(line.name),
    posterSub: `${sectionShort} ／ ${line.lengthKm.toFixed(1)}km・${line.openedYear}年開業`,
    summary: `${line.operator}「${line.name}」（${line.section}・${line.lengthKm.toFixed(1)}km）の種別別停車駅・軌間や電化方式・路線の歴史をショート動画で解説。`,
    topics: [line.operator, `${line.openedYear}年開業`, `${line.stations.length}駅収録`],
    bgmKey: pickBgmKey(seq),
    theme: themeForColor(line.color, trainType === "shinkansen" ? "shinkansen" : "rails"),
    intro: {
      kicker: `${line.operator} ／ ${line.openedYear}年開業`,
      headline: line.name,
      pillMain: `${sectionShort}（${line.lengthKm.toFixed(1)}km）`,
      pillSub: `${gaugeShort} ・ ${elecShort}`,
      visual: {
        kind: "train_hero",
        trainType,
        color: line.color,
        code: line.code,
        operator: line.operator,
        section: sectionShort,
      },
      lines: [introLine],
    },
    insights: [
      {
        step: "停車駅と列車種別",
        hudLabel: "停車駅",
        headline: line.services.length > 1 ? `最速「${fastest.name}」と\n主要停車駅` : `全${line.stations.length}駅と\n主要ターミナル`,
        visual: {
          kind: "route_stops",
          color: line.color,
          code: line.code,
          heading: sectionShort,
          metaRight: `${line.stations.length}駅収録`,
          totalStations: line.stations.length,
          stops: keyStops,
          services: serviceCounts,
        },
        lines: [stopsInsightLine],
      },
      {
        step: "路線の歴史と歩み",
        hudLabel: "歴史",
        headline: `${line.openedYear}年から続く\n${trimShort(line.name, 13)}の歴史`,
        visual: {
          kind: "timeline",
          items: histSlice.map((h) => ({ year: h.year, text: trimShort(h.text, 34) })),
        },
        lines: histLines,
      },
    ],
    outro: {
      headline: `${trimShort(line.name, 14)}のポイント`,
      points: [
        `${sectionShort}・営業キロ ${line.lengthKm.toFixed(1)}km`,
        `${gaugeShort} ／ ${elecShort}`,
        trimShort(firstSummarySent, 34),
      ],
      lines: [
        {
          text: `<hl>${line.name}</hl>の全${line.stations.length}駅の停車パターンを\n路線図鑑でチェックしてみましょう！`,
          tts: `${line.name}の全${line.stations.length}駅の停車パターンを、ぜひ路線図鑑でチェックしてみてください。`,
        },
      ],
    },
  });
}

/* ==========================================================================
   2. ALL 8 JAPAN REGIONS VIDEOS
   ========================================================================== */
for (const reg of REGIONS) {
  seq++;
  const regLines = RAILWAYS.filter(
    (l) => l.region === reg.id || (Array.isArray(l.regions) && l.regions.includes(reg.id))
  );
  const topLines = regLines.slice(0, 4);
  scripts.push({
    id: `region-${reg.id}`,
    section: "region",
    targetId: reg.id,
    group: "region",
    categoryLabel: "全国8地方ガイド",
    title: `${reg.name}エリアの鉄道ガイド — 歴史・主要駅・収録${regLines.length}路線`,
    posterHeadline: `${reg.name}エリアの\n鉄道ガイド`,
    posterSub: `${reg.opened} ／ 収録${regLines.length}路線・主要ターミナル解説`,
    summary: `${reg.name}（${reg.prefs.join("・")}）の鉄道の始まりと特色、主要ターミナル駅、代表路線をショート動画で紹介。`,
    topics: [`${reg.name}エリア`, `${regLines.length}路線収録`, reg.hubs[0] + "駅"],
    bgmKey: pickBgmKey(seq),
    theme: themeForColor(reg.color, "rails"),
    intro: {
      kicker: `AREA GUIDE / ${reg.en.toUpperCase()}`,
      headline: `${reg.name}エリアの鉄道`,
      pillMain: `始まり：${reg.opened}`,
      pillSub: `収録 ${regLines.length}路線 ・ ${reg.prefs.length}都道府県`,
      visual: { kind: "japan_region", regionId: reg.id, badge: `${reg.name}（${regLines.length}路線）` },
      lines: [
        {
          text: `<hl>${reg.name}エリア</hl>の鉄道は${reg.opened}に始まりました。\n本サイトに<hl>${regLines.length}路線</hl>を収録しています。`,
          tts: `${reg.name}エリアの鉄道の歴史は、${reg.opened}に始まりました。現在、日本鉄道大鑑には${regLines.length}路線を収録しています。`,
        },
      ],
    },
    insights: [
      {
        step: "エリアの特色",
        hudLabel: "特色",
        headline: `${reg.name}を走る\n代表的な鉄道ネットワーク`,
        visual: {
          kind: "spotlight",
          label: `${reg.name}の主要ターミナル`,
          main: reg.hubs.slice(0, 4).join(" ・ "),
          bullets: topLines.map((l) => `${l.name}（${l.operator}）`),
        },
        lines: makeCuesFromParagraph(reg.highlight, 2),
      },
    ],
    outro: {
      headline: `${reg.name}鉄道のまとめ`,
      points: [
        `対象：${trimShort(reg.prefs.join("・"), 32)}`,
        `拠点駅：${reg.hubs.slice(0, 5).join("・")}`,
        `代表路線：${topLines.slice(0, 3).map((l) => l.name).join("・")}`,
      ],
      lines: [
        {
          text: `全国マップから<hl>${reg.name}</hl>を選ぶと、\n関連する<hl>${regLines.length}路線</hl>の停車駅を一覧で確認できます！`,
          tts: `全国マップから${reg.name}を選ぶと、関連する${regLines.length}路線の停車駅をまとめて確認できます。`,
        },
      ],
    },
  });
}

/* ==========================================================================
   3. ALL 7 HISTORICAL ERA VIDEOS
   ========================================================================== */
const ERA_COLORS = {
  meiji: "#8C3B2B",
  "taisho-prewar": "#6B4E9B",
  "postwar-jnr": "#1E6B45",
  "shinkansen-era": "#005BAC",
  "jr-birth": "#C24126",
  "ic-shinkansen": "#1B6B93",
  "modern-future": "#14263D",
};

for (const era of ERAS) {
  seq++;
  const eraItems = TIMELINE.filter((t) => t.era === era.id);
  const topEvents = eraItems.slice(0, 4);
  const col = ERA_COLORS[era.id] || "#14263D";
  scripts.push({
    id: `era-${era.id}`,
    section: "era",
    targetId: era.id,
    group: "era",
    categoryLabel: "鉄道155年史",
    title: `${era.label}（${era.years}）— ${era.title}`,
    posterHeadline: `${era.label}\n${era.years}`,
    posterSub: era.title,
    summary: `${era.years}の日本鉄道史「${era.label}」を総括。${trimShort(era.summary, 60)}`,
    topics: [era.label, era.years, `${eraItems.length}件の出来事`],
    bgmKey: pickBgmKey(seq),
    theme: themeForColor(col, "history"),
    intro: {
      kicker: `ERA CHRONICLE / ${era.years}`,
      headline: era.label,
      pillMain: era.title,
      pillSub: `年表トピック ${eraItems.length}件収録`,
      visual: { kind: "chronicle_hero", ribbon: `時代区分：${era.label}`, year: era.years, subtitle: era.title, color: col },
      lines: [
        {
          text: `<hl>${era.years}</hl>の「${era.label}」。\nテーマは<hl>${trimShort(era.title, 24)}</hl>です。`,
          tts: `${formatYearsForTts(era.years)}の、${era.label}。この時代のテーマは、${era.title}です。`,
        },
      ],
    },
    insights: [
      {
        step: "この時代の主な出来事",
        hudLabel: "年表",
        headline: `${era.label}を象徴する\n歴史的マイルストーン`,
        visual: {
          kind: "timeline",
          items: topEvents.map((ev) => ({ year: `${ev.year}年`, text: trimShort(ev.title, 30) })),
        },
        lines: makeCuesFromParagraph(era.summary, 2),
      },
    ],
    outro: {
      headline: `${era.label}のポイント`,
      points: topEvents.slice(0, 3).map((ev) => `${ev.year}年：${trimShort(ev.title, 26)}`),
      lines: [
        {
          text: `年表で<hl>${era.label}</hl>を選ぶと、\n全${eraItems.length}件の出来事と関連路線を詳しく見られます！`,
          tts: `155年クロニクルで${era.label}を選ぶと、全${eraItems.length}件の出来事と関連路線を詳しく確認できます。`,
        },
      ],
    },
  });
}

/* ==========================================================================
   4. ALL 42 CHRONICLE TIMELINE MILESTONE VIDEOS
   ========================================================================== */
TIMELINE.forEach((item, idx) => {
  seq++;
  const era = ERA_BY_ID[item.era];
  const relLine = item.relatedLine ? LINE_BY_ID[item.relatedLine] : null;
  const col = (relLine && relLine.color) || ERA_COLORS[item.era] || "#C24126";
  const vidId = `history-${String(idx + 1).padStart(2, "0")}-${item.year}`;
  const bullets = [
    `時期：${item.date}（${era ? era.label : "鉄道史"}）`,
    `テーマ区分：${item.tag}`,
    relLine ? `関連路線：${relLine.name}（${relLine.operator}）` : `時代背景：${era ? era.title : "日本の鉄道史"}`,
  ];

  scripts.push({
    id: vidId,
    section: "timeline",
    targetId: String(idx),
    group: "timeline",
    categoryLabel: `鉄道史・${item.tag}`,
    title: `${item.year}年 ${item.title}`,
    posterHeadline: `${item.year}年\n${trimShort(item.title, 18)}`,
    posterSub: `${item.date} ／ ${era ? era.label : "155年クロニクル"}`,
    summary: `${item.date}の出来事「${item.title}」を解説。${trimShort(item.text, 64)}`,
    topics: [`${item.year}年`, item.tag, relLine ? relLine.name : era ? era.label : "鉄道史"],
    bgmKey: pickBgmKey(seq),
    theme: themeForColor(col, item.tag === "新幹線" ? "shinkansen" : "history"),
    intro: {
      kicker: `${item.date} ／ ${item.tag}`,
      headline: trimShort(item.title, 26),
      pillMain: `${item.year}年 — ${era ? era.label : "日本鉄道史"}`,
      pillSub: relLine ? `関連路線：${relLine.name}` : `テーマ：${item.tag}`,
      visual: {
        kind: "chronicle_hero",
        ribbon: `${item.tag} ・ ${era ? era.label : "鉄道155年史"}`,
        year: `${item.year}`,
        subtitle: trimShort(item.title, 22),
        color: col,
      },
      lines: [
        {
          text: `<hl>${item.date}</hl>、\n<hl>${trimShort(item.title, 26)}</hl>。`,
          tts: `${item.date}。${cleanEnd(item.title)}。`,
        },
      ],
    },
    insights: [
      {
        step: "歴史的背景と意義",
        hudLabel: "解説",
        headline: "日本の鉄道を変えた\n歴史的な一歩",
        visual: {
          kind: "spotlight",
          label: `${item.year}年のトピック`,
          main: trimShort(item.title, 20),
          bullets,
        },
        lines: makeCuesFromParagraph(item.text, 2),
      },
    ],
    outro: {
      headline: `${item.year}年のポイント`,
      points: [
        `${item.date}：${trimShort(item.title, 26)}`,
        relLine ? `現在の${relLine.name}（${trimShort(relLine.section, 16)}）へつながる歴史` : `${era ? era.label : "鉄道史"}を象徴する転換点`,
      ],
      lines: [
        {
          text: relLine
            ? `今も走る<hl>${relLine.name}</hl>の路線図と合わせて、\nその歩みを振り返ってみましょう！`
            : `日本の鉄道155年史の重要な1ページとして、\n年表と合わせてぜひチェックしてみてください！`,
          tts: relLine
            ? `現在も走る${relLine.name}の停車駅や路線図と合わせて、その歴史を振り返ってみましょう。`
            : `日本の鉄道155年史の重要な1ページとして、ぜひ年表全体と合わせて振り返ってみてください。`,
        },
      ],
    },
  });
});

/* ==========================================================================
   5. ALL 8 RAILWAY TECHNOLOGY & MECHANICS GLOSSARY VIDEOS
   ========================================================================== */
const GLOSSARY_SPECS = [
  {
    id: "glossary-gauge",
    diagram: "gauge",
    color: "#005BAC",
    shortTitle: "軌間（線路幅）の\n4つのサイズ",
    pillMain: "1,067mm 狭軌 vs 1,435mm 標準軌",
    pillSub: "歴史が刻んだ日本の多様なレール幅",
    compare: {
      kind: "compare",
      left: { badge: "JR在来線", title: "狭軌", big: "1,067mm", desc: "1872年開業時に建設費を抑えるため採用" },
      right: { badge: "新幹線・私鉄", title: "標準軌", big: "1,435mm", desc: "世界標準。高速安定性に優れる" },
      center: "VS",
      footer: "さらに京王・都電の1,372mm、特殊狭軌762mmも存在！",
    },
    points: ["JR在来線の多くは1,067mm（狭軌）", "新幹線・京急・阪急・近鉄主要線などは1,435mm（標準軌）", "京王・都営新宿線は旧東京市電ゆかりの1,372mm（馬車軌間）"],
  },
  {
    id: "glossary-electrification",
    diagram: "electrification",
    color: "#C24126",
    shortTitle: "直流と交流、\n電化方式の違い",
    pillMain: "直流1,500V vs 交流20kV・25kV",
    pillSub: "境界にある無電区間「デッドセクション」",
    compare: {
      kind: "compare",
      left: { badge: "都市圏", title: "直流 1,500V", big: "車両が安価", desc: "関東・東海・関西の通勤路線に最適" },
      right: { badge: "長距離・新幹線", title: "交流 20〜25kV", big: "送電ロス小", desc: "東北・北陸・九州・新幹線で変電所を削減" },
      center: "切替",
      footer: "常磐線・関門トンネルなどでは交直流車が電源を切り替えて通過",
    },
    points: ["都市圏は車両コストが低い直流1,500Vが主力", "長距離幹線・新幹線は送電効率の高い交流20kV・25kV", "境界のデッドセクションを交直流両用車両が切り替え通過"],
  },
  {
    id: "glossary-operators",
    diagram: "operators",
    color: "#1E6B45",
    shortTitle: "JRグループ7社と\n大手私鉄16社",
    pillMain: "JR旅客6社＋JR貨物 ／ 大手私鉄16社",
    pillSub: "日本の鉄道を支える二大勢力",
    compare: {
      kind: "compare",
      left: { badge: "旧国鉄を継承", title: "JR 7社", big: "全国網", desc: "北海道・東・東海・西・四国・九州＋貨物" },
      right: { badge: "大都市圏", title: "大手私鉄 16社", big: "関東9・関西5", desc: "中部（名鉄）1社・九州（西鉄）1社" },
      center: "&",
      footer: "本サイトではJR全6社と大手私鉄全16社の代表路線を完全収録",
    },
    points: ["JRは旅客6社と全国一貫のJR貨物の計7社体制", "大手私鉄は関東9・中部1・関西5・九州1の全16社", "沿線開発・百貨店・直通運転で世界有数の鉄道網を形成"],
  },
  {
    id: "glossary-shinkansen-types",
    diagram: "shinkansen_types",
    color: "#0072BC",
    shortTitle: "フル規格新幹線と\nミニ新幹線の違い",
    pillMain: "専用高速線 320km/h vs 在来線改軌直通",
    pillSub: "山形「つばさ」・秋田「こまち」の秘密",
    compare: {
      kind: "compare",
      left: { badge: "8路線", title: "フル規格", big: "最高320km/h", desc: "踏切なしの専用線・広い車体幅" },
      right: { badge: "山形・秋田", title: "ミニ新幹線", big: "在来線直通", desc: "在来線を1,435mmへ改軌・130km/h走行" },
      center: "VS",
      footer: "ミニ新幹線は建設費を抑えつつ東京直結を実現した日本独自の知恵",
    },
    points: ["東海道〜西九州の8路線は専用高速線のフル規格", "山形・秋田の2路線は在来線を改軌したミニ新幹線", "東京から乗り換えなしで地方中核都市へ直結できる"],
  },
  {
    id: "glossary-switchback",
    diagram: "switchback",
    color: "#D97706",
    shortTitle: "スイッチバック・\nループ線・アプト式",
    pillMain: "急勾配を鉄車輪で登り切る3大技術",
    pillSub: "箱根80‰・坪尻駅・大井川鐵道アプト式",
    compare: {
      kind: "stats",
      items: [
        { val: "80‰", unit: "粘着式最急", eyebrow: "スイッチバック", title: "箱根登山電車・坪尻駅", desc: "ジグザグに折り返して標高を稼ぐ" },
        { val: "90‰", unit: "歯車駆動", eyebrow: "アプト式", title: "大井川鐵道 井川線", desc: "線路中央のラックレールと歯車が噛み合う" },
      ],
    },
    points: ["鉄車輪とレールは摩擦が小さく急坂を直登できない", "スイッチバック・ループ線で勾配を緩やかにして登坂", "大井川鐵道井川線は歯車を使うアプト式で90‰を攻略"],
  },
  {
    id: "glossary-quad-track",
    diagram: "quad_track",
    color: "#1C3D6E",
    shortTitle: "複々線と\n相互直通運転",
    pillMain: "日本の超大都市通勤輸送を支える2大発明",
    pillSub: "上下計4本の線路 × 私鉄・地下鉄シームレス直結",
    compare: {
      kind: "compare",
      left: { badge: "線路4本", title: "複々線", big: "高速＋高密度", desc: "優等列車と各停を分離し追い抜き自在" },
      right: { badge: "1960年〜", title: "相互直通", big: "乗換不要", desc: "都営浅草線×京成から全国都市圏へ拡大" },
      center: "×",
      footer: "JR京都・神戸線、小田急、東武、京阪などで驚異の輸送力を発揮",
    },
    points: ["複々線は上下各2本・計4本で急行と各停を分離運転", "1960年都営浅草線×京成電鉄が日本初の相互直通", "都心ターミナルの乗り換え混雑を劇的に軽減"],
  },
  {
    id: "glossary-third-sector",
    diagram: "third_sector",
    color: "#2E8B57",
    shortTitle: "第三セクター鉄道と\n並行在来線",
    pillMain: "自治体 × 民間で地域の鉄路を守る仕組み",
    pillSub: "三陸鉄道から北陸・北海道の並行在来線まで",
    compare: {
      kind: "stats",
      items: [
        { val: "1984年", unit: "第1波", eyebrow: "特定地方交通線", title: "三陸鉄道が先駆け開業", desc: "国鉄再建法のもと地域主導で存続" },
        { val: "1997年〜", unit: "第2波", eyebrow: "並行在来線", title: "しなの鉄道・ハピラインふくい等", desc: "整備新幹線開業でJRから分離された区間を継承" },
      ],
    },
    points: ["自治体（第一）と民間（第二）の共同出資＝第三セクター", "1984年開業の三陸鉄道が本格三セクの先駆け", "新幹線開業に伴う並行在来線の受け皿として全国に展開"],
  },
  {
    id: "glossary-numbering",
    diagram: "numbering",
    color: "#80C241",
    shortTitle: "駅ナンバリングと\nラインカラー",
    pillMain: "言語の壁を越えるユニバーサルデザイン",
    pillSub: "JY01 東京 ・ M16 梅田 ・ HK-01 大阪梅田",
    compare: {
      kind: "spotlight",
      label: "2004年 東京メトロ・都営から全国普及",
      main: "路線記号 ＋ 駅番号 ＋ ラインカラー",
      bullets: ["JY01 東京（JR山手線・ウグイス色）", "M16 梅田（Osaka Metro御堂筋線・赤）", "HK-01 大阪梅田（阪急神戸線・マルーン）"],
    },
    points: ["路線アルファベット＋駅番号＋色で直感的に案内", "2004年の東京メトロ発足・都営地下鉄を契機に普及", "訪日客や初めての利用者でも乗換・停車駅が一目瞭然"],
  },
];

GLOSSARY.forEach((g, idx) => {
  seq++;
  const meta = GLOSSARY_SPECS[idx];
  scripts.push({
    id: meta.id,
    section: "glossary",
    targetId: String(idx),
    group: "glossary",
    categoryLabel: `仕組み・${g.tag}`,
    title: g.term,
    posterHeadline: meta.shortTitle,
    posterSub: trimShort(g.lead, 38),
    summary: `${g.term}をアニメーション図解で解説。${trimShort(g.body, 66)}`,
    topics: [g.tag, "鉄道の仕組み", "アニメーション図解"],
    bgmKey: pickBgmKey(seq),
    theme: themeForColor(meta.color, "rails"),
    intro: {
      kicker: `RAILWAY MECHANICS / ${g.tag}`,
      headline: meta.shortTitle,
      pillMain: meta.pillMain,
      pillSub: meta.pillSub,
      visual: { kind: "tech_diagram", name: meta.diagram },
      lines: [
        {
          text: wrapCaption(`<hl>${g.term.split("：")[0]}</hl>。\n${cleanEnd(g.lead.split("。")[0])}。`, 23),
          tts: `${g.term.split("：")[0]}。${politeSentence(g.lead)}`,
        },
      ],
    },
    insights: [
      {
        step: "しくみの徹底図解",
        hudLabel: "図解",
        headline: "実際の路線で見る\n違いと特徴",
        visual: meta.compare,
        lines: makeCuesFromParagraph(g.body, 2),
      },
    ],
    outro: {
      headline: "ここを押さえよう！",
      points: meta.points,
      lines: [
        {
          text: `次に電車に乗るとき、線路や標識の<hl>${g.tag}</hl>にも\nぜひ注目してみてください！`,
          tts: `次に電車に乗るとき、ぜひこの${g.tag}の仕組みにも注目してみてください。`,
        },
      ],
    },
  });
});

/* ==========================================================================
   6. ALL 12 JAPAN RAILWAY QUIZ EXPLAINER VIDEOS
   ========================================================================== */
const QUIZ_META = [
  { headline: "日本最初の鉄道\n1872年の開業区間は？", pillSub: "約29km・現・汐留〜桜木町間", visual: { kind: "chronicle_hero", ribbon: "第1問 正解解説", year: "1872", subtitle: "新橋 〜 横浜（約29km）", color: "#C24126" } },
  { headline: "東海道新幹線「のぞみ」\n全列車停車の駅数は？", pillSub: "東京・品川・新横浜・名古屋・京都・新大阪", visual: { kind: "train_hero", trainType: "shinkansen", color: "#005BAC", code: "のぞみ", operator: "JR東海", section: "全列車停車は主要6駅" } },
  { headline: "1927年 東洋初の地下鉄\n開業したのはどの路線？", pillSub: "浅草〜上野間 2.2kmで誕生", visual: { kind: "train_hero", trainType: "subway", color: "#F39700", code: "G 銀座線", operator: "東京メトロ", section: "1927年 浅草 〜 上野" } },
  { headline: "現存する日本最古の\n純民間私鉄はどれ？", pillSub: "1885年 阪堺鉄道として難波〜大和川で開業", visual: { kind: "train_hero", trainType: "commuter", color: "#0068B7", code: "NK 南海", operator: "南海電気鉄道", section: "1885年 阪堺鉄道として開業" } },
  { headline: "JR在来線で営業キロ\n日本最長（673.8km）は？", pillSub: "京都〜幡生間を日本海沿いに結ぶ", visual: { kind: "train_hero", trainType: "commuter", color: "#6B4E9B", code: "山陰本線", operator: "JR西日本", section: "京都 〜 幡生 673.8km" } },
  { headline: "2024年延伸の北陸新幹線\n新しい西端の終着駅は？", pillSub: "金沢〜敦賀間 125.1kmが開業", visual: { kind: "train_hero", trainType: "shinkansen", color: "#0072BC", code: "北陸新幹線", operator: "JR東日本・西日本", section: "2024年3月16日 敦賀延伸" } },
  { headline: "京王線・都営新宿線が\n採用する珍しい線路幅は？", pillSub: "旧東京市電ゆかりのスコッチゲージ", visual: { kind: "tech_diagram", name: "gauge" } },
  { headline: "2020年 山手線に49年ぶり\n誕生した30番目の駅は？", pillSub: "品川〜田町間・隈研吾氏設計の大屋根", visual: { kind: "train_hero", trainType: "commuter", color: "#80C241", code: "JY26", operator: "JR東日本", section: "2020年 高輪ゲートウェイ駅" } },
  { headline: "粘着式日本最急80‰と\n3回のスイッチバックは？", pillSub: "箱根湯本〜強羅を鉄車輪のみで登坂", visual: { kind: "tech_diagram", name: "switchback" } },
  { headline: "沖縄ゆいレールにある\n日本最南端の鉄道駅は？", pillSub: "那覇空港駅の1駅隣（那覇空港は最西端）", visual: { kind: "train_hero", trainType: "monorail", color: "#B81D24", code: "ゆいレール", operator: "沖縄都市モノレール", section: "日本最南端：赤嶺駅" } },
  { headline: "本州と北海道を結ぶ\n三線軌条の海底トンネルは？", pillSub: "全長53.85km・1988年開通", visual: { kind: "japan_region", regionId: "hokkaido", badge: "青函トンネル 53.85km" } },
  { headline: "西九州新幹線「かもめ」\n同一ホーム対面乗換駅は？", pillSub: "在来線特急リレーかもめとすぐ乗換", visual: { kind: "train_hero", trainType: "shinkansen", color: "#C8102E", code: "かもめ", operator: "JR九州", section: "武雄温泉 対面乗換" } },
];

QUIZ.forEach((qz, idx) => {
  seq++;
  const ansText = qz.choices[qz.answer];
  const meta = QUIZ_META[idx];
  const vis = meta.visual;
  const col = vis.color || "#1E6B45";
  const otherChoices = qz.choices.filter((_, i) => i !== qz.answer);
  const firstExplain = cleanEnd(String(qz.explain || "").split("。")[0]);

  scripts.push({
    id: `quiz-${String(idx + 1).padStart(2, "0")}`,
    section: "quiz",
    targetId: String(idx),
    group: "quiz",
    categoryLabel: `鉄道検定 Q.${idx + 1}`,
    title: `鉄道検定 Q.${idx + 1} 解説 — 正解は「${ansText}」`,
    posterHeadline: `鉄道検定 Q.${idx + 1}\n正解：${ansText}`,
    posterSub: meta.headline.replace(/\n/g, " "),
    summary: `日本鉄道検定 第${idx + 1}問の解説ショート動画。正解「${ansText}」の背景知識をわかりやすく解説。`,
    topics: [`鉄道検定 Q.${idx + 1}`, ansText, "背景知識解説"],
    bgmKey: pickBgmKey(seq),
    theme: themeForColor(col, "rails"),
    intro: {
      kicker: `日本鉄道検定 Q.${idx + 1} / 12`,
      headline: meta.headline,
      isAnswer: true,
      pillMain: `正解：${ansText}`,
      pillSub: meta.pillSub,
      visual: vis,
      lines: [
        {
          text: `日本鉄道検定 第${idx + 1}問。\n正解は<hl>「${ansText}」</hl>です！`,
          tts: `日本鉄道検定、第${idx + 1}問の解説です。正解は、${ansText}です。`,
        },
      ],
    },
    insights: [
      {
        step: "正解の背景知識",
        hudLabel: "深掘り",
        headline: `なぜ「${ansText}」が\n正解なのか？`,
        visual: {
          kind: "spotlight",
          label: "正解のポイント",
          main: ansText,
          bullets: [
            firstExplain,
            `他の選択肢：${otherChoices.join("・")}`,
          ],
        },
        lines: makeCuesFromParagraph(qz.explain, 2),
      },
    ],
    outro: {
      headline: `Q.${idx + 1} のまとめ`,
      points: [
        `正解：${ansText}`,
        firstExplain,
      ],
      lines: [
        {
          text: `ぜひ他の問題にも挑戦して、\n<hl>名誉 鉄道博士</hl>を目指してみてください！`,
          tts: `ぜひ他の問題にも挑戦して、満点の名誉鉄道博士を目指してみてください。`,
        },
      ],
    },
  });
});

const outPath = path.join(__dirname, "video-scripts.json");
fs.writeFileSync(outPath, JSON.stringify(scripts, null, 2) + "\n", "utf8");

const bySec = {};
for (const s of scripts) bySec[s.section] = (bySec[s.section] || 0) + 1;
console.log(`Generated ${scripts.length} video scripts -> ${path.relative(ROOT, outPath)}`);
console.log("Breakdown:", bySec);
