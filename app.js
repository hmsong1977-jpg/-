const API_KEY = "63684d75567075723738464747746b";
const SERVICE = "tbLnOpendataRtmsV";
const START = 1;
const END = 100;
const LIVE_URLS = [
  `http://openapi.seoul.go.kr:8088/${API_KEY}/json/${SERVICE}/${START}/${END}/`,
  `https://openapi.seoul.go.kr:8088/${API_KEY}/json/${SERVICE}/${START}/${END}/`,
];

const state = {
  rows: [],
  usage: "전체",
  sortBy: "max",
  selected: "",
  source: "",
};

const el = {
  sourceBadge: document.getElementById("sourceBadge"),
  reloadBtn: document.getElementById("reloadBtn"),
  kpiDistrict: document.getElementById("kpiDistrict"),
  kpiDistrictSub: document.getElementById("kpiDistrictSub"),
  kpiMax: document.getElementById("kpiMax"),
  kpiMaxSub: document.getElementById("kpiMaxSub"),
  kpiAvg: document.getElementById("kpiAvg"),
  kpiAvgSub: document.getElementById("kpiAvgSub"),
  kpiCount: document.getElementById("kpiCount"),
  kpiCountSub: document.getElementById("kpiCountSub"),
  usageFilters: document.getElementById("usageFilters"),
  sortBy: document.getElementById("sortBy"),
  rankHint: document.getElementById("rankHint"),
  rankList: document.getElementById("rankList"),
  detailTitle: document.getElementById("detailTitle"),
  detailHint: document.getElementById("detailHint"),
  dealBody: document.getElementById("dealBody"),
  status: document.getElementById("status"),
};

function showStatus(message) {
  if (!message) {
    el.status.hidden = true;
    el.status.textContent = "";
    return;
  }
  el.status.hidden = false;
  el.status.textContent = message;
}

function toAmount(value) {
  const n = Number(String(value ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function toArea(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function formatMan(man) {
  const n = Math.round(toAmount(man));
  if (n >= 10000) {
    const eok = Math.floor(n / 10000);
    const rest = n % 10000;
    return rest === 0 ? `${eok}억` : `${eok}억 ${rest.toLocaleString("ko-KR")}만`;
  }
  return `${n.toLocaleString("ko-KR")}만`;
}

function formatDay(value) {
  const s = String(value || "");
  if (s.length !== 8) return s || "-";
  return `${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6, 8)}`;
}

function isCancelled(row) {
  return Boolean(String(row.RTRCN_DAY || "").trim());
}

async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function normalizePayload(data, sourceLabel) {
  if (data.tbLnOpendataRtmsV?.row) {
    return {
      rows: data.tbLnOpendataRtmsV.row,
      total: data.tbLnOpendataRtmsV.list_total_count,
      source: sourceLabel,
    };
  }
  if (Array.isArray(data.rows)) {
    return { rows: data.rows, total: data.totalCount, source: sourceLabel };
  }
  throw new Error("응답 형식을 해석할 수 없습니다.");
}

async function loadRows() {
  const liveAttempts = LIVE_URLS.map(async (url) => {
    const data = await fetchJson(url);
    return normalizePayload(data, "실시간 API · 1~100건");
  });
  const live = await Promise.allSettled(liveAttempts);
  const ok = live.find((item) => item.status === "fulfilled");
  if (ok) return ok.value;

  try {
    const data = await fetchJson("./data.json");
    return normalizePayload(data, "로컬 표본 · 최신 100건");
  } catch (err) {
    const liveErrors = live
      .filter((item) => item.status === "rejected")
      .map((item) => item.reason.message)
      .join(" | ");
    throw new Error(`${liveErrors} | data.json → ${err.message}`);
  }
}

function activeRows() {
  return state.rows.filter((row) => {
    if (isCancelled(row)) return false;
    if (state.usage !== "전체" && row.BLDG_USG !== state.usage) return false;
    return Boolean(row.CGG_NM);
  });
}

function rankDistricts(rows) {
  const map = new Map();
  for (const row of rows) {
    const name = row.CGG_NM;
    const amt = toAmount(row.THING_AMT);
    const area = toArea(row.ARCH_AREA);
    if (!map.has(name)) {
      map.set(name, {
        name,
        count: 0,
        sum: 0,
        max: 0,
        pyeongSum: 0,
        pyeongCount: 0,
        maxRow: row,
      });
    }
    const item = map.get(name);
    item.count += 1;
    item.sum += amt;
    if (amt > item.max) {
      item.max = amt;
      item.maxRow = row;
    }
    if (area > 0) {
      item.pyeongSum += amt / area;
      item.pyeongCount += 1;
    }
  }

  const metric = {
    max: (d) => d.max,
    avg: (d) => (d.count ? d.sum / d.count : 0),
    pyeong: (d) => (d.pyeongCount ? d.pyeongSum / d.pyeongCount : 0),
  }[state.sortBy];

  return [...map.values()]
    .map((d) => ({
      ...d,
      avg: d.count ? d.sum / d.count : 0,
      pyeong: d.pyeongCount ? d.pyeongSum / d.pyeongCount : 0,
      score: metric(d),
    }))
    .sort((a, b) => b.score - a.score);
}

function renderFilters(rows) {
  const usages = ["전체", ...new Set(rows.map((r) => r.BLDG_USG).filter(Boolean))];
  el.usageFilters.innerHTML = usages
    .map(
      (name) =>
        `<button type="button" class="chip${name === state.usage ? " active" : ""}" data-usage="${name}">${name}</button>`
    )
    .join("");
}

function renderKpis(ranked, rows) {
  const top = ranked[0];
  const maxDeal = rows.reduce((best, row) => (toAmount(row.THING_AMT) > toAmount(best?.THING_AMT) ? row : best), null);
  const avg = rows.length ? rows.reduce((sum, row) => sum + toAmount(row.THING_AMT), 0) / rows.length : 0;

  el.kpiDistrict.textContent = top ? top.name : "데이터 없음";
  el.kpiDistrictSub.textContent = {
    max: "최고 거래가 기준 1위",
    avg: "평균 거래가 기준 1위",
    pyeong: "㎡당 단가 기준 1위",
  }[state.sortBy];
  el.kpiMax.textContent = maxDeal ? formatMan(maxDeal.THING_AMT) : "—";
  el.kpiMaxSub.textContent = maxDeal
    ? `${maxDeal.CGG_NM} ${maxDeal.STDG_NM} · ${maxDeal.BLDG_NM || "건물명 없음"}`
    : "표본 없음";
  el.kpiAvg.textContent = rows.length ? formatMan(avg) : "—";
  el.kpiAvgSub.textContent = `${state.usage} 필터 적용`;
  el.kpiCount.textContent = `${rows.length}건`;
  el.kpiCountSub.textContent = `자치구 ${ranked.length}곳 · API는 1~100만 조회`;
}

function scoreLabel(district) {
  if (state.sortBy === "pyeong") return `${district.pyeong.toFixed(0)}만/㎡`;
  if (state.sortBy === "avg") return formatMan(district.avg);
  return formatMan(district.max);
}

function renderRanks(ranked) {
  if (!ranked.length) {
    el.rankList.innerHTML = `<p class="empty">조건에 맞는 거래가 없습니다.</p>`;
    return;
  }
  const maxScore = ranked[0].score || 1;
  el.rankHint.textContent = {
    max: "최고 거래가 높은 순 · 최신 100건 표본",
    avg: "평균 거래가 높은 순 · 최신 100건 표본",
    pyeong: "㎡당 단가 높은 순 · 최신 100건 표본",
  }[state.sortBy];

  el.rankList.innerHTML = ranked
    .map((district, index) => {
      const rank = index + 1;
      const active = district.name === state.selected ? " active" : "";
      const width = Math.max(8, (district.score / maxScore) * 100);
      return `
        <button type="button" class="rank-row${active}" data-gu="${district.name}" data-rank="${rank}">
          <span class="rank-no">${rank}</span>
          <span>${district.name}</span>
          <span class="bar-track"><span class="bar-fill" style="width:${width}%"></span></span>
          <span class="rank-val">${scoreLabel(district)} · ${district.count}건</span>
        </button>`;
    })
    .join("");

  requestAnimationFrame(() => {
    el.rankList.querySelectorAll(".bar-fill").forEach((bar) => {
      const width = bar.style.width;
      bar.style.width = "0";
      requestAnimationFrame(() => {
        bar.style.width = width;
      });
    });
  });
}

function renderTable(rows) {
  const filtered = state.selected ? rows.filter((row) => row.CGG_NM === state.selected) : rows;
  const sorted = [...filtered].sort((a, b) => toAmount(b.THING_AMT) - toAmount(a.THING_AMT));
  el.detailTitle.textContent = state.selected ? `${state.selected} 거래 상세` : "거래 상세";
  el.detailHint.textContent = state.selected
    ? `${sorted.length}건 · 금액 높은 순`
    : "자치구를 선택하면 해당 거래만 봅니다.";

  if (!sorted.length) {
    el.dealBody.innerHTML = `<tr><td colspan="6" class="empty">표시할 거래가 없습니다.</td></tr>`;
    return;
  }

  el.dealBody.innerHTML = sorted
    .map((row) => {
      const area = toArea(row.ARCH_AREA);
      return `<tr>
        <td>${formatDay(row.CTRT_DAY)}</td>
        <td>${row.CGG_NM}</td>
        <td>${row.STDG_NM} · ${row.BLDG_NM || "-"}</td>
        <td>${row.BLDG_USG || "-"}</td>
        <td>${area ? `${area.toFixed(1)}㎡` : "-"}</td>
        <td class="amt">${formatMan(row.THING_AMT)}</td>
      </tr>`;
    })
    .join("");
}

function render() {
  const rows = activeRows();
  const ranked = rankDistricts(rows);
  if (state.selected && !ranked.some((d) => d.name === state.selected)) state.selected = "";
  renderKpis(ranked, rows);
  renderRanks(ranked);
  renderTable(rows);
}

async function boot() {
  el.sourceBadge.textContent = "데이터 불러오는 중";
  el.sourceBadge.classList.remove("warn");
  showStatus("");
  try {
    const payload = await loadRows();
    state.rows = payload.rows.slice(0, 100);
    state.source = payload.source;
    el.sourceBadge.textContent = payload.source;
    if (payload.source.startsWith("로컬")) el.sourceBadge.classList.add("warn");
    renderFilters(state.rows);
    render();
    if (payload.source.startsWith("로컬")) {
      showStatus("브라우저 CORS 제한으로 실시간 API 대신 로컬 100건 표본을 사용했습니다.");
    }
  } catch (err) {
    el.sourceBadge.textContent = "불러오기 실패";
    el.sourceBadge.classList.add("warn");
    showStatus(`데이터를 가져오지 못했습니다. 로컬 서버로 index.html을 열어 주세요. ${err.message}`);
  }
}

el.usageFilters.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-usage]");
  if (!btn) return;
  state.usage = btn.dataset.usage;
  renderFilters(state.rows);
  render();
});

el.sortBy.addEventListener("change", () => {
  state.sortBy = el.sortBy.value;
  render();
});

el.rankList.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-gu]");
  if (!btn) return;
  state.selected = state.selected === btn.dataset.gu ? "" : btn.dataset.gu;
  render();
});

el.reloadBtn.addEventListener("click", boot);

boot();
