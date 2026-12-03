'use strict';
/* ═══════════════════════════════════════════════════════
   app.js  —  Main App · FileManager · Keyboard · Init
   ═══════════════════════════════════════════════════════ */

/* App title */
const APP_TITLE = 'PENPEN';

/* History instance — must be declared before App uses it */
const Hist = new History();

/* ═══════════════════════════════════════════
   Global App State
   ═══════════════════════════════════════════ */
const App = {
	docWidth: 800,
	docHeight: 600,
	zoom: 1.0,
	fgColor: '#000000',
	bgColor: '#ffffff',
	layers: [],
	activeLayerIndex: 0,
	_cursorX: undefined,
	_cursorY: undefined,
	_clipboard: null,

	brush: {
		size: 20,
		opacity: 100,
		hardness: 80,
		spacing: 0.2
	},
	stamp: {
		size: 20,
		opacity: 100,
		hardness: 80,
		brushShape: 'circle'
	},
	fill: {
		tolerance: 32
	},
	gradient: {
		type: 'linear'
	},
	crop: {
		alphaTol: 5   // 自動裁切：忽略不透明度低於此 % 的像素（AI 去背殘渣）
	},
	selection: {
		mode: 'new',
		tolerance: 32,
		contiguous: true
	},
	shape: {
		lineWidth:      2,
		dash:           'solid',   // 'solid'|'dash'|'long-dash'|'dot'|'dash-dot'
		fillMode:       'stroke',  // 'stroke'|'fill'|'both'
		arrowStyle:     'filled',  // 'filled'|'open'|'wide'
		arrowDir:       'none',
		cornerRadius:   10,
		polygonSides:   6,
		starPoints:     5,
		starInnerRatio: 0.45,
		arrowHeadRatio: 0.4,
		arrowBodyRatio: 0.5,
		polylineClose:  false,
		opacity:        100
	},

	setFgColor(hex) {
		this.fgColor = hex;
		document.getElementById('fg-swatch').style.background = hex;
		document.getElementById('st-color') && (document.getElementById('st-color').textContent = '前景: ' + hex);
		if (ColorPicker._target === 'fg') {
			ColorPicker.setHex(hex);
		}
	},

	setBgColor(hex) {
		this.bgColor = hex;
		document.getElementById('bg-swatch').style.background = hex;
	},

	newDocument(w, h, bg = 'white') {
		if (!ProjectTabs._suppressAutoTab) {
			ProjectTabs._saveCurrentState();
		}
		this.docWidth = w;
		this.docHeight = h;
		this.layers = [];
		this.activeLayerIndex = 0;
		Selection.init();
		Engine.resize(w, h);
		const l = new Layer('背景', w, h);
		if (bg === 'white') l.fill('#ffffff');
		else if (bg === 'black') l.fill('#000000');
		this.layers = [l];
		Hist.stack = [];
		Hist.index = -1;
		Hist.snapshot('新建文件');
		Engine.composite();
		UI.refreshLayerPanel();
		UI.refreshHistory();
		document.getElementById('st-size').textContent = `${w}×${h}`;
		document.title = APP_TITLE;
		// Set canvas container size
		const container = document.getElementById('canvas-container');
		container.style.width = w + 'px';
		container.style.height = h + 'px';
		setTimeout(() => ZoomPan.zoomFit(), 50);
		document.getElementById('welcome-screen').classList.add('hidden');
		if (!ProjectTabs._suppressAutoTab) {
			ProjectTabs._untitled++;
			ProjectTabs._addTab('未命名 ' + ProjectTabs._untitled, '');
		}
	},

	cropDocument(x, y, w, h, label = '裁切') {
		this.docWidth = w;
		this.docHeight = h;
		this.layers.forEach(l => {
			if (l.type === 'text') {
				l.x -= x;
				l.y -= y;
				return;
			}
			const tmp = document.createElement('canvas');
			tmp.width = w;
			tmp.height = h;
			const tc = tmp.getContext('2d');
			tc.drawImage(l.canvas, l.x - x, l.y - y);
			l.canvas.width = w;
			l.canvas.height = h;
			l.ctx = l.canvas.getContext('2d');
			l.ctx.drawImage(tmp, 0, 0);
			l.x = 0;
			l.y = 0;
		});
		Selection.init();
		Engine.resize(w, h);
		Hist.snapshot(label);
		Engine.composite();
		UI.refreshLayerPanel();
		document.getElementById('st-size').textContent = `${w}×${h}`;
	},

	resizeDocument(w, h, method = 'bilinear') {
		const scaleX = w / this.docWidth,
			scaleY = h / this.docHeight;
		const textRerenders = [];
		this.layers.forEach(l => {
			l.x = Math.round(l.x * scaleX);
			l.y = Math.round(l.y * scaleY);
			if (l.type === 'text') {
				textRerenders.push(l.renderText());
				return;
			}
			l.resize(Math.round(l.canvas.width * scaleX), Math.round(l.canvas.height * scaleY), method);
		});
		Promise.all(textRerenders).then(() => Engine.composite());
		this.docWidth = w;
		this.docHeight = h;
		Selection.init();
		Engine.resize(w, h);
		Hist.snapshot('影像尺寸');
		Engine.composite();
		UI.refreshLayerPanel();
		document.getElementById('st-size').textContent = `${w}×${h}`;
	},

	canvasResize(newW, newH, ax = 0, ay = 0) {
		const dx = Math.round((newW - this.docWidth) * ax);
		const dy = Math.round((newH - this.docHeight) * ay);
		this.layers.forEach(l => {
			if (l.type === 'text') {
				// Text layers keep their own canvas; just shift the anchor point
				l.x += dx;
				l.y += dy;
				return;
			}
			const tmp = document.createElement('canvas');
			tmp.width = newW;
			tmp.height = newH;
			const tc = tmp.getContext('2d');
			tc.drawImage(l.canvas, dx + l.x, dy + l.y);
			l.canvas.width = newW;
			l.canvas.height = newH;
			l.ctx = l.canvas.getContext('2d');
			l.ctx.drawImage(tmp, 0, 0);
			l.x = 0;
			l.y = 0;
		});
		this.docWidth = newW;
		this.docHeight = newH;
		Selection.init();
		Engine.resize(newW, newH);
		Hist.snapshot('畫布尺寸');
		Engine.composite();
		UI.refreshLayerPanel();
		document.getElementById('st-size').textContent = `${newW}×${newH}`;
	},

	rotateDocument(deg) {
		const rad = deg * Math.PI / 180;
		const cos = Math.abs(Math.cos(rad)),
			sin = Math.abs(Math.sin(rad));
		const oldW = this.docWidth, oldH = this.docHeight;
		const newW = Math.round(oldW * cos + oldH * sin);
		const newH = Math.round(oldW * sin + oldH * cos);
		this.layers.forEach(l => {
			// First flatten layer to full-doc canvas (accounts for l.x/l.y offset)
			const full = document.createElement('canvas');
			full.width = oldW; full.height = oldH;
			full.getContext('2d').drawImage(l.canvas, l.x, l.y);
			const tmp = document.createElement('canvas');
			tmp.width = newW;
			tmp.height = newH;
			const tc = tmp.getContext('2d');
			tc.translate(newW / 2, newH / 2);
			tc.rotate(rad);
			tc.drawImage(full, -oldW / 2, -oldH / 2);
			l.canvas.width = newW;
			l.canvas.height = newH;
			l.ctx = l.canvas.getContext('2d');
			l.ctx.drawImage(tmp, 0, 0);
			l.x = 0;
			l.y = 0;
			if (l.type === 'text') { l.type = 'image'; l.textData = null; }
		});
		this.docWidth = newW;
		this.docHeight = newH;
		Selection.init();
		Engine.resize(newW, newH);
		Hist.snapshot(`旋轉 ${deg}°`);
		Engine.composite();
		UI.refreshLayerPanel();
		document.getElementById('st-size').textContent = `${newW}×${newH}`;
	},

	flipDocument(dir) {
		const W = this.docWidth, H = this.docHeight;
		this.layers.forEach(l => {
			const tmp = document.createElement('canvas');
			tmp.width = l.canvas.width;
			tmp.height = l.canvas.height;
			const tc = tmp.getContext('2d');
			tc.translate(dir === 'h' ? l.canvas.width : 0, dir === 'v' ? l.canvas.height : 0);
			tc.scale(dir === 'h' ? -1 : 1, dir === 'v' ? -1 : 1);
			tc.drawImage(l.canvas, 0, 0);
			l.ctx.clearRect(0, 0, l.canvas.width, l.canvas.height);
			l.ctx.drawImage(tmp, 0, 0);
			// 圖層位置也要以畫布為軸鏡像，否則非滿版圖層會停在原處
			if (dir === 'h') l.x = W - (l.x + l.canvas.width);
			else             l.y = H - (l.y + l.canvas.height);
			// 鏡像後的文字無法再用 textData 重新排版，轉為點陣圖層
			if (l.type === 'text') { l.type = 'image'; l.textData = null; }
		});
		// 選取範圍一起翻轉
		if (!Selection.empty()) {
			const m = Selection.mask, out = new Uint8Array(m.length);
			for (let y = 0; y < H; y++)
				for (let x = 0; x < W; x++)
					out[y * W + x] = dir === 'h' ? m[y * W + (W - 1 - x)] : m[(H - 1 - y) * W + x];
			Selection._apply(out, 'new');
		}
		Hist.snapshot(dir === 'h' ? '水平翻轉' : '垂直翻轉');
		Engine.composite();
		UI.refreshLayerPanel();
	},

	fillFg(label = '填滿前景色') {
		const l = LayerMgr.active();
		if (!l || l.locked) return;
		l.ctx.save();
		l.ctx.globalCompositeOperation = 'source-over';
		l.ctx.fillStyle = this.fgColor;
		if (!Selection.empty()) {
			const W = this.docWidth,
				H = this.docHeight;
			const mc = document.createElement('canvas');
			mc.width = W;
			mc.height = H;
			const mctx = mc.getContext('2d');
			const id = mctx.createImageData(W, H);
			for (let i = 0; i < Selection.mask.length; i++) {
				id.data[i * 4] = 255;
				id.data[i * 4 + 1] = 255;
				id.data[i * 4 + 2] = 255;
				id.data[i * 4 + 3] = Selection.mask[i];
			}
			mctx.putImageData(id, 0, 0);
			const tmp = document.createElement('canvas');
			tmp.width = W;
			tmp.height = H;
			const tctx = tmp.getContext('2d');
			tctx.fillStyle = this.fgColor;
			tctx.fillRect(0, 0, W, H);
			tctx.globalCompositeOperation = 'destination-in';
			tctx.drawImage(mc, 0, 0);
			l.ctx.drawImage(tmp, -l.x, -l.y);
		} else {
			// 圖層座標 = 文件座標 - 圖層位移；填滿圖層落在畫布內的部分
			l.ctx.fillRect(-l.x, -l.y, this.docWidth, this.docHeight);
		}
		l.ctx.restore();
		this._rasterizeText(l);
		Hist.snapshot(label);
		Engine.composite();
	},

	/** 文字圖層被直接改過像素後轉為點陣圖層，否則復原/重做時會依 textData 重新排版而丟失修改 */
	_rasterizeText(l) {
		if (l && l.type === 'text') {
			l.type = 'image';
			l.textData = null;
			UI.refreshLayerPanel();
		}
	},

	fillBg() {
		const l = LayerMgr.active();
		if (!l || l.locked) return;
		const tmp = this.fgColor;
		this.fgColor = this.bgColor;
		this.fillFg('填滿背景色');
		this.fgColor = tmp;
	},

	copySelection() {
		const l = LayerMgr.active();
		if (!l) return;
		const bb = Selection.getBounds();
		if (!bb) {
			// copy whole layer
			this._clipboard = {
				canvas: document.createElement('canvas'),
				x: l.x,
				y: l.y
			};
			this._clipboard.canvas.width = l.canvas.width;
			this._clipboard.canvas.height = l.canvas.height;
			this._clipboard.canvas.getContext('2d').drawImage(l.canvas, 0, 0);
		} else {
			this._clipboard = {
				canvas: document.createElement('canvas'),
				x: bb.x,
				y: bb.y
			};
			this._clipboard.canvas.width = bb.w;
			this._clipboard.canvas.height = bb.h;
			const cc = this._clipboard.canvas.getContext('2d');
			// Apply mask — layer canvas is in layer-local coords, offset by (l.x, l.y) from doc origin
			cc.drawImage(l.canvas, l.x - bb.x, l.y - bb.y);
			if (!Selection.empty()) {
				const mc = document.createElement('canvas');
				mc.width = bb.w;
				mc.height = bb.h;
				const mctx = mc.getContext('2d');
				const id = mctx.createImageData(bb.w, bb.h);
				for (let y = 0; y < bb.h; y++)
					for (let x = 0; x < bb.w; x++) {
						const i = ((bb.y + y) * this.docWidth + (bb.x + x));
						id.data[(y * bb.w + x) * 4] = 255;
						id.data[(y * bb.w + x) * 4 + 1] = 255;
						id.data[(y * bb.w + x) * 4 + 2] = 255;
						id.data[(y * bb.w + x) * 4 + 3] = Selection.mask[i];
					}
				mctx.putImageData(id, 0, 0);
				cc.globalCompositeOperation = 'destination-in';
				cc.drawImage(mc, 0, 0);
			}
		}
		// Write to OS clipboard (fire-and-forget; requires HTTPS + clipboard-write permission)
		if (navigator.clipboard?.write && this._clipboard?.canvas) {
			this._clipboard.canvas.toBlob(blob => {
				if (blob) navigator.clipboard.write([new ClipboardItem({'image/png': blob})]).catch(()=>{});
			}, 'image/png');
		}
	},

	cut() {
		this.copySelection();
		const l = LayerMgr.active();
		if (!l || l.locked) return;
		if (Selection.empty()) {
			l.clear();
		} else {
			const bb = Selection.getBounds();
			if (!bb) return;
			// Erase selection area
			const W = this.docWidth,
				H = this.docHeight;
			const mc = document.createElement('canvas');
			mc.width = W;
			mc.height = H;
			const mctx = mc.getContext('2d');
			const id = mctx.createImageData(W, H);
			for (let i = 0; i < Selection.mask.length; i++) {
				id.data[i * 4] = 255;
				id.data[i * 4 + 1] = 255;
				id.data[i * 4 + 2] = 255;
				id.data[i * 4 + 3] = Selection.mask[i];
			}
			mctx.putImageData(id, 0, 0);
			l.ctx.save();
			l.ctx.globalCompositeOperation = 'destination-out';
			l.ctx.drawImage(mc, -l.x, -l.y);
			l.ctx.restore();
		}
		this._rasterizeText(l);
		Hist.snapshot('剪下');
		Engine.composite();
	},

	clearArea() {
		const l = LayerMgr.active();
		if (!l || l.locked) return;
		if (Selection.empty()) {
			l.clear();
		} else {
			const W = this.docWidth, H = this.docHeight;
			const mc = document.createElement('canvas');
			mc.width = W; mc.height = H;
			const mctx = mc.getContext('2d');
			const id = mctx.createImageData(W, H);
			for (let i = 0; i < Selection.mask.length; i++) {
				id.data[i * 4] = 255;
				id.data[i * 4 + 1] = 255;
				id.data[i * 4 + 2] = 255;
				id.data[i * 4 + 3] = Selection.mask[i];
			}
			mctx.putImageData(id, 0, 0);
			l.ctx.save();
			l.ctx.globalCompositeOperation = 'destination-out';
			l.ctx.drawImage(mc, -l.x, -l.y);
			l.ctx.restore();
		}
		this._rasterizeText(l);
		Hist.snapshot('清除');
		Engine.composite();
	},

	paste() {
		if (!this._clipboard) return;
		const newLayer = new Layer('貼上的圖層', this._clipboard.canvas.width, this._clipboard.canvas.height);
		newLayer.ctx.drawImage(this._clipboard.canvas, 0, 0);
		newLayer.x = this._clipboard.x;
		newLayer.y = this._clipboard.y;
		this.layers.splice(this.activeLayerIndex, 0, newLayer);
		Hist.snapshot('貼上');
		Engine.composite();
		UI.refreshLayerPanel();
	},

	/** Paste from OS clipboard (image), fall back to internal clipboard */
	pasteFromClipboard() {
		if (!navigator.clipboard?.read) { this.paste(); return; }
		navigator.clipboard.read().then(items => {
			for (const item of items) {
				const imgType = item.types.find(t => t.startsWith('image/'));
				if (imgType) {
					item.getType(imgType).then(blob => {
						const url = URL.createObjectURL(blob);
						const img = new Image();
						img.onload = () => {
							if (!this.layers.length) { URL.revokeObjectURL(url); return; }
							const lay = new Layer('貼上的圖層', img.width, img.height);
							lay.ctx.drawImage(img, 0, 0);
							lay.x = Math.round((this.docWidth  - img.width)  / 2);
							lay.y = Math.round((this.docHeight - img.height) / 2);
							this.layers.splice(this.activeLayerIndex, 0, lay);
							Hist.snapshot('貼上圖層');
							Engine.composite();
							UI.refreshLayerPanel();
							URL.revokeObjectURL(url);
						};
						img.onerror = () => URL.revokeObjectURL(url);
						img.src = url;
					});
					return;
				}
			}
			this.paste(); // OS clipboard has no image → fall back to internal
		}).catch(() => this.paste()); // API unavailable → fall back to internal
	}
};

/* ═══════════════════════════════════════════
   File Manager
   ═══════════════════════════════════════════ */
const FileManager = {

	_getProjectBaseName() {
		const tab = ProjectTabs._active >= 0 ? ProjectTabs._tabs[ProjectTabs._active] : null;
		if (tab && tab.name && !(tab.sourceKey === '' && tab.name.startsWith('未命名'))) {
			return tab.name.replace(/\.(png|jpe?g|webp|gif|bmp|tiff?|pp)$/i, '');
		}
		return null;
	},

	printCanvas() {
		if (!App.docWidth) return;
		const url = Engine.compCanvas.toDataURL('image/png');
		const win = window.open('', '_blank');
		win.document.write(
			'<!DOCTYPE html><html><head><title>列印</title>' +
			'<style>*{margin:0;padding:0}body{background:#fff}' +
			'img{display:block;max-width:100%;height:auto}' +
			'@media print{img{width:100%;height:auto}}</style>' +
			'</head><body><img src="' + url + '"></body></html>'
		);
		win.document.close();
		// Wait for the data URL image to render before printing
		win.document.querySelector('img').onload = () => win.print();
	},

	savePNG() {
		if (!App.docWidth) return;
		const url = Engine.compCanvas.toDataURL('image/png');
		const a = document.createElement('a');
		a.href = url;
		const base = this._getProjectBaseName();
		a.download = base ? base + '.png' : 'pp-export-' + Date.now() + '.png';
		a.click();
	},

	exportFile() {
		const fmt = document.getElementById('exp-format').value;
		const qual = parseInt(document.getElementById('exp-quality').value) / 100;
		const mime = 'image/' + fmt;
		// JPEG 沒有透明度：直接輸出時透明區域會變成黑色，先墊白底
		let src = Engine.compCanvas;
		if (fmt === 'jpeg') {
			src = document.createElement('canvas');
			src.width = Engine.compCanvas.width;
			src.height = Engine.compCanvas.height;
			const sc = src.getContext('2d');
			sc.fillStyle = '#ffffff';
			sc.fillRect(0, 0, src.width, src.height);
			sc.drawImage(Engine.compCanvas, 0, 0);
		}
		src.toBlob(blob => {
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			const ext = fmt === 'jpeg' ? 'jpg' : fmt;
			const base = this._getProjectBaseName();
			a.download = base ? base + '.' + ext : 'pp-export-' + Date.now() + '.' + ext;
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 5000);
		}, mime, qual);
	},

	_placeMode: false, // true = 置入（保留現有畫布）；false = 開啟（重設畫布尺寸）

	openFile(file) {
		if (ProjectTabs._aiBusy()) return;
		// Check if this file is already open
		const existingIdx = ProjectTabs.findTabBySourceKey(file.name);
		if (existingIdx >= 0) {
			alert(`「${file.name}」已經開啟`);
			ProjectTabs.switchTo(existingIdx);
			return;
		}

		const reader = new FileReader();
		reader.onload = e => {
			const img = new Image();
			img.onload = () => {
				const baseName = file.name.replace(/\.[^/.]+$/, '') || '背景';

				// Save current tab, suppress auto-tab in newDocument
				ProjectTabs._saveCurrentState();
				ProjectTabs._suppressAutoTab = true;
				App.newDocument(img.width, img.height, 'transparent');
				ProjectTabs._suppressAutoTab = false;

				// 直接將影像畫到 newDocument 建立的背景圖層，不額外新增圖層
				const layer = LayerMgr.active();
				layer.name = baseName;
				layer.ctx.drawImage(img, 0, 0);

				// 更新最新 history entry 的 label 和 snapshot（使其包含影像資料）
				if (Hist.stack.length > 0) {
					const entry = Hist.stack[Hist.index];
					entry.label = '開啟: ' + baseName;
					if (entry.snap[0]) entry.snap[0].dataURL = layer.canvas.toDataURL();
				}

				Engine.composite();
				UI.refreshLayerPanel();
				UI.refreshHistory();
				document.title = APP_TITLE + ' — ' + baseName;

				// Register as new tab
				ProjectTabs._addTab(baseName, file.name);
			};
			img.onerror = () => alert(`無法開啟「${file.name}」：檔案損毀或格式不支援`);
			img.src = e.target.result;
		};
		reader.readAsDataURL(file);
	},

	// Returns Promise<null> on success, throws Error with message on failure
	openFromUrl(rawUrl) {
		if (ProjectTabs._aiBusy()) return Promise.reject(new Error('AI 工具處理中，請稍候'));
		const url = rawUrl.trim();
		if (!url) return Promise.reject(new Error('請輸入網址'));

		// Validate URL format
		try { new URL(url); } catch { return Promise.reject(new Error('網址格式不正確')); }

		return new Promise((resolve, reject) => {
			const img = new Image();
			img.crossOrigin = 'anonymous';

			img.onload = () => {
				// Derive a display name from the URL path
				const pathname = new URL(url).pathname;
				const baseName = decodeURIComponent(pathname.split('/').pop().replace(/\.[^/.]+$/, '')) || '來自網址';

				ProjectTabs._saveCurrentState();
				ProjectTabs._suppressAutoTab = true;
				App.newDocument(img.width, img.height, 'transparent');
				ProjectTabs._suppressAutoTab = false;

				const layer = LayerMgr.active();
				layer.name = baseName;
				layer.ctx.drawImage(img, 0, 0);

				if (Hist.stack.length > 0) {
					const entry = Hist.stack[Hist.index];
					entry.label = '開啟: ' + baseName;
					if (entry.snap[0]) entry.snap[0].dataURL = layer.canvas.toDataURL();
				}

				Engine.composite();
				UI.refreshLayerPanel();
				UI.refreshHistory();
				document.title = APP_TITLE + ' — ' + baseName;
				ProjectTabs._addTab(baseName, url);
				resolve(null);
			};

			img.onerror = () => {
				// Give a more helpful hint: CORS is the most common culprit
				reject(new Error('無法載入圖片，請確認網址正確，且圖片允許跨來源存取（CORS）'));
			};

			img.src = url;
		});
	},

	placeImage(file) {
		const reader = new FileReader();
		reader.onload = e => {
			const img = new Image();
			img.onload = () => {
				const l = new Layer(file.name, img.width, img.height);
				l.ctx.drawImage(img, 0, 0);
				// Center on canvas
				l.x = Math.round((App.docWidth - img.width) / 2);
				l.y = Math.round((App.docHeight - img.height) / 2);
				App.layers.splice(App.activeLayerIndex, 0, l);
				Hist.snapshot('置入: ' + file.name);
				Engine.composite();
				UI.refreshLayerPanel();
			};
			img.onerror = () => alert(`無法置入「${file.name}」：檔案損毀或格式不支援`);
			img.src = e.target.result;
		};
		reader.readAsDataURL(file);
	},

	/* ── 專案內的編輯歷史 ──────────────────────────────
	   每筆歷史紀錄都存了「所有圖層」的 dataURL，直接寫入會讓檔案暴增。
	   相同的圖層畫面只存一份（pool），紀錄裡只記索引；選取遮罩用 RLE 壓縮。 */
	saveHistoryEnabled() {
		try { return localStorage.getItem('penpen.saveHistory') !== '0'; } catch (e) { return true; }
	},

	_encodeMask(mask) {
		// RLE：[值, 長度, 值, 長度, ...]；雜訊太多（羽化）壓不下來時改存 base64 原始位元組
		const runs = [];
		for (let i = 0; i < mask.length;) {
			const v = mask[i];
			let j = i + 1;
			while (j < mask.length && mask[j] === v) j++;
			runs.push(v, j - i);
			i = j;
		}
		if (runs.length <= mask.length / 4) return { rle: runs };
		let bin = '';
		for (let i = 0; i < mask.length; i += 0x8000)
			bin += String.fromCharCode.apply(null, mask.subarray(i, i + 0x8000));
		return { b64: btoa(bin) };
	},

	_decodeMask(enc, len) {
		const out = new Uint8Array(len);
		if (enc.rle) {
			let p = 0;
			for (let i = 0; i < enc.rle.length; i += 2) {
				out.fill(enc.rle[i], p, Math.min(len, p + enc.rle[i + 1]));
				p += enc.rle[i + 1];
			}
		} else if (enc.b64) {
			const bin = atob(enc.b64);
			for (let i = 0; i < Math.min(len, bin.length); i++) out[i] = bin.charCodeAt(i);
		}
		return out;
	},

	_serializeHistory() {
		if (!Hist.stack.length) return null;
		const pool = [], poolIdx = new Map();
		const ref = url => {
			let i = poolIdx.get(url);
			if (i === undefined) { i = pool.length; pool.push(url); poolIdx.set(url, i); }
			return i;
		};
		const entries = Hist.stack.map(e => ({
			label: e.label,
			docWidth: e.docWidth,
			docHeight: e.docHeight,
			snap: e.snap.map(sn => {
				const { dataURL, ...rest } = sn;
				return { ...rest, img: ref(dataURL) };
			}),
			sel: (e.sel && e.sel.mask && e.sel.bbox)
				? { bbox: e.sel.bbox, mask: this._encodeMask(e.sel.mask) }
				: null
		}));
		return { pool, entries, index: Hist.index };
	},

	/** 由專案檔還原歷史紀錄；格式不對時回傳 false，呼叫端改建一筆「開啟專案」 */
	_restoreHistory(h) {
		if (!h || !Array.isArray(h.entries) || !Array.isArray(h.pool) || !h.entries.length) return false;
		try {
			const stack = h.entries.map(e => {
				const W = e.docWidth, H = e.docHeight;
				return {
					label: e.label,
					docWidth: W,
					docHeight: H,
					snap: e.snap.map(sn => {
						const { img, ...rest } = sn;
						// 歷史裡可能有已刪除圖層的 id：一樣推進計數器，避免新圖層撞號後被復原誤認
						if (typeof rest.id === 'number' && rest.id >= _uid) _uid = rest.id + 1;
						return { ...rest, dataURL: h.pool[img] };
					}),
					sel: e.sel
						? { bbox: { ...e.sel.bbox }, mask: this._decodeMask(e.sel.mask, W * H) }
						: { bbox: null, mask: null }
				};
			});
			if (stack.some(e => e.snap.some(sn => typeof sn.dataURL !== 'string'))) return false;
			Hist.stack = stack;
			Hist.index = Math.max(0, Math.min(stack.length - 1, h.index | 0));
			return true;
		} catch (err) {
			console.warn('[Project] 歷史紀錄還原失敗，改為只載入圖層', err);
			return false;
		}
	},

	/* ── 儲存專案 (.pp) ── */
	async saveProject() {
		if (!App.docWidth || App.layers.length === 0) {
			alert('尚未建立任何文件');
			return;
		}

		// 序列化每個圖層（含像素資料）
		const layersData = App.layers.map(l => ({
			id: l.id,
			name: l.name,
			visible: l.visible,
			locked: l.locked,
			opacity: l.opacity,
			blendMode: l.blendMode,
			x: l.x,
			y: l.y,
			width: l.canvas.width,
			height: l.canvas.height,
			dataURL: l.canvas.toDataURL('image/png'), // 無損儲存像素
			type: l.type || 'image',
			textData: l.textData ? { ...l.textData } : null
		}));

		const history = this.saveHistoryEnabled() ? this._serializeHistory() : null;
		const project = {
			version: history ? 2 : 1,   // v2 = 含編輯歷史；舊版讀檔會忽略 history 欄位
			appName: 'PENPEN',
			savedAt: new Date().toISOString(),
			docWidth: App.docWidth,
			docHeight: App.docHeight,
			activeLayerIndex: App.activeLayerIndex,
			fgColor: App.fgColor,
			bgColor: App.bgColor,
			zoom: App.zoom,
			layers: layersData,
			...(history ? { history } : {})
		};

		const json = JSON.stringify(project);
		const blob = new Blob([json], { type: 'application/json' });

		// Get current suggested name (strip image extensions, keep .pp stripped too)
		const rawName = (ProjectTabs._active >= 0 && ProjectTabs._tabs[ProjectTabs._active])
			? ProjectTabs._tabs[ProjectTabs._active].name : 'project';
		const suggestedBase = rawName.replace(/\.(png|jpe?g|webp|gif|bmp|tiff?|pp)$/i, '');

		let savedName = null;

		if (window.showSaveFilePicker) {
			// Modern browsers (Chrome/Edge): native Save As dialog → actual filename
			try {
				const fileHandle = await window.showSaveFilePicker({
					suggestedName: suggestedBase + '.pp',
					types: [{ description: 'PENPEN 專案', accept: { 'application/json': ['.pp'] } }]
				});
				const writable = await fileHandle.createWritable();
				await writable.write(blob);
				await writable.close();
				savedName = fileHandle.name.replace(/\.pp$/i, '');
			} catch (err) {
				if (err.name === 'AbortError') return; // User cancelled
				// Fallback if API fails unexpectedly
				savedName = this._saveProjectBlob(blob, suggestedBase);
			}
		} else {
			// Fallback: <a download>，若為未命名則先詢問名稱
			savedName = this._saveProjectBlob(blob, suggestedBase);
		}

		if (!savedName) return;

		// Mark current tab as saved (no unsaved changes)
		const activeTab = ProjectTabs._tabs[ProjectTabs._active];
		if (activeTab) activeTab.savedHistEntry = Hist.stack[Hist.index] || null;

		// Sync tab name & title to the saved filename
		ProjectTabs.renameActiveTab(savedName);
		document.title = APP_TITLE + ' — ' + savedName;
	},

	/* ── 儲存專案（舊版 <a download> fallback） ── */
	_saveProjectBlob(blob, suggestedBase) {
		let name = suggestedBase;
		// 若為未命名專案，詢問實際名稱（無法從 <a download> 得知使用者輸入的名稱）
		if (!name || /^未命名/.test(name)) {
			const input = window.prompt('請輸入專案名稱：', name || '未命名');
			if (input === null) return null; // cancelled
			name = input.trim() || name;
		}
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = name + '.pp';
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 5000);
		return name;
	},

	/* ── 開啟專案 (.pp) ── */
	loadProject(file) {
		if (ProjectTabs._aiBusy()) return;
		// Check if this project is already open
		const existingIdx = ProjectTabs.findTabBySourceKey(file.name);
		if (existingIdx >= 0) {
			alert(`「${file.name}」已經開啟`);
			ProjectTabs.switchTo(existingIdx);
			return;
		}

		const reader = new FileReader();
		reader.onload = e => {
			let project;
			try {
				project = JSON.parse(e.target.result);
			} catch {
				alert('無法解析專案檔，請確認格式是否正確 (.pp)');
				return;
			}
			if (project.appName !== 'PENPEN' || !project.version) {
				alert('不支援的檔案格式');
				return;
			}
			this._restoreProject(project, file.name);
		};
		reader.readAsText(file);
	},

	_restoreProject(project, sourceKey = '') {
		// Save current tab before replacing state
		ProjectTabs._saveCurrentState();

		// 重設畫布尺寸
		App.docWidth = project.docWidth;
		App.docHeight = project.docHeight;
		App.layers = [];
		Selection.init();
		Engine.resize(project.docWidth, project.docHeight);

		// 依序還原圖層（保持索引順序）
		const ordered = new Array(project.layers.length);
		const promises = project.layers.map((ld, i) => new Promise(resolve => {
			const layer = new Layer(ld.name, ld.width || project.docWidth, ld.height || project.docHeight);
			if (typeof ld.id === 'number') layer.id = ld.id;   // 沒有 id 的舊檔沿用建構時配發的新 id
			// 專案檔的 id 來自上次的工作階段：把 id 計數器推到它之後，避免之後新增的圖層撞號
			// （撞號時復原/重做會把兩個圖層當成同一個）
			if (typeof ld.id === 'number' && ld.id >= _uid) _uid = ld.id + 1;
			layer.visible = ld.visible;
			layer.locked = ld.locked;
			layer.opacity = ld.opacity;
			layer.blendMode = ld.blendMode;
			layer.x = ld.x || 0;
			layer.y = ld.y || 0;
			layer.type     = ld.type || 'image';
			layer.textData = ld.textData ? { ...ld.textData } : null;

			if (layer.type === 'text' && layer.textData) {
				// Re-render text from textData (preserves editability)
				layer.renderText().then(() => { ordered[i] = layer; resolve(); });
			} else {
				const img = new Image();
				img.onload = () => {
					layer.ctx.drawImage(img, 0, 0);
					ordered[i] = layer;
					resolve();
				};
				img.onerror = () => {
					ordered[i] = layer;
					resolve();
				};
				img.src = ld.dataURL;
			}
		}));

		Promise.all(promises).then(() => {
			App.layers = ordered;
			App.activeLayerIndex = Math.min(
				Math.max(0, project.activeLayerIndex),
				App.layers.length - 1
			);

			// 還原顏色設定
			App.setFgColor(project.fgColor || '#000000');
			App.setBgColor(project.bgColor || '#ffffff');

			// 還原專案內的編輯歷史；沒有（或舊格式）就新建一筆「開啟專案」紀錄
			if (this._restoreHistory(project.history)) {
				const cur = Hist.stack[Hist.index];
				if (cur.sel && cur.sel.mask && cur.sel.mask.length === Selection.mask.length) {
					Selection.mask.set(cur.sel.mask);
					Selection.bbox = cur.sel.bbox ? { ...cur.sel.bbox } : null;
					Selection._maskDirty = true;
					Selection._updateStatus();
				}
			} else {
				Hist.stack = [];
				Hist.index = -1;
				Hist.snapshot('開啟專案');
			}

			// 更新 UI
			Engine.composite();
			UI.refreshLayerPanel();
			UI.refreshHistory();
			UI.updateLayerControls();
			document.getElementById('st-size').textContent = `${project.docWidth}×${project.docHeight}`;
			document.title = APP_TITLE;
			document.getElementById('welcome-screen').classList.add('hidden');

			// 還原縮放（或 Fit）
			if (project.zoom) ZoomPan.setZoom(project.zoom);
			else setTimeout(() => ZoomPan.zoomFit(), 50);

			// Register as new tab
			const tabName = sourceKey ? sourceKey.replace(/\.[^/.]+$/, '') : '專案';
			ProjectTabs._addTab(tabName, sourceKey);
		});
	}
};

/* ═══════════════════════════════════════════
   Project Tabs
   ═══════════════════════════════════════════ */
const ProjectTabs = {
	_tabs: [],           // array of saved tab states
	_active: -1,         // index of current active tab
	_suppressAutoTab: false, // true while openFile/loadProject handles tabs
	_untitled: 0,        // counter for unnamed docs

	/* ── Save current App state into the active tab slot ── */
	_saveCurrentState() {
		if (this._active < 0 || this._suppressAutoTab) return;
		const tab = this._tabs[this._active];
		if (!tab || !App.docWidth || App.layers.length === 0) return;
		tab.docWidth  = App.docWidth;
		tab.docHeight = App.docHeight;
		tab.layers    = App.layers.slice();
		tab.activeLayerIndex = App.activeLayerIndex;
		tab.zoom      = App.zoom;
		tab.fgColor   = App.fgColor;
		tab.bgColor   = App.bgColor;
		tab.histStack = Hist.stack.slice();
		tab.histIndex = Hist.index;
		tab.selMask   = Selection.mask ? new Uint8Array(Selection.mask) : null;
		tab.selBbox   = Selection.bbox ? { ...Selection.bbox } : null;
	},

	/* ── Capture current App state as a new tab ── */
	_addTab(name, sourceKey) {
		const tab = {
			id:             Date.now() + '_' + Math.random().toString(36).slice(2),
			name,
			sourceKey:      sourceKey || '',
			docWidth:       App.docWidth,
			docHeight:      App.docHeight,
			layers:         App.layers.slice(),
			activeLayerIndex: App.activeLayerIndex,
			zoom:           App.zoom,
			fgColor:        App.fgColor,
			bgColor:        App.bgColor,
			histStack:      Hist.stack.slice(),
			histIndex:      Hist.index,
			// 用紀錄物件本身判斷是否已存檔：歷史滿 MAX_HISTORY 筆後索引會固定不動，用索引會誤判為已儲存
			savedHistEntry: Hist.stack[Hist.index] || null,
			selMask:        Selection.mask ? new Uint8Array(Selection.mask) : null,
			selBbox:        Selection.bbox ? { ...Selection.bbox } : null
		};
		this._tabs.push(tab);
		this._active = this._tabs.length - 1;
		this._render();
	},

	/* ── Restore a tab's state into the live App ── */
	_restoreState(tab) {
		App.docWidth         = tab.docWidth;
		App.docHeight        = tab.docHeight;
		App.layers           = tab.layers.slice();
		App.activeLayerIndex = tab.activeLayerIndex;
		App.zoom             = tab.zoom;  // set before Engine.resize so container size is correct
		App.setFgColor(tab.fgColor);
		App.setBgColor(tab.bgColor);
		Hist.stack = tab.histStack.slice();
		Hist.index = tab.histIndex;
		// Restore selection
		Selection.mask        = tab.selMask ? new Uint8Array(tab.selMask)
		                                    : new Uint8Array(tab.docWidth * tab.docHeight);
		Selection.bbox        = tab.selBbox ? { ...tab.selBbox } : null;
		Selection._maskDirty  = true;
		Selection._maskCanvas = null;
		// Resize engine (uses App.zoom for container CSS size) and composite
		Engine.resize(tab.docWidth, tab.docHeight);
		Engine.composite();
		// Refresh all UI panels
		UI.refreshLayerPanel();
		UI.refreshHistory();
		UI.updateLayerControls();
		document.getElementById('st-size').textContent = `${tab.docWidth}×${tab.docHeight}`;
		document.getElementById('st-zoom').textContent = `縮放: ${Math.round(tab.zoom * 100)}%`;
		document.getElementById('welcome-screen').classList.add('hidden');
		document.title = APP_TITLE + ' — ' + tab.name;
		Selection._updateStatus();
		Ruler.draw();
	},

	/* ── Check if a file is already open (by filename) ── */
	findTabBySourceKey(key) {
		if (!key) return -1;
		return this._tabs.findIndex(t => t.sourceKey === key);
	},

	/* ── Check if a tab has unsaved changes ── */
	_isDirty(index) {
		const tab = this._tabs[index];
		if (!tab) return false;
		const cur = (index === this._active)
			? (Hist.stack[Hist.index] || null)
			: (tab.histStack[tab.histIndex] || null);
		return cur !== tab.savedHistEntry;
	},

	/* ── Show a 3-button save-confirm dialog; returns 'save' | 'nosave' | 'cancel' ── */
	_confirmClose(tabName) {
		return new Promise(resolve => {
			document.getElementById('dlg-close-name').textContent = tabName;
			UI.showDialog('dlg-close-confirm');
			const save   = document.getElementById('dlg-close-save');
			const nosave = document.getElementById('dlg-close-nosave');
			const cancel = document.getElementById('dlg-close-cancel');
			function cleanup(result) {
				UI.hideDialog('dlg-close-confirm');
				save.onclick   = null;
				nosave.onclick = null;
				cancel.onclick = null;
				resolve(result);
			}
			save.onclick   = () => cleanup('save');
			nosave.onclick = () => cleanup('nosave');
			cancel.onclick = () => cleanup('cancel');
		});
	},

	/* ── Switch to a tab by index ── */
	/** AI 工具執行中或去背遮罩編輯中：結果會寫回「目前」文件，此時不能切換或關閉分頁 */
	_aiBusy() {
		// 這些按鈕只在執行中（或去背遮罩編輯中）才會停用；景深模糊按鈕閒置時也會停用，改看旗標
		const busy = ['ai-run-btn', 'inp-run-btn', 'up-run-btn', 'outp-run-btn', 'dep-analyze-btn']
			.some(id => document.getElementById(id)?.disabled)
			|| (typeof AiDepth !== 'undefined' && !!AiDepth._blurring);
		if (busy) alert('AI 工具處理中（或去背遮罩編輯中），請先完成或取消後再切換分頁');
		return busy;
	},

	switchTo(index) {
		if (index === this._active || index < 0 || index >= this._tabs.length) return;
		if (this._aiBusy()) return;
		if (typeof AiSam !== 'undefined') AiSam._points = [];   // 智慧選取的點屬於原文件
		this._saveCurrentState();
		this._active = index;
		this._restoreState(this._tabs[index]);
		this._render();
	},

	/* ── Close a tab ── */
	async closeTab(index) {
		if (this._aiBusy()) return;
		if (this._isDirty(index)) {
			// If closing a non-active tab, switch to it first so saveProject works
			if (index !== this._active) {
				this._saveCurrentState();
				this._active = index;
				this._restoreState(this._tabs[index]);
				this._render();
			}
			const choice = await this._confirmClose(this._tabs[index].name);
			if (choice === 'cancel') return;
			if (choice === 'save') {
				await FileManager.saveProject();
				// If save was cancelled (still dirty), abort close
				if (this._isDirty(index)) return;
			}
		}

		const wasActive = (index === this._active);
		this._tabs.splice(index, 1);

		if (this._tabs.length === 0) {
			this._active = -1;
			App.layers = [];
			App.docWidth = 0;
			App.docHeight = 0;
			App.activeLayerIndex = 0;
			Hist.stack = [];
			Hist.index = -1;
			// 清掉選取，避免螞蟻線計時器在歡迎畫面背後持續重繪
			Selection.bbox = null;
			Selection.drawAnts(null, 0);
			const _sa = document.getElementById('canvas-scroll-area');
			_sa.scrollLeft = 0;
			_sa.scrollTop  = 0;
			document.getElementById('welcome-screen').classList.remove('hidden');
			document.title = APP_TITLE;
			document.getElementById('st-size').textContent = '-';
			document.getElementById('st-sel').textContent = '無選取';
			UI.refreshLayerPanel();
			UI.refreshHistory();
			Minimap._clear();
		} else {
			if (this._active > index) this._active--;
			else if (this._active >= this._tabs.length) this._active = this._tabs.length - 1;
			if (wasActive) {
				this._restoreState(this._tabs[this._active]);
			}
		}
		this._render();
	},

	/* ── Update the tab name for the current active tab ── */
	renameActiveTab(name) {
		if (this._active < 0 || !this._tabs[this._active]) return;
		this._tabs[this._active].name = name;
		this._render();
	},

	/* ── Render the tab bar DOM ── */
	_render() {
		const bar = document.getElementById('tab-bar');
		if (!bar) return;
		bar.innerHTML = '';
		this._tabs.forEach((tab, i) => {
			const el = document.createElement('div');
			el.className = 'tab-item' + (i === this._active ? ' active' : '');

			const nameSpan = document.createElement('span');
			nameSpan.textContent = tab.name + (this._isDirty(i) ? ' ●' : '');
			el.appendChild(nameSpan);

			const closeBtn = document.createElement('button');
			closeBtn.className = 'tab-close';
			closeBtn.title = '關閉分頁';
			closeBtn.textContent = '×';
			closeBtn.addEventListener('click', ev => {
				ev.stopPropagation();
				ProjectTabs.closeTab(i);
			});
			el.appendChild(closeBtn);

			el.addEventListener('click', () => ProjectTabs.switchTo(i));
			bar.appendChild(el);
		});
	}
};

/* ═══════════════════════════════════════════
   Keyboard Shortcuts (Photoshop-compatible)
   ═══════════════════════════════════════════ */
function initKeyboard() {
	document.addEventListener('keydown', e => {
		// 調整 / 濾鏡預覽中：只接受 Esc（取消），其他快捷鍵（復原、切換工具等）都會打亂預覽
		const previewDlg = ['dlg-adj', 'dlg-filter'].find(id => !document.getElementById(id)?.classList.contains('hidden'));
		if (previewDlg) {
			if (e.key === 'Escape') {
				document.getElementById(previewDlg === 'dlg-adj' ? 'adj-cancel' : 'flt-cancel')?.click();
				e.preventDefault();
			}
			return;
		}

		const tag = document.activeElement.tagName.toLowerCase();
		if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

		const ctrl = e.ctrlKey || e.metaKey;
		const shift = e.shiftKey;
		const alt = e.altKey;

		// 沒有開啟文件（歡迎畫面）時只允許新增 / 開啟，其餘快捷鍵會在沒有文件的狀態下建立圖層等
		if (!App.docWidth || !App.layers.length) {
			if (!(ctrl && !shift && !alt && ['n', 'o'].includes(e.key.toLowerCase()))) return;
		}

		// ── Tool shortcuts ──
		if (!ctrl && !shift && !alt) {
			switch (e.key.toUpperCase()) {
				case 'V':
					ToolMgr.activate('move');
					e.preventDefault();
					break;
				case 'M':
					ToolMgr.activate('select-rect');
					e.preventDefault();
					break;
				case 'L':
					ToolMgr.activate('lasso');
					e.preventDefault();
					break;
				case 'C':
					ToolMgr.activate('crop');
					e.preventDefault();
					break;
				case 'B':
					ToolMgr.activate('brush');
					e.preventDefault();
					break;
				case 'P':
					ToolMgr.activate('pencil');
					e.preventDefault();
					break;
				case 'E':
					ToolMgr.activate('eraser');
					e.preventDefault();
					break;
				case 'G':
					ToolMgr.activate('gradient');
					e.preventDefault();
					break;
				case 'U': {
					// Cycle through shape tools
					const shapeTools = ['shape-line','shape-curve','shape-polyline','shape-rect','shape-round','shape-ellipse','shape-polygon','shape-star'];
					const curIdx = shapeTools.indexOf(ToolMgr.name);
					ToolMgr.activate(shapeTools[(curIdx + 1) % shapeTools.length]);
					e.preventDefault();
					break;
				}
				case 'ENTER':
					if (ToolMgr.current && ToolMgr.current.onEnter) {
						ToolMgr.current.onEnter();
						e.preventDefault();
					}
					break;
				case 'ESCAPE':
					if (ToolMgr.current && ToolMgr.current.onEscape) {
						ToolMgr.current.onEscape();
						e.preventDefault();
					}
					break;
				case 'T':
					ToolMgr.activate('text');
					e.preventDefault();
					break;
				case 'I':
					ToolMgr.activate('eyedropper');
					e.preventDefault();
					break;
				case 'S':
					ToolMgr.activate('clone-stamp');
					e.preventDefault();
					break;
				case 'H':
					ToolMgr.activate('hand');
					e.preventDefault();
					break;
				case 'Z':
					ToolMgr.activate('zoom-tool');
					e.preventDefault();
					break;
				case 'X':
					{
						const t = App.fgColor;App.setFgColor(App.bgColor);App.setBgColor(t);e.preventDefault();
						break;
					}
				case 'D':
					App.setFgColor('#000000');
					App.setBgColor('#ffffff');
					e.preventDefault();
					break;
				case '[':
					App.brush.size = Math.max(1, App.brush.size - 5);
					UI.updateToolOptions(ToolMgr.name);
					Engine.drawOverlay();
					e.preventDefault();
					break;
				case ']':
					App.brush.size = Math.min(500, App.brush.size + 5);
					UI.updateToolOptions(ToolMgr.name);
					Engine.drawOverlay();
					e.preventDefault();
					break;
				case 'DELETE':
				case 'BACKSPACE':
					if (document.activeElement?.closest('#panel-layers')) {
						LayerMgr.delete();
						e.preventDefault();
					} else if (!Selection.empty()) {
						App.clearArea();
						e.preventDefault();
					}
					break;
			}
		}

		if (ctrl && !shift && !alt) {
			switch (e.key.toLowerCase()) {
				case 'z':
					Hist.undo();
					e.preventDefault();
					break;
				case 'y':
					Hist.redo();
					e.preventDefault();
					break;
				case 'n':
					UI.showDialog('dlg-new');
					e.preventDefault();
					break;
				case 'o':
					FileManager._placeMode = false;
					document.getElementById('file-input').click();
					e.preventDefault();
					break;
				case 's':
					FileManager.saveProject();
					e.preventDefault();
					break;
				case 'a':
					Selection.selectAll();
					Hist.snapshot('全選');
					e.preventDefault();
					break;
				case 'd':
					if (!Selection.empty()) { Selection.deselect(); Hist.snapshot('取消選取'); }
					e.preventDefault();
					break;
				case 'c':
					App.copySelection();
					e.preventDefault();
					break;
				case 'x':
					App.cut();
					e.preventDefault();
					break;
				case 'v':
					App.pasteFromClipboard();
					e.preventDefault();
					break;
				case 'i':
					Selection.invert();
					Hist.snapshot('反向選取');
					e.preventDefault();
					break;
				case 'u':
					UI.showAdjDialog('色相/飽和度', UI._buildHSDialog(), (p) => Filters.hueSatLightness(p.hue, p.sat, p.light));
					e.preventDefault();
					break;
				case 'l':
					UI.showLevelsDialog();
					e.preventDefault();
					break;
				case 'm':
					UI.showCurvesDialog();
					e.preventDefault();
					break;
				case 'e':
					LayerMgr.mergeDown();
					e.preventDefault();
					break;
				case '+':
				case '=':
					ZoomPan.zoomIn();
					e.preventDefault();
					break;
				case '-':
					ZoomPan.zoomOut();
					e.preventDefault();
					break;
				case '0':
					ZoomPan.zoomFit();
					e.preventDefault();
					break;
				case '1':
					ZoomPan.zoom100();
					e.preventDefault();
					break;
				case 'r':
					Engine.toggleRulers();
					e.preventDefault();
					break;
				case "'":
					Engine.toggleGrid();
					e.preventDefault();
					break;
				case 'p':
					FileManager.printCanvas();
					e.preventDefault();
					break;
			}
		}

		if (ctrl && shift && !alt) {
			switch (e.key.toLowerCase()) {
				case 'n':
					LayerMgr.add();
					e.preventDefault();
					break;
case 'e':
					UI.showExportDialog();
					e.preventDefault();
					break;
				case 'u':
					Filters.desaturate();
					e.preventDefault();
					break;
				case 'i':
					Selection.invert();
					Hist.snapshot('反向選取');
					e.preventDefault();
					break;
			}
		}

		if (!ctrl && shift && !alt) {
			switch (e.key) {
				case 'Delete':
					App.fillFg();
					e.preventDefault();
					break;
			}
		}

		// Space = hand tool (temp)
		if (e.code === 'Space' && !ctrl && !shift) {
			if (ToolMgr.name !== 'hand') {
				ToolMgr._prevTool = ToolMgr.name;
				ToolMgr.activate('hand');
			}
			e.preventDefault();
		}

		// Pass to current tool
		if (ToolMgr.current && ToolMgr.current.onKeyDown) {
			ToolMgr.current.onKeyDown(e);
		}
	});

	document.addEventListener('keyup', e => {
		if (e.code === 'Space' && ToolMgr._prevTool) {
			ToolMgr.activate(ToolMgr._prevTool);
			ToolMgr._prevTool = null;
		}
		});
}

/* ═══════════════════════════════════════════
   Pointer Event Handling
   ═══════════════════════════════════════════ */
function initPointerEvents() {
	const ov = document.getElementById('overlay-canvas');

	const getCoords = e => {
		const {
			x,
			y
		} = Engine.screenToCanvas(e.clientX, e.clientY);
		return {
			x,
			y
		};
	};

	ov.addEventListener('pointerdown', e => {
		ov.setPointerCapture(e.pointerId);
		const {
			x,
			y
		} = getCoords(e);
		App._cursorX = x;
		App._cursorY = y;
		if (ToolMgr.current && ToolMgr.current.onPointerDown)
			ToolMgr.current.onPointerDown(e, x, y);
	});

	ov.addEventListener('pointermove', e => {
		const {
			x,
			y
		} = getCoords(e);
		App._cursorX = x;
		App._cursorY = y;
		document.getElementById('st-cursor').textContent = `${Math.round(x)}, ${Math.round(y)}`;
		if (ToolMgr.current && ToolMgr.current.onPointerMove)
			ToolMgr.current.onPointerMove(e, x, y);
		// 即使未按下滑鼠，也要重繪 overlay 以更新筆刷圓形游標
		if (!e.buttons) Engine.drawOverlay();
		Ruler.draw();
	});

	ov.addEventListener('pointerup', e => {
		const {
			x,
			y
		} = getCoords(e);
		if (ToolMgr.current && ToolMgr.current.onPointerUp)
			ToolMgr.current.onPointerUp(e, x, y);
		UI.refreshLayerPanel();
		UI.updateLayerControls();
	});

	ov.addEventListener('pointerleave', e => {
		App._cursorX = undefined;
		App._cursorY = undefined;
		if (ToolMgr.current && ToolMgr.current.drawOverlay) Engine.drawOverlay();
	});

	// Wheel zoom
	// 累積滾動量再縮放：滑鼠滾輪一格約 100，觸控板會連續送出很多小量事件，
	// 若每個事件都跳一級縮放，觸控板輕滑一下就會從最小縮到最大
	let wheelAcc = 0;
	ov.addEventListener('wheel', e => {
		e.preventDefault();
		const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;   // 行 / 頁 → 像素
		wheelAcc += e.deltaY * unit;
		if (Math.abs(wheelAcc) < 50) return;
		if (wheelAcc < 0) ZoomPan.zoomIn(e.clientX, e.clientY);
		else ZoomPan.zoomOut(e.clientX, e.clientY);
		wheelAcc = 0;
	}, {
		passive: false
	});

	// Scroll = pan
	document.getElementById('canvas-scroll-area').addEventListener('scroll', () => {
		Ruler.draw();
		Minimap._scheduleViewport();
	});

	// Touch pinch-zoom
	let lastDist = 0;
	ov.addEventListener('touchstart', e => {
		if (e.touches.length === 2) lastDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
	}, {
		passive: true
	});
	ov.addEventListener('touchmove', e => {
		if (e.touches.length === 2) {
			const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
			if (lastDist > 0) ZoomPan.setZoom(App.zoom * (d / lastDist));
			lastDist = d;
		}
	}, {
		passive: true
	});
}

/* ═══════════════════════════════════════════
   File drag & drop
   ═══════════════════════════════════════════ */
function initDragDrop() {
	const area = document.getElementById('canvas-scroll-area');
	const welcome = document.getElementById('welcome-screen');

	// Welcome screen drag-over highlight
	welcome.addEventListener('dragenter', e => {
		if (e.dataTransfer.types.includes('Files')) {
			e.preventDefault();
			welcome.classList.add('drag-over');
		}
	});
	welcome.addEventListener('dragover', e => {
		if (e.dataTransfer.types.includes('Files')) {
			e.preventDefault();
			e.dataTransfer.dropEffect = 'copy';
			welcome.classList.add('drag-over');
		}
	});
	welcome.addEventListener('dragleave', e => {
		if (!welcome.contains(e.relatedTarget)) {
			welcome.classList.remove('drag-over');
		}
	});
	welcome.addEventListener('drop', () => {
		welcome.classList.remove('drag-over');
	});

	area.addEventListener('dragover', e => {
		e.preventDefault();
		e.dataTransfer.dropEffect = 'copy';
	});
	area.addEventListener('drop', e => {
		e.preventDefault();
		const file = e.dataTransfer.files[0];
		if (!file) return;
		if (file.name.endsWith('.pp')) {
			FileManager.loadProject(file); // 拖放 .pp → 開啟專案
		} else if (file.type.startsWith('image/')) {
			if (!App.docWidth || App.layers.length === 0)
				FileManager.openFile(file); // 尚無文件 → 開啟（設定畫布尺寸）
			else
				FileManager.placeImage(file); // 已有文件 → 置入新圖層
		}
	});

	// 使用者在檔案視窗按取消時重設置入模式，否則下一次「開啟」會被當成「置入」
	document.getElementById('file-input').addEventListener('cancel', () => { FileManager._placeMode = false; });
	document.getElementById('file-input').addEventListener('change', e => {
		const file = e.target.files[0];
		if (!file) return;
		if (FileManager._placeMode) {
			FileManager._placeMode = false;
			FileManager.placeImage(file); // 置入：保留現有畫布
		} else {
			FileManager.openFile(file); // 開啟：畫布自動對齊影像尺寸
		}
		e.target.value = '';
	});
}

/* ═══════════════════════════════════════════
   PWA Service Worker
   ═══════════════════════════════════════════ */
function initPWA() {
	if ('serviceWorker' in navigator) {
		navigator.serviceWorker.register('sw.js').catch(() => {});
	}
}

/* ═══════════════════════════════════════════
   Panel Manager
   ═══════════════════════════════════════════ */
const PanelMgr = {
	syncMenu() {
		document.querySelectorAll('.panel-toggle-item').forEach(item => {
			const panel = document.getElementById(item.dataset.panel);
			const closed = panel && panel.classList.contains('panel-closed');
			item.classList.toggle('panel-is-closed', !!closed);
		});
	},
	toggle(panelId) {
		const panel = document.getElementById(panelId);
		if (panel) panel.classList.toggle('panel-closed');
		this.syncMenu();
	},
	show(panelId) {
		const panel = document.getElementById(panelId);
		if (panel) panel.classList.remove('panel-closed');
		this.syncMenu();
	}
};

function initPanelManager() {
	// Close buttons inside each panel header
	document.querySelectorAll('.panel-close-btn').forEach(btn => {
		btn.addEventListener('click', () => {
			btn.closest('.panel').classList.add('panel-closed');
			PanelMgr.syncMenu();
		});
	});

	// Panel toggle items in 面板 menu
	document.querySelectorAll('.panel-toggle-item').forEach(item => {
		item.addEventListener('click', () => {
			PanelMgr.toggle(item.dataset.panel);
			// Minimap 從隱藏重新顯示後需要重繪
			if (item.dataset.panel === 'panel-minimap') Minimap.update();
		});
	});

	// Initial checkmark sync (all panels open at start)
	PanelMgr.syncMenu();
}

/* ═══════════════════════════════════════════
   Panel collapse
   ═══════════════════════════════════════════ */
function initPanelCollapse() {
	document.querySelectorAll('.panel-header').forEach(h => {
		h.addEventListener('click', e => {
			// Ignore clicks on buttons or the actions container
			if (e.target.closest('button') || e.target.closest('.panel-header-actions')) return;
			h.closest('.panel').classList.toggle('collapsed');
			// Minimap 從 collapsed 展開後需要重繪（canvas 尺寸從 0 變成實際大小）
			if (h.closest('#panel-minimap')) Minimap.update();
		});
	});
}

/* ═══════════════════════════════════════════
   Resize observer (canvas wrapper)
   ═══════════════════════════════════════════ */
function initResizeObserver() {
	const sa = document.getElementById('canvas-scroll-area');
	const ro = new ResizeObserver(() => Ruler.draw());
	ro.observe(sa);
}

/* ═══════════════════════════════════════════
   Font Manager
   ═══════════════════════════════════════════ */
const FontManager = {
	_LS_KEY: 'penpen-custom-fonts',
	_defaults: ['Arial','Arial Black','Times New Roman','Georgia','Courier New',
	            'Verdana','Trebuchet MS','Impact','Comic Sans MS','Palatino'],
	_custom: [],
	_wfPromises: new Map(),

	// Loads a font via Google Fonts (if available) + DOM reflow warmup for canvas.
	// Returns a promise; repeated calls return the same cached promise.
	loadFontForPreview(family) {
		if (this._wfPromises.has(family)) return this._wfPromises.get(family);
		const p = (async () => {
			// Inject Google Fonts link (silently ignored for fonts not on Google Fonts)
			const link = document.createElement('link');
			link.rel = 'stylesheet';
			link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}&display=swap`;
			document.head.appendChild(link);
			// Wait for font to be ready (web font), or timeout (system font)
			await Promise.race([
				document.fonts.load(`16px "${family}"`),
				new Promise(r => setTimeout(r, 3000)),
			]).catch(() => {});
			// DOM reflow warmup: activates font in browser layout engine before canvas draw
			const fw = document.createElement('span');
			fw.style.cssText = `font:16px "${family}";position:fixed;left:-9999px;opacity:0;pointer-events:none`;
			fw.textContent = 'A';
			document.body.appendChild(fw);
			fw.getBoundingClientRect();
			fw.remove();
		})();
		this._wfPromises.set(family, p);
		return p;
	},

	init() {
		try { this._custom = JSON.parse(localStorage.getItem(this._LS_KEY) || '[]'); }
		catch { this._custom = []; }
		this._refreshSelect();
		this._initDialog();
		// Preload all fonts in the background
		[...this._defaults, ...this._custom].forEach(f => this.loadFontForPreview(f));
	},

	_save() {
		localStorage.setItem(this._LS_KEY, JSON.stringify(this._custom));
	},

	_refreshSelect() {
		const sel = document.getElementById('td-font');
		if (!sel) return;
		const current = sel.value;
		sel.innerHTML = '';
		this._defaults.forEach(f => {
			const o = document.createElement('option');
			o.value = f; o.textContent = f;
			sel.appendChild(o);
		});
		if (this._custom.length > 0) {
			const sep = document.createElement('option');
			sep.disabled = true; sep.textContent = '─────────────';
			sel.appendChild(sep);
			this._custom.forEach(f => {
				const o = document.createElement('option');
				o.value = f; o.textContent = f;
				sel.appendChild(o);
			});
		}
		if (current && [...sel.options].some(o => o.value === current)) sel.value = current;
	},

	addFont(name) {
		name = name.trim();
		if (!name) return;
		if (this._defaults.includes(name) || this._custom.includes(name)) {
			alert(`「${name}」已在清單中`);
			return;
		}
		this._custom.push(name);
		this._save();
		this._refreshSelect();
		this._renderList();
		document.getElementById('td-font').value = name;
		this.loadFontForPreview(name);
	},

	deleteFont(name) {
		this._custom = this._custom.filter(f => f !== name);
		this._save();
		this._refreshSelect();
		this._renderList();
	},

	_initDialog() {
		const openBtn   = document.getElementById('td-font-mgr-btn');
		const closeBtn  = document.getElementById('fm-close-btn');
		const addBtn    = document.getElementById('fm-add-btn');
		const input     = document.getElementById('fm-input');
		const detectBtn = document.getElementById('fm-detect-btn');
		const localRow  = document.getElementById('fm-local-row');

		const dlg = document.getElementById('dlg-font-mgr');
		if (openBtn)  openBtn.addEventListener('click', () => { this._renderList(); dlg.classList.remove('hidden'); });
		if (closeBtn) closeBtn.addEventListener('click', () => dlg.classList.add('hidden'));
		if (addBtn)   addBtn.addEventListener('click', () => { this.addFont(input.value); input.value = ''; });
		if (input)    input.addEventListener('keydown', e => {
			if (e.key === 'Enter') { this.addFont(input.value); input.value = ''; }
		});

		if (window.queryLocalFonts && localRow) {
			localRow.style.display = '';
			if (detectBtn) detectBtn.addEventListener('click', async () => {
				try {
					const fonts = await window.queryLocalFonts();
					const names = [...new Set(fonts.map(f => f.family))].sort();
					let added = 0;
					names.forEach(n => {
						if (!this._defaults.includes(n) && !this._custom.includes(n)) {
							this._custom.push(n);
							added++;
						}
					});
					this._save();
					this._refreshSelect();
					this._renderList();
					alert(`已新增 ${added} 種本地字型`);
				} catch (err) {
					alert('無法讀取本地字型：' + err.message);
				}
			});
		}
	},

	_renderList() {
		const list = document.getElementById('fm-list');
		if (!list) return;
		list.innerHTML = '';
		if (this._custom.length === 0) {
			list.innerHTML = '<div style="padding:8px;color:var(--c-text-dim);text-align:center">尚無自訂字型</div>';
			return;
		}
		this._custom.forEach(name => {
			const row  = document.createElement('div');
			row.className = 'fm-row';
			const span = document.createElement('span');
			span.textContent = name;
			span.style.fontFamily = `"${name}"`;
			const del = document.createElement('button');
			del.textContent = '×';
			del.title = '刪除';
			del.className = 'fm-del-btn';
			del.addEventListener('click', () => this.deleteFont(name));
			row.appendChild(span);
			row.appendChild(del);
			list.appendChild(row);
		});
	}
};

/* ═══════════════════════════════════════════
   Initialization
   ═══════════════════════════════════════════ */
window.addEventListener('DOMContentLoaded', () => {
	// Canvas setup
	const mainCanvas = document.getElementById('main-canvas');
	const overlayCanvas = document.getElementById('overlay-canvas');

	Engine.init(mainCanvas, overlayCanvas);

	// Register tools
	registerTools();

	// Init UI
	ColorPicker.init();
	UI.init();

	// Events
	initPointerEvents();
	initKeyboard();
	initDragDrop();
	initPanelCollapse();
	initPanelManager();
	initResizeObserver();
	initPWA();

	// Set initial colors
	App.setFgColor('#000000');
	App.setBgColor('#ffffff');

	// Sync version and changelog from changelog.js
	if (typeof CHANGELOG !== 'undefined' && CHANGELOG.length > 0) {
		const latest = CHANGELOG[0];
		const aboutVer = document.querySelector('.about-version');
		if (aboutVer) aboutVer.textContent = '版本 ' + latest.version;
		const wlcVer = document.querySelector('.wlc-version');
		if (wlcVer) wlcVer.textContent = 'v' + latest.version;
		const clHeader = document.querySelector('.about-cl-header');
		if (clHeader) clHeader.textContent = `v${latest.version}  （${latest.date}）`;
		const clList = document.querySelector('.about-cl-list');
		if (clList && latest.changes && latest.changes.length) {
			clList.innerHTML = latest.changes.map(c => `<li>${c}</li>`).join('');
		}

		// Populate full changelog dialog
		const clBody = document.getElementById('cl-dlg-body');
		if (clBody) {
			clBody.innerHTML = CHANGELOG.map(entry => `
				<div class="cl-ver-section">
					<div class="cl-ver-header">v${entry.version} <span class="cl-ver-date">${entry.date}</span></div>
					<ul class="cl-ver-list">${entry.changes.map(c => `<li>${c}</li>`).join('')}</ul>
				</div>
			`).join('');
		}

		// Show "what's new" dialog if the version has been updated since last visit
		const _VER_KEY = 'penpen_version';
		const _lastVer = localStorage.getItem(_VER_KEY);
		if (_lastVer && _lastVer !== latest.version) {
			UI.showDialog('dlg-about');
		}
		localStorage.setItem(_VER_KEY, latest.version);
	}

	// Welcome screen buttons
	document.getElementById('wlc-new').addEventListener('click', () => UI.showDialog('dlg-new'));
	document.getElementById('wlc-open').addEventListener('click', () => { FileManager._placeMode = false; document.getElementById('file-input').click(); });
	document.getElementById('wlc-project').addEventListener('click', () => document.getElementById('wpp-input').click());

	// Init Minimap
	Minimap.init();

	// Init Font Manager
	FontManager.init();

	// Init AI tools
	AiRmbg.init();
	AiInpaint.init();
	AiUpsample.init();
	AiSam.init();
	AiOutpaint.init();
	AiDepth.init();

	// Canvas right-click context menu
	const ctxMenu = document.getElementById('ctx-menu');
	document.getElementById('canvas-scroll-area').addEventListener('contextmenu', e => {
		e.preventDefault();
		ctxMenu.classList.remove('hidden');
		// Show first so offsetWidth/Height are measurable, then clamp to screen
		const mw = ctxMenu.offsetWidth, mh = ctxMenu.offsetHeight;
		ctxMenu.style.left = Math.min(e.clientX, window.innerWidth  - mw - 4) + 'px';
		ctxMenu.style.top  = Math.min(e.clientY, window.innerHeight - mh - 4) + 'px';
	});
	document.addEventListener('mousedown', e => {
		if (!ctxMenu.contains(e.target)) ctxMenu.classList.add('hidden');
	});
	[	['ctx-cut',          () => App.cut()],
		['ctx-copy',         () => App.copySelection()],
		['ctx-paste',        () => App.pasteFromClipboard()],
		['ctx-selectall',    () => { Selection.selectAll();  Hist.snapshot('全選'); }],
		['ctx-deselect',     () => { Selection.deselect();   Hist.snapshot('取消選取'); }],
		['ctx-invert',       () => { Selection.invert();     Hist.snapshot('反向選取'); }],
		['ctx-expand-sel',   () => UI.showSelModifyDialog('expand')],
		['ctx-contract-sel', () => UI.showSelModifyDialog('contract')],
	].forEach(([id, fn]) => {
		document.getElementById(id).addEventListener('click', () => {
			fn();
			ctxMenu.classList.add('hidden');
		});
	});

	// Activate move tool
	ToolMgr.activate('brush');

	// Make canvas container have the document size
	const container = document.getElementById('canvas-container');
	// Canvas size will be set when document is created

	// Warn before closing if any tab has unsaved changes
	window.addEventListener('beforeunload', e => {
		const anyDirty = ProjectTabs._tabs.some((_, i) => ProjectTabs._isDirty(i));
		if (anyDirty) {
			e.preventDefault();
			e.returnValue = '';
		}
	});
});

/* (Hist declared at top of file) */