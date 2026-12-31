(function () {
  'use strict';

  const BAR_ID = 'gemini-helper-bar';
  const DEFAULTS = {
    delayMs: 1000,
    maxStable: 6,
    includeThoughts: false
  };

  let config = { ...DEFAULTS };
  let isRunning = false;
  let runId = 0;
  let lastHref = location.href;
  let loadBtnEl = null;
  let exportBtnEl = null;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function t(key, subs) {
    if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getMessage) {
      return chrome.i18n.getMessage(key, subs) || key;
    }
    return key;
  }

  function initConfig() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(DEFAULTS, (res) => {
        config = { ...DEFAULTS, ...res };
      });
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (changes.delayMs) config.delayMs = changes.delayMs.newValue;
        if (changes.maxStable) config.maxStable = changes.maxStable.newValue;
        if (changes.includeThoughts) config.includeThoughts = changes.includeThoughts.newValue;
      });
    }
  }

  function findScrollContainer() {
    const selectors = [
      '#chat-history infinite-scroller.chat-history',
      'infinite-scroller.chat-history',
      '[data-test-id="chat-history-container"]',
      '.chat-history-scroll-container'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) return el;
    }

    const candidates = [...document.querySelectorAll('main *')].filter((el) => {
      if (el.closest('bard-sidenav, nav, side-navigation')) return false;
      const style = getComputedStyle(el);
      const scrollable = style.overflowY === 'auto' || style.overflowY === 'scroll';
      return scrollable && el.scrollHeight > el.clientHeight + 100 && el.clientWidth > 400;
    });
    candidates.sort((a, b) => b.scrollHeight - a.scrollHeight);
    return candidates[0] || null;
  }

  function getTurnCount(container) {
    const userQueries = container.querySelectorAll('user-query');
    if (userQueries.length > 0) return userQueries.length;
    return container.querySelectorAll('.conversation-container, [data-test-id="user-query"]').length;
  }

  function setBtn(btn, text, bgColor) {
    if (!btn) return;
    btn.textContent = text;
    btn.style.backgroundColor = bgColor;
  }

  function resetLoadButton() {
    isRunning = false;
    runId++;
    setBtn(loadBtnEl, t('btnLoadAll'), '#1a73e8');
  }

  async function toggleLoad() {
    if (isRunning) {
      resetLoadButton();
      return { ok: true, message: t('msgStopped') };
    }

    const container = findScrollContainer();
    if (!container) {
      setBtn(loadBtnEl, t('btnNoChat'), '#5f6368');
      setTimeout(() => !isRunning && resetLoadButton(), 2000);
      return { ok: false, message: t('msgNoChatArea') };
    }

    const myRunId = ++runId;
    const startHref = location.href;
    isRunning = true;

    let lastHeight = container.scrollHeight;
    let lastCount = getTurnCount(container);
    let stableRounds = 0;

    setBtn(loadBtnEl, t('btnStopCount', [String(lastCount)]), '#d93025');

    (async () => {
      while (isRunning && myRunId === runId) {
        if (location.href !== startHref) {
          resetLoadButton();
          return;
        }

        const waitMs = Number(config.delayMs) || 1000;
        const maxStable = Number(config.maxStable) || 6;

        container.scrollTop = 0;
        container.dispatchEvent(new Event('scroll', { bubbles: true }));

        await sleep(waitMs);
        if (!isRunning || myRunId !== runId) return;

        const currHeight = container.scrollHeight;
        const currCount = getTurnCount(container);

        if (currHeight > lastHeight || currCount > lastCount) {
          lastHeight = currHeight;
          lastCount = currCount;
          stableRounds = 0;
          setBtn(loadBtnEl, t('btnStopCount', [String(currCount)]), '#d93025');
        } else {
          stableRounds++;

          if (stableRounds === 2 || stableRounds === 4) {
            container.scrollTop = 150;
            container.dispatchEvent(new Event('scroll', { bubbles: true }));
            await sleep(250);
            if (!isRunning || myRunId !== runId) return;
            container.scrollTop = 0;
            container.dispatchEvent(new Event('scroll', { bubbles: true }));
          }

          setBtn(
            loadBtnEl,
            t('btnCheckTop', [String(stableRounds), String(maxStable), String(currCount)]),
            '#e37400'
          );

          if (stableRounds >= maxStable) {
            isRunning = false;
            setBtn(loadBtnEl, t('btnLoadedAll', [String(currCount)]), '#188038');
            return;
          }
        }
      }
    })();

    return { ok: true, message: t('msgStartLoad', [String(lastCount)]) };
  }

  // ---------- DOM 转 Markdown ----------

  function isSkippableElement(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = el.tagName.toLowerCase();
    if (['button', 'script', 'style', 'svg', 'mat-icon', 'mat-ripple', 'tts-control'].includes(tag)) {
      return true;
    }
    const cls = el.className && typeof el.className === 'string' ? el.className : '';
    if (/\b(cdk-visually-hidden|sr-only|visually-hidden|response-footer|action-bar|feedback-buttons)\b/.test(cls)) {
      return true;
    }
    if (el.getAttribute('aria-hidden') === 'true' && !cls.includes('katex')) {
      return true;
    }
    return false;
  }

  function extractCodeBlock(el) {
    const codeEl = el.querySelector('pre code') || el.querySelector('pre') || el.querySelector('code');
    if (!codeEl) return '';

    let lang = '';
    const deco = el.querySelector('.code-block-decoration span, .code-block-decoration');
    if (deco) {
      const firstLine = (deco.textContent || '').trim().split(/\s+/)[0];
      if (firstLine && !/^(copy|复制|code)\$/i.test(firstLine)) {
        lang = firstLine.toLowerCase();
      }
    }
    if (!lang) {
      const match = (codeEl.className || '').match(/language-([a-zA-Z0-9_+-]+)/);
      if (match) lang = match[1];
    }

    const raw = (codeEl.textContent || '').replace(/\n+\$/, '');
    const fence = raw.includes('```') ? '````' : '```';
    return `\n\n${fence}${lang}\n${raw}\n${fence}\n\n`;
  }

  function convertTable(tableEl) {
    const rows = [...tableEl.querySelectorAll('tr')];
    if (rows.length === 0) return '';

    const matrix = rows.map((tr) =>
      [...tr.querySelectorAll('th, td')].map((cell) =>
        childrenToMd(cell, 0).replace(/\n+/g, '<br>').replace(/\|/g, '\\|').trim()
      )
    );
    const colCount = Math.max(...matrix.map((r) => r.length));
    if (colCount === 0) return '';

    const padRow = (r) => {
      const copy = [...r];
      while (copy.length < colCount) copy.push('');
      return `| ${copy.join(' | ')} |`;
    };

    const lines = [
      padRow(matrix[0]),
      `| ${Array(colCount).fill('---').join(' | ')} |`,
      ...matrix.slice(1).map(padRow)
    ];
    return `\n\n${lines.join('\n')}\n\n`;
  }

  function childrenToMd(parent, listDepth) {
    let out = '';
    for (const child of parent.childNodes) {
      out += nodeToMd(child, listDepth);
    }
    return out;
  }

  function nodeToMd(node, listDepth = 0) {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.nodeValue || '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    if (isSkippableElement(node)) return '';

    const tag = node.tagName.toLowerCase();
    const cls = typeof node.className === 'string' ? node.className : '';

    if (cls.includes('katex')) {
      const tex = node.querySelector('annotation[encoding="application/x-tex"]');
      if (tex && tex.textContent) {
        const isBlock = cls.includes('katex-display') || Boolean(node.closest('.katex-display'));
        const content = tex.textContent.trim();
        return isBlock ? `\n\n$$\n${content}\n$$\n\n` : `$${content}$`;
      }
    }

    if (tag === 'code-block' || cls.includes('code-block')) {
      if (node.querySelector('pre, code')) {
        return extractCodeBlock(node);
      }
    }
    if (tag === 'pre') {
      return extractCodeBlock(node);
    }

    if (/^h[1-6]$/.test(tag)) {
      const level = parseInt(tag[1], 10);
      const text = childrenToMd(node, listDepth).trim();
      return text ? `\n\n${'#'.repeat(level)} ${text}\n\n` : '';
    }

    switch (tag) {
      case 'p': {
        const text = childrenToMd(node, listDepth).trim();
        return text ? `\n\n${text}\n\n` : '';
      }
      case 'br':
        return '\n';
      case 'hr':
        return '\n\n---\n\n';
      case 'strong':
      case 'b': {
        const text = childrenToMd(node, listDepth).trim();
        return text ? `**${text}**` : '';
      }
      case 'em':
      case 'i': {
        const text = childrenToMd(node, listDepth).trim();
        return text ? `*${text}*` : '';
      }
      case 'del':
      case 's': {
        const text = childrenToMd(node, listDepth).trim();
        return text ? `~~${text}~~` : '';
      }
      case 'code': {
        const text = (node.textContent || '').trim();
        if (!text) return '';
        return text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``;
      }
      case 'a': {
        const href = node.getAttribute('href') || '';
        const text = childrenToMd(node, listDepth).trim() || href;
        if (!href || href.startsWith('javascript:')) return text;
        return `[${text}](${href})`;
      }
      case 'img': {
        const src = node.getAttribute('src') || '';
        const alt = (node.getAttribute('alt') || 'image').trim();
        return src ? `![${alt}](${src})` : '';
      }
      case 'blockquote': {
        const inner = childrenToMd(node, listDepth).trim();
        if (!inner) return '';
        const quoted = inner.split('\n').map((line) => `> ${line}`).join('\n');
        return `\n\n${quoted}\n\n`;
      }
      case 'ul':
      case 'ol': {
        const items = [...node.children].filter((c) => c.tagName.toLowerCase() === 'li');
        const indent = '  '.repeat(listDepth);
        const lines = items.map((li, idx) => {
          const marker = tag === 'ol' ? `${idx + 1}. ` : '- ';
          const content = childrenToMd(li, listDepth + 1).trim().replace(/\n{2,}/g, '\n');
          const indented = content.replace(/\n/g, `\n${indent}  `);
          return `${indent}${marker}${indented}`;
        });
        const prefix = listDepth === 0 ? '\n\n' : '\n';
        const suffix = listDepth === 0 ? '\n\n' : '';
        return `${prefix}${lines.join('\n')}${suffix}`;
      }
      case 'table':
        return convertTable(node);
      default:
        return childrenToMd(node, listDepth);
    }
  }

  function extractUserText(el) {
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.cdk-visually-hidden, .sr-only, button, mat-icon').forEach((n) => n.remove());

    const queryLines = clone.querySelectorAll('.query-text-line');
    if (queryLines.length > 0) {
      return [...queryLines].map((n) => (n.textContent || '').trim()).filter(Boolean).join('\n');
    }
    const queryBox = clone.querySelector('.query-text, [data-test-id="user-query-content"]');
    const target = queryBox || clone;
    return (target.innerText || target.textContent || '').trim();
  }

  function extractModelText(el) {
    const parts = [];

    if (config.includeThoughts) {
      const thoughtEl = el.querySelector('model-thoughts .markdown, .thoughts-content .markdown, model-thoughts');
      if (thoughtEl) {
        const tMd = nodeToMd(thoughtEl, 0).replace(/\n{3,}/g, '\n\n').trim();
        if (tMd) {
          parts.push(`<details>\n<summary>${t('mdThoughtsSummary')}</summary>\n\n${tMd}\n\n</details>`);
        }
      }
    }

    const mdNodes = [...el.querySelectorAll('message-content .markdown, .model-response-text .markdown, .markdown')].filter(
      (n) => !n.closest('model-thoughts, .thoughts-container')
    );

    if (mdNodes.length > 0) {
      const topMdNodes = mdNodes.filter((n) => !mdNodes.some((other) => other !== n && other.contains(n)));
      const body = topMdNodes
        .map((n) => nodeToMd(n, 0).replace(/\n{3,}/g, '\n\n').trim())
        .filter(Boolean)
        .join('\n\n');
      if (body) parts.push(body);
    } else {
      const fallback = (el.innerText || el.textContent || '').trim();
      if (fallback) parts.push(fallback);
    }

    return parts.join('\n\n').trim();
  }

  function getConversationTitle() {
    const fallbackTitle = t('mdDefaultTitle');
    const activeTitle = document.querySelector(
      '.conversation.selected .conversation-title, [aria-current="page"] .conversation-title, .conversation-title-container'
    );
    let title = (activeTitle && activeTitle.textContent) || document.title || fallbackTitle;
    title = title.replace(/\s*[-–|]\s*Google\s*Gemini$/i, '').replace(/^Google\s*Gemini$/i, fallbackTitle).trim();
    return title || fallbackTitle;
  }

  function formatTimestamp(date) {
    const p = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
  }

  function exportMarkdown() {
    const container = findScrollContainer() || document.querySelector('main') || document.body;
    const blocks = [...container.querySelectorAll('user-query, model-response')];

    if (blocks.length === 0) {
      setBtn(exportBtnEl, t('btnNoContent'), '#5f6368');
      setTimeout(() => setBtn(exportBtnEl, t('btnExportShort'), '#188038'), 2000);
      return { ok: false, message: t('msgNoExportContent') };
    }

    const title = getConversationTitle();
    const now = new Date();
    const sections = [
      `# ${title}`,
      '',
      `- **${t('mdExportTime')}**: ${now.toLocaleString()}`,
      `- **${t('mdChatLink')}**: ${location.href}`,
      '',
      '---'
    ];

    let round = 0;
    for (const block of blocks) {
      const tag = block.tagName.toLowerCase();
      if (tag === 'user-query') {
        const text = extractUserText(block);
        if (!text) continue;
        round++;
        sections.push('', `## ${t('mdRoundUser', [String(round)])}`, '', text);
      } else if (tag === 'model-response') {
        const text = extractModelText(block);
        if (!text) continue;
        sections.push('', `### Gemini`, '', text, '', '---');
      }
    }

    const markdown = sections.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
    const safeTitle = title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    const filename = `${safeTitle}_${formatTimestamp(now)}.md`;

    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);

    setBtn(exportBtnEl, t('btnExportedCount', [String(round)]), '#137333');
    setTimeout(() => setBtn(exportBtnEl, t('btnExportShort'), '#188038'), 2500);
    return { ok: true, message: t('msgExportSuccess', [String(round), filename]) };
  }

  // ---------- 悬浮操作栏 ----------

  function createPillButton(text, bgColor) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = text;
    Object.assign(btn.style, {
      padding: '7px 13px',
      fontSize: '13px',
      fontWeight: '500',
      color: '#ffffff',
      backgroundColor: bgColor,
      border: 'none',
      borderRadius: '18px',
      cursor: 'pointer',
      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.22)',
      opacity: '0.9',
      transition: 'opacity 0.2s, background-color 0.2s',
      userSelect: 'none'
    });
    btn.addEventListener('mouseenter', () => { btn.style.opacity = '1'; });
    btn.addEventListener('mouseleave', () => { btn.style.opacity = '0.9'; });
    return btn;
  }

  function mountBar() {
    if (document.getElementById(BAR_ID)) return;

    const bar = document.createElement('div');
    bar.id = BAR_ID;
    Object.assign(bar.style, {
      position: 'fixed',
      top: '72px',
      right: '24px',
      zIndex: '99999',
      display: 'flex',
      gap: '8px',
      alignItems: 'center'
    });

    loadBtnEl = createPillButton(t('btnLoadAll'), '#1a73e8');
    exportBtnEl = createPillButton(t('btnExportShort'), '#188038');

    loadBtnEl.addEventListener('click', () => toggleLoad());
    exportBtnEl.addEventListener('click', () => exportMarkdown());

    bar.appendChild(loadBtnEl);
    bar.appendChild(exportBtnEl);
    document.body.appendChild(bar);

    setInterval(() => {
      if (location.href !== lastHref) {
        lastHref = location.href;
        resetLoadButton();
      }
    }, 1000);
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || !msg.type) return;
      if (msg.type === 'TOGGLE_LOAD') {
        toggleLoad().then(sendResponse);
        return true;
      }
      if (msg.type === 'EXPORT_MD') {
        sendResponse(exportMarkdown());
        return false;
      }
    });
  }

  initConfig();
  mountBar();
})();