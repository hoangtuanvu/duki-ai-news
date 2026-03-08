/**
 * Duki News Extension — Background Service Worker
 * Context menus, omnibox, keyboard shortcuts, badge polling.
 */

importScripts('api.js');

// ═══════════════════════════════════════════════════════════
//  INSTALL — context menus, badge init
// ═══════════════════════════════════════════════════════════

chrome.runtime.onInstalled.addListener(async () => {
  chrome.contextMenus.create({ id: 'mark-page-read', title: 'Mark as read in Duki News', contexts: ['page'] });
  chrome.contextMenus.create({ id: 'mark-link-read', title: 'Mark link as read in Duki News', contexts: ['link'] });

  if (await dukiApi.isAuthenticated()) {
    await dukiApi.fetchUnseenCount();
  }
});

chrome.runtime.onStartup.addListener(async () => {
  if (await dukiApi.isAuthenticated()) {
    await dukiApi.fetchUnseenCount();
  }
});

// Poll unseen count every 5 minutes
chrome.alarms.create('refresh-unseen', { periodInMinutes: 5 });

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'refresh-unseen' && await dukiApi.isAuthenticated()) {
    await dukiApi.fetchUnseenCount();
  }
});

// ═══════════════════════════════════════════════════════════
//  CONTEXT MENUS
// ═══════════════════════════════════════════════════════════

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!await dukiApi.isAuthenticated()) {
    notify('Sign in required', 'Click the Duki News icon to sign in first.');
    return;
  }

  const url = info.menuItemId === 'mark-link-read' ? info.linkUrl : (tab?.url || info.pageUrl);
  if (!url || url.startsWith('chrome') || url.startsWith('about:')) {
    notify('Cannot mark', 'Cannot mark internal browser pages.');
    return;
  }

  // Send URL to content script for metadata, then try to find matching article
  feedbackToTab(tab, 'Looking up article…');

  // We can't directly match URL to article ID from extension,
  // so we notify the user to mark from the feed instead
  feedbackToTab(tab, 'Open Duki News popup to manage your feed');
});

// ═══════════════════════════════════════════════════════════
//  OMNIBOX — type "duki <query>" in the address bar
// ═══════════════════════════════════════════════════════════

chrome.omnibox.onInputStarted.addListener(() => {
  chrome.omnibox.setDefaultSuggestion({
    description: 'Duki News: open your unseen feed',
  });
});

chrome.omnibox.onInputEntered.addListener(async (text, disposition) => {
  // Open the web app feed
  const apiUrl = await dukiApi.getApiUrl();
  const webUrl = apiUrl.replace('api.', '').replace('/api', '') || 'https://dukinews.com';
  chrome.tabs.create({ url: webUrl });
});

// ═══════════════════════════════════════════════════════════
//  KEYBOARD SHORTCUTS
// ═══════════════════════════════════════════════════════════

chrome.commands.onCommand.addListener(async (command) => {
  if (!await dukiApi.isAuthenticated()) {
    notify('Sign in required', 'Click the Duki News icon to sign in first.');
    return;
  }

  if (command === 'mark-seen') {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.url || tab.url.startsWith('chrome') || tab.url.startsWith('about:')) {
        notify('Cannot mark', 'Cannot mark internal browser pages.');
        return;
      }
      feedbackToTab(tab, 'Open Duki News popup to mark articles');
    } catch (err) {
      notify('Error', err.message || 'Failed to process');
    }
  }
});

// ═══════════════════════════════════════════════════════════
//  MESSAGE HANDLING (from popup / content scripts)
// ═══════════════════════════════════════════════════════════

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'CHECK_AUTH') {
    dukiApi.isAuthenticated().then(a => reply({ authenticated: a })).catch(() => reply({ authenticated: false }));
    return true;
  }
  if (msg.type === 'GET_UNSEEN') {
    dukiApi.getUnseenArticles(msg.limit || 10, msg.offset || 0)
      .then(r => reply({ success: true, data: r }))
      .catch(e => reply({ success: false, error: e.message }));
    return true;
  }
  if (msg.type === 'MARK_SEEN') {
    dukiApi.markArticleSeen(msg.articleId)
      .then(r => {
        dukiApi.fetchUnseenCount();
        reply({ success: true, data: r });
      })
      .catch(e => reply({ success: false, error: e.message }));
    return true;
  }
  if (msg.type === 'REFRESH_BADGE') {
    dukiApi.fetchUnseenCount().then(c => reply({ count: c })).catch(() => reply({ count: 0 }));
    return true;
  }
  if (msg.type === 'GET_PAGE_META') {
    return false;
  }
});

// ═══════════════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════════════

function notify(title, message) {
  chrome.notifications.create({
    type: 'basic', iconUrl: 'icons/icon128.png', title, message, silent: false,
  });
}

async function feedbackToTab(tab, message) {
  try {
    if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'SHOW_FEEDBACK', message });
  } catch { /* content script may not be loaded */ }
}

function xmlEscape(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
