// Opens the side panel from the toolbar icon, and adds a right-click item that
// sends selected text on any page to the side panel as the job post.

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'use-as-job-post',
    title: 'Write a cover letter for this job post',
    contexts: ['selection'],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'use-as-job-post' || !info.selectionText) return;
  // Open first, while the click still counts as a user gesture.
  const opening = chrome.sidePanel.open({ windowId: tab.windowId });
  await chrome.storage.session.set({ pendingJob: info.selectionText });
  await opening;
});
