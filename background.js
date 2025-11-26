// Create context menu on extension install
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "take-screenshot",
    title: "Take Screenshot",
    contexts: ["page", "selection"]
  });
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "take-screenshot") {
    enterScreenshotMode(tab.id);
  }
});

// Handle keyboard shortcut
chrome.commands.onCommand.addListener((command) => {
  if (command === "take-screenshot") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        enterScreenshotMode(tabs[0].id);
      }
    });
  }
});

// Handle extension icon click
chrome.action.onClicked.addListener((tab) => {
  enterScreenshotMode(tab.id);
});

// Enter screenshot selection mode
function enterScreenshotMode(tabId) {
  chrome.tabs.sendMessage(tabId, { action: "enterSelectionMode" }).catch(() => {
    // If content script isn't ready, inject it first
    chrome.scripting.executeScript({
      target: { tabId },
      files: ["content-script.js"]
    }).then(() => {
      chrome.scripting.insertCSS({
        target: { tabId },
        files: ["styles.css"]
      }).then(() => {
        chrome.tabs.sendMessage(tabId, { action: "enterSelectionMode" });
      });
    });
  });
}

// Handle screenshot capture request from content script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "captureScreenshot") {
    const { x, y, width, height, devicePixelRatio, scrollX, scrollY, pageWidth, pageHeight } = request.selection;
    
    // Use Chrome DevTools Protocol to capture screenshot with clip
    captureScreenshotWithCDP(sender.tab.id, x, y, width, height, devicePixelRatio, scrollX, scrollY, pageWidth, pageHeight)
      .then((imageData) => {
        // Send to content script for clipboard copy
        return copyToClipboard(sender.tab.id, imageData);
      })
      .then(() => {
        sendResponse({ success: true });
      })
      .catch((error) => {
        sendResponse({ success: false, error: error.message });
      });

    return true; // Keep channel open for async response
  }
});

// Capture screenshot using Chrome DevTools Protocol (like DevTools "Capture node screenshot")
async function captureScreenshotWithCDP(tabId, x, y, width, height, devicePixelRatio, scrollX, scrollY, pageWidth, pageHeight) {
  return new Promise((resolve, reject) => {
    // Attach debugger to use CDP
    chrome.debugger.attach({ tabId }, "1.0", () => {
      if (chrome.runtime.lastError) {
        reject(new Error(`Failed to attach debugger: ${chrome.runtime.lastError.message}`));
        return;
      }

      // Get layout metrics to understand the page structure
      chrome.debugger.sendCommand(
        { tabId },
        "Page.getLayoutMetrics",
        {},
        (layoutMetrics) => {
          if (chrome.runtime.lastError) {
            chrome.debugger.detach({ tabId });
            reject(new Error(`Failed to get layout metrics: ${chrome.runtime.lastError.message}`));
            return;
          }

          // Get both viewport and content dimensions
          const viewport = layoutMetrics.visualViewport || layoutMetrics.cssLayoutViewport;
          const contentSize = layoutMetrics.contentSize;
          
          // Use content size for maximum bounds, but ensure we don't exceed it
          const maxWidth = contentSize ? contentSize.width : (pageWidth || viewport.clientWidth);
          const maxHeight = contentSize ? contentSize.height : (pageHeight || viewport.clientHeight);

          // Element coordinates are in viewport space
          // We need to capture the full element, so use the exact coordinates
          // but ensure they're within the page bounds
          const clipX = Math.max(0, Math.min(x, maxWidth));
          const clipY = Math.max(0, Math.min(y, maxHeight));
          
          // Use the full element dimensions
          // Don't clamp to viewport - capture the entire element
          const clipWidth = Math.min(width, maxWidth - clipX);
          const clipHeight = Math.min(height, maxHeight - clipY);

          // Ensure valid dimensions
          if (clipWidth <= 0 || clipHeight <= 0) {
            chrome.debugger.detach({ tabId });
            reject(new Error("Invalid selection dimensions"));
            return;
          }

          // Capture screenshot with clip parameter (like DevTools "Capture node screenshot")
          // CDP clip coordinates are in device-independent pixels
          chrome.debugger.sendCommand(
            { tabId },
            "Page.captureScreenshot",
            {
              format: "png",
              clip: {
                x: clipX,
                y: clipY,
                width: clipWidth,
                height: clipHeight,
                scale: 1.0 // CDP handles device pixel ratio internally
              }
            },
            (result) => {
              // Detach debugger immediately after capture
              chrome.debugger.detach({ tabId }, () => {
                // Ignore detach errors
              });

              if (chrome.runtime.lastError) {
                reject(new Error(`Failed to capture screenshot: ${chrome.runtime.lastError.message}`));
                return;
              }

              if (result && result.data) {
                resolve(result.data);
              } else {
                reject(new Error("No screenshot data returned"));
              }
            }
          );
        }
      );
    });
  });
}

// Copy image data to clipboard via content script
async function copyToClipboard(tabId, imageData) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(
      tabId,
      {
        action: "copyToClipboard",
        imageData: imageData
      },
      (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (response && response.success) {
          resolve();
        } else {
          reject(new Error(response?.error || "Failed to copy to clipboard"));
        }
      }
    );
  });
}

