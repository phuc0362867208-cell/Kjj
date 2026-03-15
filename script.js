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
    var totalUncompressed = 0;

    var FONT_EXTS = ['ttf','otf','woff','woff2'];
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
          var mediaExts = ['mp4','webm','avi','mkv','gif','wav','mp3','ogg','flac'];
          if (mediaExts.includes(ext) && size > 100 * 1024) {
            mediaFiles.push({ path: path, size: size, ext: ext });
          }
        }));
      }
    });

    Promise.all(promises).then(function() {
      analysisData = { folders, libArch, langFolders, mediaFiles, fontFiles, fontXmlFiles, totalUncompressed };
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
