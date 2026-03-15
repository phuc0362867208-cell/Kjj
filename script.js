// ============================================================
//  APK Lite Helper — script.js
// ============================================================

var origSize = 0;
var analysisData = {};

// ---- Drag & Drop ----
var dz = document.getElementById('drop-zone');
dz.addEventListener('dragover', function(e) { e.preventDefault(); dz.classList.add('dragging'); });
dz.addEventListener('dragleave', function() { dz.classList.remove('dragging'); });
dz.addEventListener('drop', function(e) {
  e.preventDefault();
  dz.classList.remove('dragging');
  var file = e.dataTransfer.files[0];
  if (file) handleFile(file);
});
document.getElementById('file-input').addEventListener('change', function(e) {
  if (e.target.files[0]) handleFile(e.target.files[0]);
});

function handleFile(file) {
  if (!file.name.toLowerCase().endsWith('.apk')) {
    alert('Vui lòng chọn file .apk');
    return;
  }
  origSize = file.size;
  showLoading('Đang đọc ' + file.name + '...');
  var reader = new FileReader();
  reader.onload = function(e) { analyzeAPK(e.target.result, file.name); };
  reader.readAsArrayBuffer(file);
}

function showLoading(msg) {
  document.getElementById('upload-section').classList.add('hidden');
  document.getElementById('result-section').classList.add('hidden');
  document.getElementById('loading-section').classList.remove('hidden');
  document.getElementById('loading-sub').textContent = msg;
}

function resetApp() {
  document.getElementById('result-section').classList.add('hidden');
  document.getElementById('upload-section').classList.remove('hidden');
  document.getElementById('file-input').value = '';
  analysisData = {};
  origSize = 0;
  fontPreviewCounter = 0;
  fontSelections = {};
  activeFontTarget = null;
  Object.values(imgBlobUrls || {}).forEach(function(u) { try { URL.revokeObjectURL(u); } catch(e){} });
  imgBlobUrls = {};
  imgCurrentFilter = 'all';
  imgCurrentPage = 1;
}

// ---- ANALYZE ----
function analyzeAPK(buffer, fileName) {
  JSZip.loadAsync(buffer).then(function(zip) {
    document.getElementById('loading-sub').textContent = 'Đang phân tích...';

    var folders = {};
    var libArch = {};
    var langFolders = {};
    var mediaFiles = [];
    var fontFiles = [];
    var fontXmlFiles = [];
    var imageFiles = [];
    var totalUncompressed = 0;

    var FONT_EXTS = ['ttf','otf','woff','woff2'];
    var IMAGE_EXTS = ['png','jpg','jpeg','webp','gif','bmp'];
    var promises = [];

    zip.forEach(function(path, file) {
      if (file.dir) return;

      var ext = path.split('.').pop().toLowerCase();
      var isFontBinary = FONT_EXTS.includes(ext);
      var isFontXml = (ext === 'xml' && (path.startsWith('res/font/') || path.indexOf('/font/') !== -1));

      if (isFontBinary) {
        promises.push(file.async('uint8array').then(function(data) {
          var size = data.byteLength;
          totalUncompressed += size;
          var parts = path.split('/');
          var top = parts[0];
          if (!folders[top]) folders[top] = 0;
          folders[top] += size;
          fontFiles.push({ path: path, size: size, ext: ext, buffer: data.buffer });
        }));
      } else if (isFontXml) {
        promises.push(file.async('string').then(function(content) {
          totalUncompressed += content.length;
          var refs = [];
          var re = /font="([^"]+)"|android:font="([^"]+)"|app:font="([^"]+)"/g;
          var m;
          while ((m = re.exec(content)) !== null) {
            refs.push(m[1] || m[2] || m[3]);
          }
          fontXmlFiles.push({ path: path, refs: refs, content: content });
        }));
      } else {
        promises.push(file.async('uint8array').then(function(data) {
          var size = data.byteLength;
          totalUncompressed += size;
          var parts = path.split('/');
          var top = parts[0];
          if (!folders[top]) folders[top] = 0;
          folders[top] += size;
          if (top === 'lib' && parts.length >= 2) {
            var arch = parts[1];
            if (!libArch[arch]) libArch[arch] = 0;
            libArch[arch] += size;
          }
          if (top === 'res' && parts[1] && parts[1].startsWith('values-')) {
            var lang = parts[1];
            if (!langFolders[lang]) langFolders[lang] = 0;
            langFolders[lang] += size;
          }
          var mediaExts = ['mp4','webm','avi','mkv','wav','mp3','ogg','flac'];
          if (mediaExts.includes(ext) && size > 100 * 1024) {
            mediaFiles.push({ path: path, size: size, ext: ext });
          }
          if (IMAGE_EXTS.includes(ext) && size > 1024) {
            imageFiles.push({ path: path, size: size, ext: ext, buffer: data.buffer.slice(0) });
          }
        }));
      }
    });

    Promise.all(promises).then(function() {
      analysisData = { folders, libArch, langFolders, mediaFiles, fontFiles, fontXmlFiles, imageFiles, totalUncompressed };
      renderResults(fileName);
    });
  }).catch(function(err) {
    alert('Không đọc được APK: ' + err.message);
    resetApp();
  });
}

// ---- RENDER ----
function renderResults(fileName) {
  var d = analysisData;
  var totalSavings = 0;

  document.getElementById('loading-section').classList.add('hidden');
  document.getElementById('result-section').classList.remove('hidden');
  document.getElementById('apk-name').textContent = fileName;
  document.getElementById('apk-orig-size').textContent = fmtSize(origSize);

  // ---- RECOMMENDATIONS ----
  var recs = [];

  // 1. Lib architectures
  var archList = Object.keys(d.libArch);
  if (archList.length > 0) {
    var removable = ['x86', 'x86_64', 'armeabi'];
    var toRemove = archList.filter(function(a) { return removable.includes(a); });
    var keepArch = archList.filter(function(a) { return !removable.includes(a); });

    if (toRemove.length > 0) {
      var saveLib = toRemove.reduce(function(s, a) { return s + (d.libArch[a] || 0); }, 0);
      totalSavings += saveLib;
      recs.push({
        priority: 'high',
        icon: '🗂️',
        title: 'Xoá thư viện native thừa (lib/)',
        desc: 'Xoá: <b style="color:#f87171">' + toRemove.join(', ') + '</b> — Giữ: <b style="color:#34d399">' + (keepArch.join(', ') || 'armeabi-v7a') + '</b><br/>Thư viện x86/x86_64 chỉ dùng cho máy ảo/giả lập, không cần thiết trên điện thoại thật.',
        save: saveLib
      });
    }
  }

  // 2. Language packs
  var langList = Object.keys(d.langFolders);
  var keepLangs = ['values-vi', 'values-b+vi', 'values-en', 'values-en-rUS', 'values-b+en+001'];
  var removeLangs = langList.filter(function(l) { return !keepLangs.includes(l); });
  if (removeLangs.length > 0) {
    var saveLang = removeLangs.reduce(function(s, l) { return s + (d.langFolders[l] || 0); }, 0);
    totalSavings += saveLang;
    var sample = removeLangs.slice(0, 5).join(', ') + (removeLangs.length > 5 ? '...' : '');
    recs.push({
      priority: 'med',
      icon: '🌐',
      title: 'Xoá gói ngôn ngữ không dùng (' + removeLangs.length + ' ngôn ngữ)',
      desc: 'Giữ tiếng Việt (values-vi) và Anh (values-en). Xoá: ' + sample,
      save: saveLang
    });
  }

  // 3. Large media files
  if (d.mediaFiles.length > 0) {
    var saveMedia = d.mediaFiles.reduce(function(s, f) { return s + f.size; }, 0);
    totalSavings += saveMedia;
    var mediaList = d.mediaFiles.slice(0, 4).map(function(f) {
      return f.path.split('/').pop() + ' (' + fmtSize(f.size) + ')';
    }).join(', ');
    recs.push({
      priority: 'med',
      icon: '🎬',
      title: 'File media lớn (' + d.mediaFiles.length + ' file)',
      desc: 'Các file video/âm thanh/font có thể chiếm nhiều dung lượng: ' + mediaList + (d.mediaFiles.length > 4 ? '...' : ''),
      save: saveMedia,
      saveColor: 'yellow-tag'
    });
  }

  // 4. META-INF
  if (d.folders['META-INF']) {
    recs.push({
      priority: 'low',
      icon: '🔏',
      title: 'META-INF — Ký lại sau khi sửa',
      desc: 'Sau khi chỉnh xong trong MT Manager, dùng chức năng Sign để ký lại APK. KHÔNG xoá thư mục này thủ công.',
      save: 0
    });
  }

  var recEl = document.getElementById('recommendations');
  recEl.innerHTML = '';

  if (recs.length === 0) {
    recEl.innerHTML = '<div class="no-action">✅ APK này khá gọn, không tìm thấy file thừa đáng kể.</div>';
  } else {
    recs.forEach(function(r) {
      var saveHtml = r.save > 0
        ? '<span class="rec-save ' + (r.saveColor || '') + '">🔻 Tiết kiệm ~' + fmtSize(r.save) + '</span>'
        : '';
      recEl.innerHTML += '<div class="rec-card ' + r.priority + '">' +
        '<div class="rec-icon">' + r.icon + '</div>' +
        '<div class="rec-body">' +
          '<div class="rec-title">' + r.title + '</div>' +
          '<div class="rec-desc">' + r.desc + '</div>' +
          saveHtml +
        '</div>' +
        '</div>';
    });
  }

  // Savings summary
  var estSavings = Math.min(totalSavings, origSize * 0.9);
  var estNew = Math.max(origSize - estSavings, origSize * 0.1);
  document.getElementById('apk-save').textContent = '~' + fmtSize(estSavings);
  document.getElementById('apk-new-size').textContent = '~' + fmtSize(estNew);

  // ---- BREAKDOWN ----
  var maxSize = Math.max.apply(null, Object.values(d.folders).concat([1]));
  var brkEl = document.getElementById('breakdown');
  brkEl.innerHTML = '';

  var removableLibArch = ['x86', 'x86_64', 'armeabi'];
  var sortedFolders = Object.keys(d.folders).sort(function(a, b) {
    return d.folders[b] - d.folders[a];
  });

  sortedFolders.forEach(function(folder) {
    var sz = d.folders[folder];
    var pct = Math.max(2, Math.round(sz / maxSize * 100));
    var isRemovable = false;
    var isMaybe = false;
    var tag = '<span class="br-tag keep">Giữ</span>';

    if (folder === 'lib') {
      var hasRemovable = removableLibArch.some(function(a) { return d.libArch[a]; });
      if (hasRemovable) { isMaybe = true; tag = '<span class="br-tag check">Xoá một phần</span>'; }
    } else if (folder === 'META-INF') {
      tag = '<span class="br-tag keep">Giữ</span>';
    } else if (folder === 'res') {
      if (removeLangs && removeLangs.length > 0) { isMaybe = true; tag = '<span class="br-tag check">Xoá một phần</span>'; }
    }

    var barClass = isRemovable ? 'removable' : isMaybe ? 'maybe' : '';

    // Lib detail rows
    var extra = '';
    if (folder === 'lib' && Object.keys(d.libArch).length > 0) {
      extra = '<div style="margin-top:8px;padding-left:12px;border-left:2px solid #2a2f45">';
      Object.keys(d.libArch).sort(function(a,b){ return d.libArch[b]-d.libArch[a]; }).forEach(function(arch) {
        var archSz = d.libArch[arch];
        var archPct = Math.max(2, Math.round(archSz / maxSize * 100));
        var isDel = removableLibArch.includes(arch);
        extra += '<div class="breakdown-row" style="background:transparent;border:none;padding:6px 0">' +
          '<div class="br-folder" style="font-size:12px;color:' + (isDel ? '#f87171' : '#34d399') + '">' +
            (isDel ? '🗑 ' : '✅ ') + 'lib/' + arch + '</div>' +
          '<div class="br-bar-wrap"><div class="br-bar ' + (isDel ? 'removable' : '') + '" style="width:' + archPct + '%"></div></div>' +
          '<div class="br-size">' + fmtSize(archSz) + '</div>' +
          (isDel ? '<span class="br-tag del">Xoá</span>' : '<span class="br-tag keep">Giữ</span>') +
          '</div>';
      });
      extra += '</div>';
    }

    brkEl.innerHTML +=
      '<div class="breakdown-row">' +
        '<div class="br-folder">📁 ' + folder + '</div>' +
        '<div class="br-bar-wrap"><div class="br-bar ' + barClass + '" style="width:' + pct + '%"></div></div>' +
        '<div class="br-size">' + fmtSize(sz) + '</div>' +
        tag +
      '</div>' + extra;
  });

  // ---- FONTS ----
  renderFonts();
  renderFontBuilder();

  // ---- IMAGE SCANNER ----
  renderImageScanner();

  // ---- GUIDE ----
  renderGuide();
}

// ---- FONT ICONS & COLORS ----
var FONT_EXT_ICON = { ttf: '🔵', otf: '🟢', woff: '🟣', woff2: '🟣', xml: '🟡' };
var FONT_EXT_CLASS = { ttf: 'ttf-card', otf: 'otf-card', woff: 'woff-card', woff2: 'woff-card', xml: 'xml-card' };
var fontPreviewCounter = 0;

function renderFonts() {
  var d = analysisData;
  var el = document.getElementById('font-section');

  var total = d.fontFiles.length + d.fontXmlFiles.length;
  if (total === 0) {
    el.innerHTML = '<div class="no-action">ℹ️ Không tìm thấy file font nào trong APK này.<br/><small style="color:#555;font-size:12px">Font có thể được nhúng vào resources.arsc hoặc dùng font hệ thống Android.</small></div>';
    return;
  }

  var html = '';

  // Summary bar
  html += '<div class="font-summary-bar">';
  html += '<span>📁 Font nhị phân: <b>' + d.fontFiles.length + ' file</b></span>';
  html += '<span>📄 Font XML: <b>' + d.fontXmlFiles.length + ' file</b></span>';
  var totalFontSize = d.fontFiles.reduce(function(s, f) { return s + f.size; }, 0);
  if (totalFontSize > 0) html += '<span>💾 Tổng dung lượng font: <b>' + fmtSize(totalFontSize) + '</b></span>';
  html += '</div>';

  // Binary fonts (TTF, OTF, WOFF)
  if (d.fontFiles.length > 0) {
    html += '<div class="font-group-title">📦 Font nhị phân (TTF / OTF / WOFF) — Có thể xem trước & thay thế trực tiếp</div>';
    d.fontFiles.forEach(function(f, idx) {
      var fname = f.path.split('/').pop();
      var previewId = 'fp-' + (fontPreviewCounter++);
      var cardClass = FONT_EXT_CLASS[f.ext] || 'ttf-card';
      var icon = FONT_EXT_ICON[f.ext] || '🔵';

      // Guide text for this font
      var folderPath = f.path.split('/').slice(0, -1).join('/');
      var guideText = 'Trong MT Manager: Mở APK → vào thư mục <code>' + folderPath + '</code> → giữ tay vào <code>' + fname + '</code> → chọn <b>Replace</b> → chọn font TTF/OTF mới của bạn (đặt tên y hệt file cũ) → Save → Sign APK.';

      html += '<div class="font-card ' + cardClass + '">';
      html += '<div class="font-icon">' + icon + '</div>';
      html += '<div class="font-info">';
      html += '<div class="font-name">' + fname + '</div>';
      html += '<div class="font-path">' + f.path + '</div>';
      html += '<div class="font-meta">';
      html += '<span class="font-badge ' + f.ext + '">' + f.ext.toUpperCase() + '</span>';
      html += '<span class="font-badge size">' + fmtSize(f.size) + '</span>';
      html += '</div>';
      html += '<div class="font-preview-box" id="box-' + previewId + '">';
      html += '<div class="font-preview-label">👁 Xem trước font</div>';
      html += '<div class="font-preview-loading" id="' + previewId + '">Đang tải preview...</div>';
      html += '</div>';
      html += '<div class="font-guide">' + guideText + '</div>';
      html += '</div></div>';
    });
  }

  // XML font families
  if (d.fontXmlFiles.length > 0) {
    html += '<div class="font-group-title">📄 Font XML (font-family definitions)</div>';
    d.fontXmlFiles.forEach(function(f) {
      var fname = f.path.split('/').pop();
      var guideText = 'File XML này định nghĩa font-family cho app. Mở APK → vào <code>' + f.path.split('/').slice(0,-1).join('/') + '</code> → mở <code>' + fname + '</code> bằng Text Editor → tìm thuộc tính <code>android:font</code> → đổi sang font mới → Save → Sign APK.';

      html += '<div class="font-card xml-card">';
      html += '<div class="font-icon">🟡</div>';
      html += '<div class="font-info">';
      html += '<div class="font-name">' + fname + '</div>';
      html += '<div class="font-path">' + f.path + '</div>';
      html += '<div class="font-meta"><span class="font-badge xml">XML Font Family</span></div>';
      if (f.refs.length > 0) {
        html += '<div class="font-xml-refs">Font được tham chiếu: ' + f.refs.map(function(r) { return '<code>' + r + '</code>'; }).join(', ') + '</div>';
      }
      html += '<div class="font-guide">' + guideText + '</div>';
      html += '</div></div>';
    });
  }

  el.innerHTML = html;

  // Load font previews asynchronously
  d.fontFiles.forEach(function(f, idx) {
    var previewId = 'fp-' + idx;
    loadFontPreview(f, previewId);
  });
}

function loadFontPreview(fontFile, previewId) {
  var fname = fontFile.path.split('/').pop().replace(/\.[^.]+$/, '');
  var fontName = 'apkfont-' + previewId;
  var mimeMap = { ttf: 'font/truetype', otf: 'font/opentype', woff: 'font/woff', woff2: 'font/woff2' };
  var mime = mimeMap[fontFile.ext] || 'font/truetype';

  try {
    var face = new FontFace(fontName, fontFile.buffer);
    face.load().then(function(loaded) {
      document.fonts.add(loaded);
      var el = document.getElementById(previewId);
      if (!el) return;
      el.innerHTML =
        '<div class="font-preview-text" style="font-family:\'' + fontName + '\',sans-serif">' +
          'Xin chào! Hello World 123' +
        '</div>' +
        '<div class="font-preview-sub" style="font-family:\'' + fontName + '\',sans-serif">' +
          'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz' +
        '</div>';
    }).catch(function() {
      var el = document.getElementById(previewId);
      if (el) el.innerHTML = '<span style="color:#555;font-size:12px">Không thể render preview (font bị mã hoá hoặc định dạng đặc biệt)</span>';
    });
  } catch(e) {
    var el = document.getElementById(previewId);
    if (el) el.innerHTML = '<span style="color:#555;font-size:12px">Trình duyệt không hỗ trợ preview font này</span>';
  }
}

// ============================================================
//  FONT BUILDER
// ============================================================
var GOOGLE_FONTS = [
  { name: 'Roboto',            cat: 'Sans-serif' },
  { name: 'Open Sans',         cat: 'Sans-serif' },
  { name: 'Lato',              cat: 'Sans-serif' },
  { name: 'Montserrat',        cat: 'Sans-serif' },
  { name: 'Poppins',           cat: 'Sans-serif' },
  { name: 'Nunito',            cat: 'Rounded'    },
  { name: 'Quicksand',         cat: 'Rounded'    },
  { name: 'Comfortaa',         cat: 'Rounded'    },
  { name: 'Ubuntu',            cat: 'Sans-serif' },
  { name: 'Josefin Sans',      cat: 'Sans-serif' },
  { name: 'Raleway',           cat: 'Elegant'    },
  { name: 'Oswald',            cat: 'Condensed'  },
  { name: 'Bebas Neue',        cat: 'Display'    },
  { name: 'Anton',             cat: 'Display'    },
  { name: 'Righteous',         cat: 'Display'    },
  { name: 'Bangers',           cat: 'Comic'      },
  { name: 'Merriweather',      cat: 'Serif'      },
  { name: 'Playfair Display',  cat: 'Serif'      },
  { name: 'Lobster',           cat: 'Script'     },
  { name: 'Pacifico',          cat: 'Script'     },
  { name: 'Dancing Script',    cat: 'Handwriting'},
  { name: 'Permanent Marker',  cat: 'Handwriting'},
  { name: 'Caveat',            cat: 'Handwriting'},
  { name: 'Satisfy',           cat: 'Handwriting'},
];

var fontSelections = {};   // { fontFilePath: googleFontName }
var activeFontTarget = null; // which font file row is being targeted

function renderFontBuilder() {
  var d = analysisData;
  var section = document.getElementById('font-builder-section');
  if (!d.fontFiles || d.fontFiles.length === 0) {
    section.classList.add('hidden');
    return;
  }
  section.classList.remove('hidden');

  // Load Google Fonts CSS for preview
  var families = GOOGLE_FONTS.map(function(f) { return f.name.replace(/ /g, '+') + ':wght@400'; }).join('&family=');
  if (!document.getElementById('gfonts-link')) {
    var link = document.createElement('link');
    link.id = 'gfonts-link';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=' + families + '&display=swap';
    document.head.appendChild(link);
  }

  renderFontMappings();
  renderFontGallery();
  updateBuildBar();
}

function renderFontMappings() {
  var d = analysisData;
  var el = document.getElementById('font-mappings');
  var html = '';
  d.fontFiles.forEach(function(f) {
    var fname = f.path.split('/').pop();
    var chosen = fontSelections[f.path];
    var isActive = activeFontTarget === f.path;
    html += '<div class="font-map-row" onclick="setActiveFontTarget(\'' + f.path.replace(/'/g, "\\'") + '\')">';
    html += '<div class="fmap-orig">' + fname + '<span>' + f.path + '</span></div>';
    html += '<div class="fmap-arrow">→</div>';
    html += '<div class="fmap-selected ' + (chosen ? 'chosen' : '') + ' ' + (isActive ? 'active-target' : '') + '">';
    if (chosen) {
      html += '<span style="font-family:\'' + chosen + '\',sans-serif;font-size:16px">' + chosen + '</span>';
    } else if (isActive) {
      html += '← Chọn font bên dưới';
    } else {
      html += 'Bấm để chọn font thay thế';
    }
    html += '</div></div>';
  });
  el.innerHTML = html;
}

function setActiveFontTarget(path) {
  activeFontTarget = path;
  renderFontMappings();
}

function renderFontGallery() {
  var el = document.getElementById('font-gallery');
  var html = '';
  GOOGLE_FONTS.forEach(function(f) {
    var isSelected = activeFontTarget && fontSelections[activeFontTarget] === f.name;
    html += '<div class="gallery-font-card ' + (isSelected ? 'selected' : '') + '" onclick="selectFont(\'' + f.name.replace(/'/g, "\\'") + '\')">';
    html += '<div class="gfc-preview" style="font-family:\'' + f.name + '\',sans-serif">Aa Bb 123</div>';
    html += '<div class="gfc-name">' + f.name + '</div>';
    html += '<div class="gfc-cat">' + f.cat + '</div>';
    html += '</div>';
  });
  el.innerHTML = html;
}

function selectFont(fontName) {
  if (!activeFontTarget) {
    // Auto-select first unmapped font
    var d = analysisData;
    if (d.fontFiles.length > 0) {
      activeFontTarget = d.fontFiles[0].path;
    } else return;
  }
  fontSelections[activeFontTarget] = fontName;
  // Auto-advance to next unmapped font
  var d = analysisData;
  var paths = d.fontFiles.map(function(f) { return f.path; });
  var idx = paths.indexOf(activeFontTarget);
  var nextUnmapped = null;
  for (var i = idx + 1; i < paths.length; i++) {
    if (!fontSelections[paths[i]]) { nextUnmapped = paths[i]; break; }
  }
  if (!nextUnmapped) {
    for (var i = 0; i < idx; i++) {
      if (!fontSelections[paths[i]]) { nextUnmapped = paths[i]; break; }
    }
  }
  activeFontTarget = nextUnmapped || activeFontTarget;
  renderFontMappings();
  renderFontGallery();
  updateBuildBar();
}

function updateBuildBar() {
  var d = analysisData;
  var total = d.fontFiles.length;
  var mapped = Object.keys(fontSelections).length;
  var infoEl = document.getElementById('build-info');
  var btnEl  = document.getElementById('build-btn');
  if (mapped === 0) {
    infoEl.textContent = 'Chưa chọn font nào — bấm vào 1 dòng rồi chọn font';
    btnEl.disabled = true;
  } else {
    infoEl.textContent = 'Đã chọn ' + mapped + '/' + total + ' font';
    btnEl.disabled = false;
  }
}

function buildFontZip() {
  var btn = document.getElementById('build-btn');
  btn.textContent = '⏳ Đang tải font...';
  btn.disabled = true;

  var d = analysisData;
  var promises = [];
  var filesToZip = [];

  d.fontFiles.forEach(function(f) {
    var selected = fontSelections[f.path];
    if (!selected) return;
    var fname = f.path.split('/').pop();
    var origExt = f.ext;

    var cssUrl = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(selected) + ':wght@400;700&display=swap';
    var p = fetch(cssUrl)
      .then(function(r) { return r.text(); })
      .then(function(css) {
        var match = css.match(/src:\s*url\(([^)]+)\)\s*format\(['"]?([^'")\s]+)/);
        if (!match) throw new Error('Không tìm thấy URL font trong CSS');
        var fontUrl = match[1];
        var fmt = match[2]; // woff2, truetype, etc.
        return fetch(fontUrl).then(function(r) { return r.arrayBuffer(); }).then(function(buf) {
          // Keep original extension for MT Manager compatibility
          var newExt = (fmt === 'truetype' || fmt === 'opentype') ? (fmt === 'opentype' ? 'otf' : 'ttf') : 'woff2';
          var outName = fname.replace(/\.[^.]+$/, '.' + newExt);
          filesToZip.push({ name: outName, originalPath: f.path, buf: buf, selected: selected });
        });
      });
    promises.push(p);
  });

  Promise.all(promises).then(function() {
    var zip = new JSZip();
    var readme = '# Font thay thế - APK Lite Helper\n\n';
    readme += 'Cách dùng:\n';
    readme += '1. Mở APK trong MT Manager\n';
    readme += '2. Tìm đúng file font cần thay trong APK\n';
    readme += '3. Giữ tay → Replace → chọn file từ ZIP này\n';
    readme += '4. Save → Sign APK\n\n';
    readme += 'Danh sách:\n';
    filesToZip.forEach(function(item) {
      zip.file(item.name, item.buf);
      readme += '- ' + item.name + ' (thay cho ' + item.originalPath + ') — Font: ' + item.selected + '\n';
    });
    zip.file('README.txt', readme);
    zip.generateAsync({ type: 'blob' }).then(function(blob) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'fonts_replacement.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      btn.textContent = '✅ Đã tải về!';
      setTimeout(function() {
        btn.textContent = '📦 Tải ZIP thay thế';
        btn.disabled = false;
      }, 2500);
    });
  }).catch(function(err) {
    btn.textContent = '❌ Lỗi: ' + err.message;
    setTimeout(function() {
      btn.textContent = '📦 Tải ZIP thay thế';
      btn.disabled = false;
    }, 3000);
  });
}

// ============================================================
//  IMAGE SCANNER
// ============================================================
var IMG_PAGE_SIZE = 40;
var imgCurrentFilter = 'all';
var imgCurrentPage = 1;
var imgBlobUrls = {};

function categorizeImage(path, size) {
  var p = path.toLowerCase();
  var name = p.split('/').pop();
  if (p.startsWith('res/mipmap')) return 'icon';
  if (name.includes('splash') || name.includes('launch')) return 'splash';
  if (name.includes('bg') || name.includes('background') || name.includes('banner') || name.includes('wallpaper')) return 'bg';
  if (p.startsWith('assets/')) return 'asset';
  if (size > 60 * 1024) return 'bg';
  return 'draw';
}

function catLabel(cat) {
  return { icon: '🚀 Icon App', bg: '🖼️ Background', splash: '✨ Splash', asset: '📁 Asset', draw: '🎨 Drawable' }[cat] || cat;
}
function catClass(cat) {
  return { icon: 'cat-icon', bg: 'cat-bg', splash: 'cat-splash', asset: 'cat-asset', draw: 'cat-draw' }[cat] || '';
}

function renderImageScanner() {
  var d = analysisData;
  var el = document.getElementById('image-scanner-section');

  if (!d.imageFiles || d.imageFiles.length === 0) {
    el.innerHTML = '<div class="no-action">ℹ️ Không tìm thấy file ảnh nào (>1KB) trong APK này.</div>';
    return;
  }

  // Categorize all images
  d.imageFiles.forEach(function(img) {
    if (!img.cat) img.cat = categorizeImage(img.path, img.size);
  });

  imgCurrentFilter = 'all';
  imgCurrentPage = 1;
  renderImageGrid(el);
}

function renderImageGrid(el) {
  var d = analysisData;
  var cats = { all: 0, icon: 0, bg: 0, splash: 0, asset: 0, draw: 0 };
  d.imageFiles.forEach(function(img) { cats.all++; cats[img.cat] = (cats[img.cat] || 0) + 1; });

  var filtered = d.imageFiles.filter(function(img) {
    return imgCurrentFilter === 'all' || img.cat === imgCurrentFilter;
  });
  // Sort: larger files first
  filtered.sort(function(a, b) { return b.size - a.size; });

  var totalSize = d.imageFiles.reduce(function(s, i) { return s + i.size; }, 0);

  var html = '';
  // Summary
  html += '<div class="img-summary">';
  html += '<span>📁 Tổng: <b>' + d.imageFiles.length + ' ảnh</b></span>';
  html += '<span>💾 <b>' + fmtSize(totalSize) + '</b></span>';
  html += '<span>🚀 Icon: <b>' + (cats.icon||0) + '</b></span>';
  html += '<span>🖼️ Background: <b>' + (cats.bg||0) + '</b></span>';
  html += '<span>✨ Splash: <b>' + (cats.splash||0) + '</b></span>';
  html += '</div>';

  // Filter bar
  html += '<div class="img-filter-bar">';
  [['all','Tất cả'],['bg','Background 🖼️'],['splash','Splash ✨'],['icon','Icon 🚀'],['asset','Assets 📁'],['draw','Drawable 🎨']].forEach(function(item) {
    var active = imgCurrentFilter === item[0] ? 'active' : '';
    html += '<button class="img-filter-btn ' + active + '" onclick="setImgFilter(\'' + item[0] + '\')">' + item[1] + ' (' + (cats[item[0]]||0) + ')</button>';
  });
  html += '</div>';

  // Grid
  var paged = filtered.slice(0, imgCurrentPage * IMG_PAGE_SIZE);
  html += '<div class="img-grid" id="img-grid-inner">';
  paged.forEach(function(img, idx) {
    var fname = img.path.split('/').pop();
    var blobId = 'imgblob-' + idx + '-' + img.path.hashCode();
    html += '<div class="img-card">';
    html += '<div class="img-thumb-placeholder" id="ph-' + blobId + '">🖼️</div>';
    html += '<div class="img-info">';
    html += '<div class="img-name">' + fname + '</div>';
    html += '<div class="img-path">' + img.path + '</div>';
    html += '<div class="img-meta">';
    html += '<span class="img-badge ' + catClass(img.cat) + '">' + catLabel(img.cat) + '</span>';
    html += '<span class="img-badge size-badge">' + fmtSize(img.size) + '</span>';
    html += '</div></div>';
    html += '<div class="img-guide">' + img.path + '</div>';
    html += '</div>';
  });
  html += '</div>';

  if (filtered.length > paged.length) {
    html += '<button class="img-load-more" onclick="loadMoreImages()">Xem thêm (' + (filtered.length - paged.length) + ' ảnh)</button>';
  }

  el.innerHTML = html;

  // Load image previews
  setTimeout(function() {
    paged.forEach(function(img, idx) {
      var blobId = 'imgblob-' + idx + '-' + img.path.hashCode();
      loadImgPreview(img, blobId);
    });
  }, 50);
}

function loadImgPreview(img, blobId) {
  var ph = document.getElementById('ph-' + blobId);
  if (!ph || !img.buffer) return;
  try {
    var mimeMap = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
    var mime = mimeMap[img.ext] || 'image/png';
    var blob = new Blob([img.buffer], { type: mime });
    var url = URL.createObjectURL(blob);
    imgBlobUrls[blobId] = url;
    var imgEl = document.createElement('img');
    imgEl.className = 'img-thumb';
    imgEl.src = url;
    imgEl.alt = '';
    imgEl.onerror = function() { ph.textContent = '❌'; };
    ph.replaceWith(imgEl);
  } catch(e) { if (ph) ph.textContent = '⚠️'; }
}

function setImgFilter(filter) {
  imgCurrentFilter = filter;
  imgCurrentPage = 1;
  var el = document.getElementById('image-scanner-section');
  renderImageGrid(el);
}

function loadMoreImages() {
  imgCurrentPage++;
  var el = document.getElementById('image-scanner-section');
  renderImageGrid(el);
}

// Simple hash for string
String.prototype.hashCode = function() {
  var h = 0;
  for (var i = 0; i < Math.min(this.length, 32); i++) {
    h = (h * 31 + this.charCodeAt(i)) & 0xffff;
  }
  return h;
};

function renderGuide() {
  var d = analysisData;
  var steps = [];
  var stepNum = 0;

  steps.push({
    title: 'Mở APK trong MT Manager',
    desc: 'Tìm file APK → giữ tay → <b>Open with APK Editor</b> (hoặc nhấn vào file rồi chọn mở bằng APK Editor).'
  });

  var archList = Object.keys(d.libArch);
  var removable = ['x86', 'x86_64', 'armeabi'];
  var toRemove = archList.filter(function(a) { return removable.includes(a); });
  if (toRemove.length > 0) {
    steps.push({
      title: 'Xoá thư viện thừa trong lib/',
      desc: 'Vào thư mục <code>lib/</code> → xoá toàn bộ các thư mục sau:<br/>' +
        '<ul>' + toRemove.map(function(a) { return '<li><code>' + a + '</code></li>'; }).join('') + '</ul>' +
        'Giữ lại: <code>arm64-v8a</code> và/hoặc <code>armeabi-v7a</code>.'
    });
  }

  var langList = Object.keys(d.langFolders);
  var keepLangs = ['values-vi', 'values-b+vi', 'values-en', 'values-en-rUS', 'values-b+en+001'];
  var removeLangs = langList.filter(function(l) { return !keepLangs.includes(l); });
  if (removeLangs.length > 0) {
    steps.push({
      title: 'Xoá gói ngôn ngữ thừa trong res/',
      desc: 'Vào <code>res/</code> → tìm các thư mục <code>values-XX</code> → giữ <code>values-vi</code>, <code>values-en</code> → xoá hết phần còn lại.<br/>' +
        'Có thể chọn nhiều thư mục cùng lúc rồi xoá cho nhanh.'
    });
  }

  if (d.mediaFiles.length > 0) {
    var topMedia = d.mediaFiles.slice(0, 3).map(function(f) { return '<code>' + f.path + '</code> (' + fmtSize(f.size) + ')'; }).join('<br/>');
    steps.push({
      title: 'Kiểm tra file media lớn',
      desc: 'Những file này chiếm nhiều dung lượng, xem có cần thiết không:<br/>' + topMedia
    });
  }

  steps.push({
    title: 'Lưu lại',
    desc: 'Sau khi xoá xong → bấm nút <b>Save</b> hoặc biểu tượng lưu ở góc màn hình MT Manager.'
  });

  steps.push({
    title: 'Ký lại APK (bắt buộc)',
    desc: 'Vào lại file APK vừa lưu → <b>Sign APK</b> → chọn <b>Sign with test key</b> → xác nhận. Bước này bắt buộc, nếu không Android sẽ không cài được.'
  });

  steps.push({
    title: 'Cài đặt APK Lite',
    desc: 'Bật <b>Cài từ nguồn không rõ</b> trong Cài đặt điện thoại → cài APK mới. Nếu đang có app cũ, cần gỡ cài đặt trước (vì khác chữ ký).'
  });

  var guideEl = document.getElementById('guide-box');
  guideEl.innerHTML = '';
  steps.forEach(function(s, i) {
    guideEl.innerHTML +=
      '<div class="guide-step">' +
        '<div class="step-num">' + (i + 1) + '</div>' +
        '<div class="step-body">' +
          '<div class="step-title">' + s.title + '</div>' +
          '<div class="step-desc">' + s.desc + '</div>' +
        '</div>' +
      '</div>';
  });
}

// ---- UTILS ----
function fmtSize(bytes) {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}
