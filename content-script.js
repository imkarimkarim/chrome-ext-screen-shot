let isSelectionMode = false;
let overlay = null;
let highlightBox = null;
let currentElement = null;

// Listen for messages from background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "enterSelectionMode") {
    enterSelectionMode();
    sendResponse({ success: true });
  } else if (request.action === "copyToClipboard") {
    copyImageToClipboard(request.imageData)
      .then(() => {
        sendResponse({ success: true });
      })
      .catch((error) => {
        sendResponse({ success: false, error: error.message });
      });
    return true; // Keep channel open for async response
  }
  return true;
});

function enterSelectionMode() {
  if (isSelectionMode) return;
  
  isSelectionMode = true;
  currentElement = null;
  
  // Create overlay - transparent so we can see elements
  overlay = document.createElement("div");
  overlay.id = "screenshot-overlay";
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: transparent;
    z-index: 999999;
    cursor: crosshair;
    user-select: none;
    pointer-events: none;
  `;
  
  // Create highlight box (like DevTools element selector) - gray color
  highlightBox = document.createElement("div");
  highlightBox.id = "screenshot-highlight";
  highlightBox.style.cssText = `
    position: absolute;
    border: 2px solid #808080;
    background: rgba(128, 128, 128, 0.1);
    pointer-events: none;
    display: none;
    box-sizing: border-box;
    z-index: 1000000;
  `;
  
  overlay.appendChild(highlightBox);
  document.body.appendChild(overlay);
  
  // Add event listeners to document (not overlay, since overlay has pointer-events: none)
  document.addEventListener("mousemove", handleMouseMove, true);
  document.addEventListener("click", handleClick, true);
  document.addEventListener("keydown", handleKeyDown);
  
  // Prevent page scrolling
  document.body.style.overflow = "hidden";
}

function handleMouseMove(e) {
  if (!isSelectionMode) return;
  
  // Find element at mouse position (like DevTools element selector)
  const element = document.elementFromPoint(e.clientX, e.clientY);
  
  // Skip if hovering over our own overlay elements
  if (!element || element === overlay || element === highlightBox || overlay.contains(element)) {
    return;
  }
  
  // Skip if it's the body or html (too large)
  if (element === document.body || element === document.documentElement) {
    clearHighlight();
    return;
  }
  
  // Update highlight if element changed
  if (element !== currentElement) {
    clearHighlight();
    highlightElement(element);
    currentElement = element;
  }
  
  // Update highlight box position
  updateHighlightBox(element);
}

function highlightElement(element) {
  // We only use highlightBox, not element outline (to avoid double border)
  // No need to modify element styles
}

function clearHighlight() {
  if (currentElement) {
    // Restore any styles if we modified them (currently we don't)
    currentElement = null;
  }
  
  if (highlightBox) {
    highlightBox.style.display = "none";
  }
}

function updateHighlightBox(element) {
  if (!element || !highlightBox) return;
  
  const rect = element.getBoundingClientRect();
  const scrollX = window.scrollX || window.pageXOffset;
  const scrollY = window.scrollY || window.pageYOffset;
  
  highlightBox.style.display = "block";
  highlightBox.style.left = `${rect.left + scrollX}px`;
  highlightBox.style.top = `${rect.top + scrollY}px`;
  highlightBox.style.width = `${rect.width}px`;
  highlightBox.style.height = `${rect.height}px`;
}

function handleClick(e) {
  if (!isSelectionMode) return;
  
  e.preventDefault();
  e.stopPropagation();
  
  // Find element at click position
  const element = document.elementFromPoint(e.clientX, e.clientY);
  
  // Skip if clicking on overlay or invalid element
  if (!element || element === overlay || element === highlightBox || overlay.contains(element)) {
    return;
  }
  
  // Skip body/html
  if (element === document.body || element === document.documentElement) {
    exitSelectionMode();
    return;
  }
  
  // Capture the selected element
  captureElementScreenshot(element);
}

function handleKeyDown(e) {
  if (!isSelectionMode) return;
  
  if (e.key === "Escape") {
    exitSelectionMode();
    e.preventDefault();
    e.stopPropagation();
  }
}

function captureElementScreenshot(element) {
  // Get element's bounding box BEFORE hiding overlay
  // Use getBoundingClientRect for accurate position
  const rect = element.getBoundingClientRect();
  const scrollX = window.scrollX || window.pageXOffset;
  const scrollY = window.scrollY || window.pageYOffset;
  
  // Get viewport dimensions
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  
  // Calculate the VISIBLE portion of the element (intersect with viewport)
  // This prevents capturing empty space from parts outside the viewport
  const elementLeft = rect.left;
  const elementTop = rect.top;
  const elementRight = rect.right;
  const elementBottom = rect.bottom;
  
  // Intersect element bounds with viewport
  const visibleLeft = Math.max(0, elementLeft);
  const visibleTop = Math.max(0, elementTop);
  const visibleRight = Math.min(viewportWidth, elementRight);
  const visibleBottom = Math.min(viewportHeight, elementBottom);
  
  // Calculate visible dimensions
  const visibleWidth = Math.max(0, visibleRight - visibleLeft);
  const visibleHeight = Math.max(0, visibleBottom - visibleTop);
  
  // Only capture if there's visible content
  if (visibleWidth <= 0 || visibleHeight <= 0) {
    showErrorFeedback("Element is not visible in viewport");
    exitSelectionMode();
    return;
  }
  
  // Add device pixel ratio for accurate CDP capture
  const dpr = window.devicePixelRatio || 1;
  
  // Convert to viewport coordinates for CDP
  // Only capture the visible portion to avoid empty space
  const viewportSelection = {
    x: visibleLeft, // Viewport-relative X (only visible part)
    y: visibleTop,   // Viewport-relative Y (only visible part)
    width: Math.round(visibleWidth),
    height: Math.round(visibleHeight),
    devicePixelRatio: dpr,
    scrollX: scrollX,
    scrollY: scrollY,
    // Include full page dimensions for better clipping
    pageWidth: Math.max(document.documentElement.scrollWidth, window.innerWidth),
    pageHeight: Math.max(document.documentElement.scrollHeight, window.innerHeight)
  };
  
  // Hide overlay and highlight before capturing to avoid them in screenshot
  if (overlay) {
    overlay.style.visibility = "hidden";
  }
  clearHighlight();
  
  // Use requestAnimationFrame to ensure DOM updates before capture
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      // Send capture request to background script
      chrome.runtime.sendMessage(
        {
          action: "captureScreenshot",
          selection: viewportSelection
        },
        (response) => {
          // Always exit selection mode (overlay will be removed)
          if (response && response.success) {
            showSuccessFeedback();
          } else {
            showErrorFeedback(response?.error || "Failed to capture screenshot");
          }
          exitSelectionMode();
        }
      );
    });
  });
}

function showSuccessFeedback() {
  const feedback = document.createElement("div");
  feedback.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    background: #4CAF50;
    color: white;
    padding: 12px 24px;
    border-radius: 4px;
    z-index: 1000000;
    font-family: Arial, sans-serif;
    font-size: 14px;
    box-shadow: 0 2px 8px rgba(0,0,0,0.2);
  `;
  feedback.textContent = "Screenshot copied to clipboard!";
  document.body.appendChild(feedback);
  
  setTimeout(() => {
    feedback.remove();
  }, 2000);
}

function showErrorFeedback(error) {
  const feedback = document.createElement("div");
  feedback.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    background: #f44336;
    color: white;
    padding: 12px 24px;
    border-radius: 4px;
    z-index: 1000000;
    font-family: Arial, sans-serif;
    font-size: 14px;
    box-shadow: 0 2px 8px rgba(0,0,0,0.2);
  `;
  feedback.textContent = `Error: ${error}`;
  document.body.appendChild(feedback);
  
  setTimeout(() => {
    feedback.remove();
  }, 3000);
}

// Copy base64 image data to clipboard
// CDP returns base64-encoded PNG data
function copyImageToClipboard(base64Data) {
  return new Promise((resolve, reject) => {
    // Convert base64 string to image
    const img = new Image();
    img.onload = () => {
      // Create canvas to crop empty space
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      
      // Find the bounding box of non-transparent pixels
      const tempCanvas = document.createElement("canvas");
      tempCanvas.width = img.width;
      tempCanvas.height = img.height;
      const tempCtx = tempCanvas.getContext("2d");
      tempCtx.drawImage(img, 0, 0);
      
      const imageData = tempCtx.getImageData(0, 0, img.width, img.height);
      const data = imageData.data;
      
      // Find bounds of non-transparent content
      // Use a more aggressive approach: scan from edges inward to find content
      let minX = img.width;
      let minY = img.height;
      let maxX = 0;
      let maxY = 0;
      
      // First pass: find all non-transparent pixels
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const alpha = data[(y * img.width + x) * 4 + 3];
          if (alpha > 0) { // Non-transparent pixel
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
          }
        }
      }
      
      // If no content found, use full image
      if (minX >= img.width || minY >= img.height) {
        minX = 0;
        minY = 0;
        maxX = img.width;
        maxY = img.height;
      }
      
      // Second pass: remove empty rows/columns at edges
      // Check bottom edge for empty rows
      let actualMaxY = maxY;
      for (let y = maxY; y >= minY; y--) {
        let hasContent = false;
        for (let x = minX; x <= maxX; x++) {
          const alpha = data[(y * img.width + x) * 4 + 3];
          if (alpha > 0) {
            hasContent = true;
            break;
          }
        }
        if (hasContent) {
          actualMaxY = y;
          break;
        }
      }
      
      // Check right edge for empty columns
      let actualMaxX = maxX;
      for (let x = maxX; x >= minX; x--) {
        let hasContent = false;
        for (let y = minY; y <= actualMaxY; y++) {
          const alpha = data[(y * img.width + x) * 4 + 3];
          if (alpha > 0) {
            hasContent = true;
            break;
          }
        }
        if (hasContent) {
          actualMaxX = x;
          break;
        }
      }
      
      // Use the tighter bounds
      maxX = actualMaxX;
      maxY = actualMaxY;
      
      // Calculate cropped dimensions
      const cropWidth = maxX - minX + 1;
      const cropHeight = maxY - minY + 1;
      
      // Create final canvas with cropped content
      canvas.width = cropWidth;
      canvas.height = cropHeight;
      ctx.drawImage(
        img,
        minX, minY, cropWidth, cropHeight,
        0, 0, cropWidth, cropHeight
      );
      
      // Convert to blob and copy to clipboard
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error("Failed to create blob"));
          return;
        }
        
        navigator.clipboard.write([
          new ClipboardItem({ "image/png": blob })
        ]).then(() => {
          resolve();
        }).catch((error) => {
          reject(error);
        });
      }, "image/png");
    };
    
    img.onerror = () => reject(new Error("Failed to load image"));
    img.src = `data:image/png;base64,${base64Data}`;
  });
}

function exitSelectionMode() {
  if (!isSelectionMode) return;
  
  isSelectionMode = false;
  
  // Clear any highlights
  clearHighlight();
  
  // Remove event listeners
  document.removeEventListener("mousemove", handleMouseMove, true);
  document.removeEventListener("click", handleClick, true);
  document.removeEventListener("keydown", handleKeyDown);
  
  // Remove overlay
  if (overlay) {
    overlay.remove();
    overlay = null;
    highlightBox = null;
  }
  
  // Restore page scrolling
  document.body.style.overflow = "";
}

