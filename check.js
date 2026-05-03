/* ============================================
   LP人間ドック｜福岡 — check.js
   PageSpeed Insights API 連携・無料セルフチェック
   ============================================ */
(function () {
  'use strict';

  const PSI_ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
  const CATEGORIES = ['performance', 'seo', 'accessibility', 'best-practices'];

  const CATEGORY_LABEL = {
    performance: { ja: '表示速度', en: 'PERFORMANCE' },
    seo: { ja: 'SEO基礎', en: 'SEO' },
    accessibility: { ja: 'アクセシビリティ', en: 'ACCESSIBILITY' },
    'best-practices': { ja: 'ベストプラクティス', en: 'BEST PRACTICES' },
  };

  const LOADING_MESSAGES = [
    'カルテを書いています',
    '問診中…ホームページに耳を澄ましています',
    'SEOの脈を測っています',
    '表示速度の心電図を取っています',
    'スマホ最適化の触診中',
    '改善ポイントを抽出しています',
    'もうすぐ診断結果が出ます',
  ];

  // ---- DOM ----
  const $form = document.getElementById('checkForm');
  const $input = document.getElementById('checkUrl');
  const $btn = document.getElementById('checkBtn');
  const $error = document.getElementById('checkError');
  const $loading = document.getElementById('checkLoading');
  const $loadingSub = document.getElementById('loadingSub');
  const $result = document.getElementById('checkResult');
  const $resultUrl = document.getElementById('resultUrl');
  const $resultNo = document.getElementById('resultNo');
  const $gauges = document.getElementById('gauges');
  const $hintsList = document.getElementById('hintsList');
  const $redo = document.getElementById('resultRedo');

  if (!$form) return;

  let loadingTimer = null;

  // ---- URL バリデーション ----
  function normalizeUrl(raw) {
    if (!raw) return null;
    let v = raw.trim();
    if (!v) return null;
    if (!/^https?:\/\//i.test(v)) {
      v = 'https://' + v;
    }
    try {
      const u = new URL(v);
      if (!['http:', 'https:'].includes(u.protocol)) return null;
      if (!u.hostname || !u.hostname.includes('.')) return null;
      return u.toString();
    } catch (_) {
      return null;
    }
  }

  function showError(msg) {
    $error.textContent = msg;
    $error.classList.add('show');
  }
  function clearError() {
    $error.textContent = '';
    $error.classList.remove('show');
  }

  // ---- ローディング ----
  function startLoading() {
    $loading.classList.add('show');
    $loading.setAttribute('aria-hidden', 'false');
    $result.classList.remove('show');
    $result.setAttribute('aria-hidden', 'true');
    let i = 0;
    $loadingSub.textContent = LOADING_MESSAGES[0];
    loadingTimer = setInterval(() => {
      i = (i + 1) % LOADING_MESSAGES.length;
      $loadingSub.style.opacity = '0';
      setTimeout(() => {
        $loadingSub.textContent = LOADING_MESSAGES[i];
        $loadingSub.style.opacity = '1';
      }, 220);
    }, 3500);
  }
  function stopLoading() {
    if (loadingTimer) clearInterval(loadingTimer);
    loadingTimer = null;
    $loading.classList.remove('show');
    $loading.setAttribute('aria-hidden', 'true');
  }

  // ---- API 呼び出し ----
  async function fetchPSI(targetUrl) {
    const params = new URLSearchParams();
    params.set('url', targetUrl);
    params.set('strategy', 'mobile');
    params.set('key', 'AIzaSyCEpBfCx1zKDJNi4miYQfsEF1gYGJPhGa4');
    CATEGORIES.forEach(c => params.append('category', c));

    const fullUrl = `${PSI_ENDPOINT}?${params.toString()}`;

    // タイムアウト 60秒
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);

    try {
      const res = await fetch(fullUrl, { signal: controller.signal });
      clearTimeout(timeout);
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let detail = '';
        let code = res.status;
        try {
          const j = JSON.parse(text);
          if (j.error && j.error.message) detail = j.error.message;
        } catch (_) { /* noop */ }
        let msg;
        if (code === 429) {
          msg = '本日の無料診断回数の上限に達しました（Google APIの匿名利用制限）。日付が変わってから再度お試しください。';
        } else if (code === 400) {
          msg = 'URLにアクセスできませんでした。URLを確認してください（公開ページ・https推奨）。';
        } else if (code === 500 || code === 503) {
          msg = 'Google側で一時的に診断できませんでした。少し時間をおいて再度お試しください。';
        } else {
          msg = `診断APIエラー (${code})${detail ? ': ' + detail : ''}`;
        }
        throw new Error(msg);
      }
      return await res.json();
    } finally {
      clearTimeout(timeout);
    }
  }

  // ---- パース ----
  function parseResult(json) {
    const lr = json.lighthouseResult || {};
    const cats = lr.categories || {};
    const audits = lr.audits || {};

    const scores = {};
    for (const key of CATEGORIES) {
      const c = cats[key];
      if (c && typeof c.score === 'number') {
        scores[key] = Math.round(c.score * 100);
      } else {
        scores[key] = null;
      }
    }

    // 改善ヒント抽出: 各カテゴリの auditRefs から失敗 (<0.9) かつ重みが高いものを上位抽出
    const hintsByCat = {};
    for (const key of CATEGORIES) {
      const c = cats[key];
      if (!c || !Array.isArray(c.auditRefs)) {
        hintsByCat[key] = [];
        continue;
      }
      const refs = c.auditRefs
        .map(ref => {
          const a = audits[ref.id];
          if (!a) return null;
          const score = (typeof a.score === 'number') ? a.score : 1;
          if (score >= 0.9) return null; // 合格は除外
          return {
            id: ref.id,
            weight: ref.weight || 0,
            score,
            title: a.title || ref.id,
            description: a.description || '',
          };
        })
        .filter(Boolean)
        .sort((a, b) => (b.weight - a.weight) || (a.score - b.score));
      hintsByCat[key] = refs.slice(0, 3);
    }

    return { scores, hintsByCat, finalUrl: lr.finalUrl || lr.requestedUrl || '' };
  }

  // ---- 円形ゲージ生成 ----
  function gaugeColor(score) {
    if (score === null) return '#999';
    if (score >= 80) return '#2f8f6a';
    if (score >= 50) return '#d97a2c';
    return '#c8332b';
  }
  function gaugeGrade(score) {
    if (score === null) return '—';
    if (score >= 90) return 'A';
    if (score >= 80) return 'B';
    if (score >= 70) return 'C';
    if (score >= 50) return 'D';
    return 'F';
  }

  function buildGauge(catKey, score) {
    const label = CATEGORY_LABEL[catKey];
    const color = gaugeColor(score);
    const display = score === null ? '—' : score;
    const dash = score === null ? 0 : score;
    const remaining = 100 - dash;

    // SVGドーナツ：半径45・周長 ≒ 282.74
    const circumference = 2 * Math.PI * 45;
    const offset = circumference * (remaining / 100);

    return `
      <div class="gauge" data-cat="${catKey}">
        <div class="gauge-svg-wrap">
          <svg class="gauge-svg" viewBox="0 0 110 110">
            <circle class="gauge-track" cx="55" cy="55" r="45"></circle>
            <circle class="gauge-bar" cx="55" cy="55" r="45"
              stroke="${color}"
              stroke-dasharray="${circumference}"
              stroke-dashoffset="${circumference}"
              data-final-offset="${offset}"></circle>
          </svg>
          <div class="gauge-center">
            <span class="gauge-score" style="color:${color}">${display}</span>
            <span class="gauge-grade">${gaugeGrade(score)}</span>
          </div>
        </div>
        <div class="gauge-label-ja">${label.ja}</div>
        <div class="gauge-label-en">${label.en}</div>
      </div>
    `;
  }

  function animateGauges() {
    const bars = $gauges.querySelectorAll('.gauge-bar');
    requestAnimationFrame(() => {
      bars.forEach(b => {
        const finalOffset = b.getAttribute('data-final-offset');
        b.style.strokeDashoffset = finalOffset;
      });
    });
  }

  // ---- ヒント生成 ----
  function buildHints(hintsByCat) {
    let html = '';
    for (const key of CATEGORIES) {
      const hints = hintsByCat[key];
      if (!hints || hints.length === 0) continue;
      const label = CATEGORY_LABEL[key].ja;
      html += `<div class="hint-block">
        <div class="hint-cat">${label}</div>
        <ul>`;
      for (const h of hints) {
        const desc = stripMarkdown(h.description);
        html += `<li>
          <span class="hint-title">${escapeHtml(h.title)}</span>
          ${desc ? `<span class="hint-desc">${escapeHtml(desc)}</span>` : ''}
        </li>`;
      }
      html += `</ul></div>`;
    }
    if (!html) {
      html = '<p class="hint-empty">大きな問題は検出されませんでした。さらに詳しく見たい場合は、有料診断でプロの目線をどうぞ。</p>';
    }
    return html;
  }

  function stripMarkdown(s) {
    if (!s) return '';
    // [text](url) → text、過剰な改行除去、長すぎる場合は140字でカット
    let v = String(s).replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    v = v.replace(/\s+/g, ' ').trim();
    if (v.length > 140) v = v.slice(0, 140) + '…';
    return v;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ---- 結果表示 ----
  function renderResult(parsed) {
    $resultUrl.textContent = parsed.finalUrl || $input.value;
    const no = String(Math.floor(Math.random() * 900) + 100);
    $resultNo.textContent = `No. ${no}`;

    let gaugesHtml = '';
    for (const key of CATEGORIES) {
      gaugesHtml += buildGauge(key, parsed.scores[key]);
    }
    $gauges.innerHTML = gaugesHtml;

    $hintsList.innerHTML = buildHints(parsed.hintsByCat);

    $result.classList.add('show');
    $result.setAttribute('aria-hidden', 'false');

    setTimeout(animateGauges, 80);

    // 結果へスクロール
    setTimeout(() => {
      const top = $result.getBoundingClientRect().top + window.scrollY - 80;
      window.scrollTo({ top, behavior: 'smooth' });
    }, 200);
  }

  // ---- イベント ----
  $form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearError();

    const normalized = normalizeUrl($input.value);
    if (!normalized) {
      showError('URLの形式が正しくありません。例：https://example.com');
      return;
    }
    $input.value = normalized;

    $btn.disabled = true;
    $btn.classList.add('is-loading');
    startLoading();

    try {
      const json = await fetchPSI(normalized);
      const parsed = parseResult(json);
      stopLoading();
      renderResult(parsed);
    } catch (err) {
      stopLoading();
      let msg = '診断に失敗しました。';
      if (err && err.name === 'AbortError') {
        msg = '診断がタイムアウトしました。サイトの応答が遅いか、APIが混雑しています。少し時間をおいて再度お試しください。';
      } else if (err && err.message) {
        msg += ' ' + err.message;
      }
      msg += '（解決しない場合は、お申込みフォームから直接ご相談ください）';
      showError(msg);
    } finally {
      $btn.disabled = false;
      $btn.classList.remove('is-loading');
    }
  });

  $redo.addEventListener('click', () => {
    $result.classList.remove('show');
    $result.setAttribute('aria-hidden', 'true');
    $input.value = '';
    clearError();
    setTimeout(() => {
      const top = $form.getBoundingClientRect().top + window.scrollY - 100;
      window.scrollTo({ top, behavior: 'smooth' });
      $input.focus();
    }, 100);
  });

  $input.addEventListener('input', () => {
    if ($error.classList.contains('show')) clearError();
  });
})();
