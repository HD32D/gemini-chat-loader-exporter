// ==UserScript==
// @name              Full Chat Loader & Markdown Exporter for Gemini
// @name:zh-CN        长对话全量加载与 Markdown 导出 - 适用于 Gemini
// @namespace         https://github.com/YOUR_USERNAME/gemini-chat-loader-exporter
// @version           3.0.0
// @description       Auto-scroll to load full Gemini chat history for Ctrl+F search and export complete conversations to Markdown locally.
// @description:zh-CN 一键自动向上加载 Gemini 完整历史对话方便 Ctrl+F 搜索，支持通过油猴菜单自定义延迟并将整段对话纯本地导出为 Markdown 文件。
// @author            YOUR_NAME
// @license           MIT
// @match             https://gemini.google.com/*
// @grant             GM_getValue
// @grant             GM_setValue
// @grant             GM_registerMenuCommand
// @grant             GM_unregisterMenuCommand
// @run-at            document-idle
// ==/UserScript==

(function () {
  'use strict';

  const BAR_ID = 'gemini-helper-bar';
  const DEFAULTS = {
    delayMs: 1000,
    maxStable: 6,
    includeThoughts: false
  };

  // ---------- 中英文双语自动适配 ----------

  const IS_ZH = /^zh\b/i.test(navigator.language || '');

  const I18N = {
    en: {
      btnLoadAll: '⬆ Load All',
      btnExportShort: '⬇ Export MD',
      btnNoChat: '⚠ No chat detected',
      btnStopCount: '⏹ Stop (\$1 turns)',
      btnCheckTop: '⏹ Checking top \$1/\$2 (\$3)',
      btnLoadedAll: '✅ All Loaded (\$1)',
      btnNoContent: '⚠ No content',
      btnExportedCount: '✅ Exported (\$1)',
      menuDelay: '⏱ Scroll interval: \$1 ms',
      menuStable: '🔁 Top-detection retries: \$1',
      menuThoughts: '🧠 Include thoughts in MD: \$1',
      menuLoad: '⬆ Start / Stop Loading Full Chat',
      menuExport: '⬇ Export Current Chat to Markdown',
      stateOn: 'ON',
      stateOff: 'OFF',
      promptDelay: 'Enter scroll wait interval in milliseconds (300 - 10000).\nIncrease to 1500-2500 on slower connections:',
      promptStable: 'Enter top-detection retry count (2 - 20).\nHigher values prevent stopping early on long threads:',
      invalidNumber: 'Please enter a valid number within the allowed range.',
      mdDefaultTitle: 'Gemini_Chat',
      mdExportTime: 'Exported at',
      mdChatLink: 'Source URL',
      mdRoundUser: 'Turn \$1 · User',
      mdThoughtsSummary: 'Thinking Process'
    },
    zh: {
      btnLoadAll: '⬆ 加载全部',
      btnExportShort: '⬇ 导出 MD',
      btnNoChat: '⚠ 未检测到对话区',
      btnStopCount: '⏹ 停止 (\$1 轮)',
      btnCheckTop: '⏹ 判顶 \$1/\$2 (\$3 轮)',
      btnLoadedAll: '✅ 已加载全部 (\$1 轮)',
      btnNoContent: '⚠ 无对话内容',
      btnExportedCount: '✅ 已导出 (\$1 轮)',
      menuDelay: '⏱ 滚动等待时间：\$1 ms',
      menuStable: '🔁 连续无新增判顶次数：\$1 次',
      menuThoughts: '🧠 导出包含思考过程：\$1',
      menuLoad: '⬆ 开始 / 停止加载全部对话',
      menuExport: '⬇ 导出当前对话为 Markdown',
      stateOn: '开启',
      stateOff: '关闭',
      promptDelay: '请输入每次向上滚动后的等待毫秒数（范围 300 ～ 10000）。\n网络较慢时建议设为 1500 ～ 2500：',
      promptStable: '请输入连续无新增时的判顶重试次数（范围 2 ～ 20）。\n超长对话容易卡顿时可适当调大：',
      invalidNumber: '输入无效，请输入规定范围内的数字。',
      mdDefaultTitle: 'Gemini对话',
      mdExportTime: '导出时间',
      mdChatLink: '对话链接',
      mdRoundUser: '第 \$1 轮 · 用户',
      mdThoughtsSummary: '思考过程'
    }
  };

  function t(key, ...args) {
    const dict = IS_ZH ? I18N.zh : I18N.en;
    let str = dict[key] || I18N.en[key] || key;
    args.forEach((val, idx) => {
      str = str.replace(`$${idx + 1}`, String(val));
    });
    return str;
  }

  // ---------- 油猴存储与菜单设置 ----------

  function gmGet(key, fallback) {
    try {
      if (typeof GM_getValue === 'function') {
        return GM_getValue(key, fallback);
      }
    } catch (_) {}
    return fallback;
  }

  function gmSet(key, value) {
    try {
      if (typeof GM_setValue === 'function') {
        GM_setValue(key, value);
      }
    } catch (_) {}
  }

  const config = {
    delayMs: Number(gmGet('delayMs', DEFAULTS.delayMs)) || DEFAULTS.delayMs,
    maxStable: Number(gmGet('maxStable', DEFAULTS.maxStable)) || DEFAULTS.maxStable,
    includeThoughts: Boolean(gmGet('includeThoughts', DEFAULTS.includeThoughts))
  };

  let menuIds = [];
  let menusInitialized = false;

  function registerMenus() {
    if (typeof GM_registerMenuCommand !== 'function') return;

    const canUnregister = typeof GM_unregisterMenuCommand === 'function';
    if (menusInitialized && !canUnregister) return;

    if (canUnregister && menuIds.length > 0) {
      menuIds.forEach((id) => {
        try {
          GM_unregisterMenuCommand(id);
        } catch (_) {}
      });
      menuIds = [];
    }

    const addMenu = (label, handler) => {
      const id = GM_registerMenuCommand(label, handler);
      if (id !== undefined) menuIds.push(id);
    };

    addMenu(t('menuDelay', config.delayMs), () => {
      const input = window.prompt(t('promptDelay'), String(config.delayMs));
      if (input === null) return;
      const val = parseInt(input.trim(), 10);
      if (Number.isNaN(val) || val < 300 || val > 10000) {
        window.alert(t('invalidNumber'));
        return;
      }
      config.delayMs = val;
      gmSet('delayMs', val);
      registerMenus();
    });

    addMenu(t('menuStable', config.maxStable), () => {
      const input = window.prompt(t('promptStable'), String(config.maxStable));
      if (input === null) return;
      const val = parseInt(input.trim(), 10);
      if (Number.isNaN(val) || val < 2 || val > 20) {
        window.alert(t('invalidNumber'));
        return;
      }
      config.maxStable = val;
      gmSet('maxStable', val);
      registerMenus();
    });

    const thoughtState = config.includeThoughts ? t('stateOn') : t('stateOff');
    addMenu(t('menuThoughts', thoughtState), () => {
      config.includeThoughts = !config.includeThoughts;
      gmSet('includeThoughts', config.includeThoughts);
      registerMenus();
    });

    addMenu(t('menuLoad'), () => toggleLoad());
    addMenu(t('menuExport'), () => exportMarkdown());

    menusInitialized = true;
  }

  // ---------- 全量向上加载逻辑 ----------

  let isRunning = false;
  let runId = 0;
  let lastHref = location.href;
  let loadBtnEl = null;
  let exportBtnEl = null;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
      return;
    }

    const container = findScrollContainer();
    if (!container) {
      setBtn(loadBtnEl, t('btnNoChat'), '#5f6368');
      setTimeout(() => !isRunning && resetLoadButton(), 2000);
      return;
    }

    const myRunId = ++runId;
    const startHref = location.href;
    isRunning = true;

    let lastHeight = container.scrollHeight;
    let lastCount = getTurnCount(container);
    let stableRounds = 0;

    setBtn(loadBtnEl, t('btnStopCount', lastCount), '#d93025');

    while (isRunning && myRunId === runId) {
      if (location.href !== startHref) {
        resetLoadButton();
        return;
      }

      const waitMs = Number(config.delayMs) || DEFAULTS.delayMs;
      const maxStable = Number(config.maxStable) || DEFAULTS.maxStable;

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
        setBtn(loadBtnEl, t('btnStopCount', currCount), '#d93025');
      } else {
        stableRounds++;

        // 停滞时向下回拉 150px 再拉回顶部，防止懒加载监听器休眠
        if (stableRounds === 2 || stableRounds === 4) {
          container.scrollTop = 150;
          container.dispatchEvent(new Event('scroll', { bubbles: true }));
          await sleep(250);
          if (!isRunning || myRunId !== runId) return;
          container.scrollTop = 0;
          container.dispatchEvent(new Event('scroll', { bubbles: true }));
        }

        setBtn(loadBtnEl, t('btnCheckTop', stableRounds, maxStable, currCount), '#e37400');

        if (stableRounds >= maxStable) {
          isRunning = false;
          setBtn(loadBtnEl, t('btnLoadedAll', currCount), '#188038');
          return;
        }
      }
    }
  }

  // ---------- DOM 转 Markdown 导出逻辑 ----------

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
      return;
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
        sections.push('', `## ${t('mdRoundUser', round)}`, '', text);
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

    setBtn(exportBtnEl, t('btnExportedCount', round), '#137333');
    setTimeout(() => setBtn(exportBtnEl, t('btnExportShort'), '#188038'), 2500);
  }

  // ---------- 悬浮操作栏与 SPA 守护 ----------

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
    if (document.getElementById(BAR_ID) || !document.body) return;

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
  }

  function init() {
    registerMenus();
    mountBar();

    setInterval(() => {
      if (!document.getElementById(BAR_ID)) {
        mountBar();
      }
      if (location.href !== lastHref) {
        lastHref = location.href;
        resetLoadButton();
      }
    }, 1000);
  }

  init();
})();