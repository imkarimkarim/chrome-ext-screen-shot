# Chrome Extension Screenshot Tool

A Firefox-like screenshot tool for Chrome that lets you capture clean screenshots of webpage elements.

![Demo](demo.gif)

## Installation

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (toggle in top-right)
3. Click **Load unpacked**
4. Select this folder
5. Click **Allow** when Chrome asks for debugger permission (required for the extension to work)

## Usage

**Trigger screenshot mode:**
- Right-click → "Take Screenshot"
- Press `Ctrl+Shift+S` (Mac: `Cmd+Shift+S`)
- Click the extension icon

**Capture:**
1. Move mouse over elements (they'll highlight in gray)
2. Click the element you want
3. Screenshot is copied to clipboard automatically

Press `Escape` to cancel.

## Features

- Hover to highlight elements (like DevTools)
- Automatic clipboard copy
- Removes empty space automatically
- Uses Chrome DevTools Protocol for accurate captures

