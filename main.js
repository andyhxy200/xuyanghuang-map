// Minimal Cesium globe (no imagery; default white/blue ellipsoid)
var viewer = new Cesium.Viewer('map', {
  animation: false,
  timeline: false,
  geocoder: false,
  homeButton: false,
  sceneModePicker: false,
  baseLayerPicker: false,
  navigationHelpButton: false,
  infoBox: false,
  selectionIndicator: false,
  fullscreenButton: false,
  imageryProvider: false, // no imagery => solid ellipsoid
  terrainProvider: new Cesium.EllipsoidTerrainProvider()
});

viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(0, 20, 2.0e7) });

// Loader progress helpers
function setBootProgress(pct, hint) {
  try {
    var wrap = document.getElementById('boot-loader');
    if (!wrap) return;
    var bar = wrap.querySelector('.bar');
    if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (hint) {
      var h = wrap.querySelector('.hint');
      if (h) h.textContent = hint;
    }
  } catch(_) {}
}
function hideBootLoader() {
  var wrap = document.getElementById('boot-loader');
  if (wrap) wrap.style.display = 'none';
}

// Minimal imagery chain with progress (OSM-first, no Ion token required)
function addImageryChain() {
  try { viewer.imageryLayers.removeAll(); } catch(_) {}
  setBootProgress(10, 'Preparing base map');

  function addOSMBase(hint) {
    try {
      var provider = new Cesium.UrlTemplateImageryProvider({
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        credit: '© OpenStreetMap contributors'
      });
      var layer = viewer.imageryLayers.addImageryProvider(provider);
      setBootProgress(60, hint || 'Loading OSM tiles…');
      return layer;
    } catch (e) {
      try {
        var osm = Cesium.createOpenStreetMapImageryProvider({ url: 'https://tile.openstreetmap.org/' });
        var layer2 = viewer.imageryLayers.addImageryProvider(osm);
        setBootProgress(60, 'Loading OSM tiles…');
        return layer2;
      } catch (_) {
        return null;
      }
    }
  }

  var layer = addOSMBase();

  // Update loader based on tile progress
  try {
    var calmTimer;
    var lastRem = null;
    viewer.scene.globe.tileLoadProgressEvent.addEventListener(function(rem){
      lastRem = rem;
      if (rem === 0) {
        setBootProgress(100, 'Done');
        clearTimeout(calmTimer);
        calmTimer = setTimeout(hideBootLoader, 300);
      } else {
        // Ramp progress between 20% and ~95% based on remaining tiles
        var p = 20 + Math.max(0, Math.min(75, 75 - Math.max(0, rem - 4) * 5));
        setBootProgress(p, 'Loading tiles…');
      }
    });
    // Safety hide in case event doesn't fire (e.g., cached tiles or provider quirks)
    setTimeout(function(){
      if (document.getElementById('boot-loader')) {
        if (lastRem === null || lastRem > 0) {
          setBootProgress(95, 'Almost there…');
        }
        hideBootLoader();
      }
    }, 5000);
  } catch(_) {
    // If progress events unavailable, hide loader after a short delay
    setTimeout(function(){ hideBootLoader(); }, 2500);
  }
}

// Start with imagery chain to avoid pure blue globe
addImageryChain();

// Global variable to store current cities data and entities
var currentCities = [];
var isOpening = false;
var cityEntities = [];

// Utility: create a colored SVG pin as data URL
function makePinDataUrl(colorHex) {
  var fill = (colorHex || '#2563eb');
  var svg = 
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="48" height="48">' +
    '<defs><filter id="s" x="-50%" y="-50%" width="200%" height="200%">' +
    '<feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="rgba(0,0,0,0.35)"/></filter></defs>' +
    '<path filter="url(#s)" d="M12 2C7.58 2 4 5.58 4 10c0 5.25 8 12 8 12s8-6.75 8-12c0-4.42-3.58-8-8-8z" fill="' + fill + '" stroke="white" stroke-width="1.2"/>' +
    '<circle cx="12" cy="10.2" r="2.6" fill="white" opacity="0.9"/>' +
    '</svg>';
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function updateOverlayBounds() {
  var infoPanel = document.getElementById('info-panel');
  var overlay = document.getElementById('detail-overlay');
  if (!infoPanel || !overlay) return;
  if (infoPanel.classList.contains('hidden') || overlay.classList.contains('hidden')) return;
  var panelWidth = infoPanel.getBoundingClientRect().width;
  overlay.style.right = Math.round(panelWidth) + 'px';
}

function setOverlayImageForCity(cityName, onReady) {
  var overlay = document.getElementById('detail-overlay');
  var imgEl = document.getElementById('overlay-img');
  if (!overlay) return;
  var name = (cityName || '').toString();
  var specialMap = {
    'cape town': 'cape.jpg',
    'rio de janeiro': 'rio.jpg',
    'buenos aires': 'buenos-aires.jpg'
  };
  var lower = name.toLowerCase();
  if (specialMap[lower]) {
    var mapped = 'img/' + specialMap[lower];
    var img0 = new Image();
    img0.onload = function(){
      if (imgEl) {
        imgEl.removeAttribute('srcset');
        imgEl.src = mapped;
      }
      if (typeof onReady === 'function') onReady();
    };
    img0.onerror = function(){
      // Fall back to normal candidates if mapped image missing
      setOverlayImageForCity('__nomap__' + name, onReady); // mark to skip infinite loop
    };
    img0.src = mapped;
    return;
  }
  var dpr = (window.devicePixelRatio || 1);
  function addAll(base) {
    return [base + '.jpg', base + '.png', base + '.jpeg'];
  }
  var bases = [
    'img/' + name,
    'img/' + name.toLowerCase(),
    'img/' + name.toLowerCase().replace(/\s+/g,'-'),
    'img/' + name.toLowerCase().replace(/\s+/g,'_')
  ];
  var candidates = [];
  // Prefer @2x when DPR >= 1.5
  if (dpr >= 1.5) {
    bases.forEach(b => {
      candidates = candidates.concat(addAll(b + '@2x'));
      candidates = candidates.concat(addAll(b + '-2x'));
    });
  }
  bases.forEach(b => { candidates = candidates.concat(addAll(b)); });

  var idx = 0;
  function tryNext() {
    if (idx >= candidates.length) {
      // Fallback to default background image
      var fallback = 'bg.jpg';
      var imgf = new Image();
      imgf.onload = function(){
        if (imgEl) {
          imgEl.removeAttribute('srcset');
          imgEl.src = fallback;
        }
        if (typeof onReady === 'function') onReady();
      };
      imgf.onerror = function(){
        if (imgEl) {
          imgEl.removeAttribute('srcset');
          imgEl.src = '';
        }
      };
      imgf.src = fallback;
      return;
    }
    var url = candidates[idx++];
    var img = new Image();
    img.onload = function() {
      if (imgEl) {
        // If we loaded a @2x variant, also set srcset for future layout stability
        if (/(@2x|-2x)\.(jpg|jpeg|png)$/i.test(url)) {
          var base1x = url.replace(/(@2x|-2x)(\.(jpg|jpeg|png))$/i, '$2');
          imgEl.srcset = base1x + ' 1x, ' + url + ' 2x';
          imgEl.src = base1x;
        } else {
          imgEl.removeAttribute('srcset');
          imgEl.src = url;
        }
      }
      if (typeof onReady === 'function') onReady();
    };
    img.onerror = tryNext;
    img.src = url;
  }
  tryNext();
}

function showInfoPanel(city) {
  var infoPanel = document.getElementById('info-panel');
  var overlay = document.getElementById('detail-overlay');
  // 为避免之前绑定的捕获阶段 stopPropagation 导致按钮失效，替换 overlay 节点清空旧监听
  if (overlay && !overlay._sanitized) {
    var newOverlay = overlay.cloneNode(true);
    overlay.parentNode.replaceChild(newOverlay, overlay);
    overlay = newOverlay;
    overlay._sanitized = true;
  }
  // 绑定冒泡阶段的 stopPropagation，防止点击事件冒泡到地图
  if (overlay && !overlay._stopBound) {
    overlay.addEventListener('click', function(ev){ ev.stopPropagation(); }, false);
    overlay._stopBound = true;
  }
  var backBtn = document.getElementById('overlay-back');
  if (backBtn && !backBtn._bound) {
    backBtn.addEventListener('click', function(ev) {
      ev.stopPropagation();
      hideInfoPanel();
    }, false);
    backBtn._bound = true;
  }
  var html = '<h2>' + city.name + '</h2><table>';
  
  // Display all city data except excluded fields, ignore null/undefined/NaN values
  for (var key in city) {
    if (['name', 'lat', 'lng', 'markerNumber', 'weighted FDI'].includes(key)) continue;
    
    var value = city[key];
    // Skip null, undefined, NaN, empty string values
    if (value === null || value === undefined || value === '' || 
        (typeof value === 'number' && isNaN(value))) continue;
    
    // Format large numbers with commas
    if (typeof value === 'number' && value > 1000) {
      value = value.toLocaleString();
    }
    
    html += '<tr><th>' + key + '</th><td>' + value + '</td></tr>';
  }
  
  html += '</table>';
  
  // Dynamically add weighted FDI if it exists and is valid
  if (city['weighted FDI'] && !isNaN(city['weighted FDI'])) {
    html += "<div class='fdi-container'>";
    html += "<table><tr class='fdi-header'><th colspan='2'>Weighted FDI</th></tr>";
    html += "<tr class='fdi-value'><th colspan='2'>" + city['weighted FDI'] + "</th></tr></table>";
    html += "</div>";
    html += "<div style='height: 30px;'></div>";
  }

  infoPanel.innerHTML = html;
  // 用户方案：先加载图片，显示 Loading，图片加载好后再同时启用左右动画
  var loading = document.getElementById('loading-modal');
  if (loading) loading.style.display = 'flex';
  isOpening = true;
  // 预加载图片
  setOverlayImageForCity(city.name, function(){
    // 图片就绪后再一起打开
    // 更新右侧内容
    infoPanel.innerHTML = html;
    // 同时显示 overlay 与 panel 并执行动画
    document.body.classList.add('panel-open');
    overlay.classList.remove('hidden');
    infoPanel.classList.remove('hidden');
    requestAnimationFrame(function(){
      updateOverlayBounds();
      void overlay.offsetWidth;
      overlay.classList.add('open');
    });
    if (loading) loading.style.display = 'none';
    isOpening = false;
  });

  if (backBtn && !backBtn._bound) {
    backBtn.addEventListener('click', function() {
      hideInfoPanel();
    });
    backBtn._bound = true;
  }
}

function hideInfoPanel() {
  var infoPanel = document.getElementById('info-panel');
  var overlay = document.getElementById('detail-overlay');
  infoPanel.classList.add('hidden');
  if (overlay) {
    overlay.classList.remove('open');
    overlay.classList.add('closing');
    // Wait for transition to finish before hiding (only when closing)
    var onEnd = function(e){
      if (e && e.propertyName !== 'transform') return;
      if (!overlay.classList.contains('closing')) return; // ignore opening transition ends
      overlay.classList.add('hidden');
      overlay.classList.remove('closing');
    };
    // Use once to avoid stale handlers; older browsers ignore third param options
    try { overlay.addEventListener('transitionend', onEnd, { once: true }); }
    catch(_) { overlay.addEventListener('transitionend', function handler(e){ onEnd(e); overlay.removeEventListener('transitionend', handler); }); }
    // Fallback in case transitionend doesn't fire (e.g., display none due to media query)
    setTimeout(function(){
      if (overlay && overlay.classList.contains('closing')) {
        overlay.classList.add('hidden');
        overlay.classList.remove('closing');
      }
    }, 400);
  }
  infoPanel.classList.add('hidden');
  if (overlay) {
    overlay.classList.remove('open');
    // 简化隐藏：让动画结束后立即隐藏（无额外状态）
    var onEnd = function(e){
      if (e && e.propertyName !== 'transform') return;
      overlay.classList.add('hidden');
      overlay.removeEventListener('transitionend', onEnd);
    };
    overlay.addEventListener('transitionend', onEnd);
    setTimeout(function(){ // 兜底
      if (!overlay.classList.contains('open')) overlay.classList.add('hidden');
    }, 400);
  }
  document.body.classList.remove('panel-open');
}

// Keep overlay sized correctly on window resize when visible
window.addEventListener('resize', updateOverlayBounds);

// Function to load and display cities data
function loadCitiesData(cities) {
  // Sort cities by development index (highest first)
  cities.sort(function(a, b) {
    var aFdi = parseFloat(a['weighted FDI']) || 0;
    var bFdi = parseFloat(b['weighted FDI']) || 0;
    return bFdi - aFdi;
  });

  currentCities = cities;

  // Draw markers as pin-style billboards, and prepare for occlusion
  var now = viewer.clock.currentTime;
  cities.forEach(function(city) {
    var fdiValue = parseFloat(city['weighted FDI']) || 0;
    function colorHexByFdi(v){
      // Legend mapping: High (FDI > 50) = green, Moderate (FDI 30–50) = yellow, Low (FDI < 30) = gray
      if (v > 50) return '#006400';      // dark green
      if (v >= 30) return '#FFA500';     // orange/yellow
      return '#D3D3D3';                   // light gray
    }
    var imgUrl = makePinDataUrl(colorHexByFdi(fdiValue));
    var cart = Cesium.Cartesian3.fromDegrees(city.lng, city.lat);
    var ent = viewer.entities.add({
      position: cart,
      name: city.name,
      billboard: {
        image: imgUrl,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        scale: 1.0,
        heightReference: Cesium.HeightReference.NONE,
        pixelOffset: new Cesium.Cartesian2(0, 0)
      }
    });
    ent.cityData = city;
    ent._cart = cart; // cache for occlusion test
    cityEntities.push(ent);
  });

  // Click picking
  var handler = viewer._cityClickHandler;
  if (!handler) {
    handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    viewer._cityClickHandler = handler;
  } else {
    handler.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_CLICK);
  }
  handler.setInputAction(function(click) {
    var picked = viewer.scene.pick(click.position);
    if (Cesium.defined(picked) && picked.id && picked.id.cityData) {
      showInfoPanel(picked.id.cityData);
    } else {
      hideInfoPanel();
    }
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
}

// Hide pins that are behind the globe; show only when facing camera
(function enableOcclusionHiding(){
  var ellipsoid = viewer.scene.globe.ellipsoid;
  var occluder;
  viewer.scene.postRender.addEventListener(function(){
    if (cityEntities.length === 0) return;
    var camPos = viewer.scene.camera.positionWC;
    occluder = occluder || new Cesium.EllipsoidalOccluder(ellipsoid, camPos);
    occluder.cameraPosition = camPos;
    for (var i = 0; i < cityEntities.length; i++) {
      var ent = cityEntities[i];
      if (!ent || !ent.billboard) continue;
      var pos = ent._cart || ent.position.getValue(viewer.clock.currentTime);
      var visible = occluder.isPointVisible(pos);
      ent.billboard.show = !!visible;
    }
  });
})();

// Function to handle Excel file upload
function handleExcelUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
      
      window.excelParser.parseData(jsonData);
      const cities = window.excelParser.getCities();
      
      console.log('Excel file uploaded and parsed successfully:', cities.length, 'cities found');
      loadCitiesData(cities);
      
      // Hide upload control after successful load
      const uploadControl = document.getElementById('upload-control');
      if (uploadControl) {
        uploadControl.style.display = 'none';
      }
      
    } catch (error) {
      console.error('Error parsing uploaded Excel file:', error);
      alert('Error parsing Excel file: ' + error.message);
    }
  };
  reader.readAsArrayBuffer(file);
}

// Try to load inline data first, then JSON file, then Excel file, then show upload option
async function loadData() {
  try {
    // First try to load inline data
    if (window.INLINE_DATA && window.INLINE_DATA.length > 0) {
      try {
        window.excelParser.parseData(window.INLINE_DATA);
        const cities = window.excelParser.getCities();
        
        if (cities.length > 0) {
          loadCitiesData(cities);
          return;
        }
      } catch (inlineError) {
        console.warn('Failed to load inline data:', inlineError);
      }
    }
    
    // Fallback to data.json (converted from Excel)
    try {
      const jsonResponse = await fetch('data.json');
      
      if (jsonResponse.ok) {
        const jsonData = await jsonResponse.json();
        window.excelParser.parseData(jsonData);
        const cities = window.excelParser.getCities();
        
        if (cities.length > 0) {
          loadCitiesData(cities);
          return;
        }
      }
    } catch (jsonError) {
      console.log('data.json not found, trying data.xlsx...');
    }
    
    // Fallback to Excel file
    const checkResponse = await fetch('data.xlsx', { method: 'HEAD' });
    
    if (checkResponse.ok) {
      const cities = await window.excelParser.loadExcelFromRepo('data.xlsx');
      if (cities.length > 0) {
        loadCitiesData(cities);
        return;
      }
    }
    
    throw new Error('No data sources accessible');
    
  } catch (error) {
    console.error('Failed to load data files:', error);
    showUploadControl();
  }
}

// Show upload control for manual file selection
function showUploadControl() {
  let uploadControl = document.getElementById('upload-control');
  if (!uploadControl) {
    uploadControl = document.createElement('div');
    uploadControl.id = 'upload-control';
    uploadControl.style.cssText = `
      position: absolute;
      top: 24px;
      right: 24px;
      z-index: 1000;
      background: rgba(255, 255, 255, 0.98);
      padding: 16px;
      border-radius: 12px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.1);
      backdrop-filter: blur(8px);
      border: 1px solid rgba(255, 255, 255, 0.2);
    `;
    uploadControl.innerHTML = `
      <label for="excel-upload" style="
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 12px 16px;
        background: #2563eb;
        color: white;
        border-radius: 8px;
        cursor: pointer;
        font-size: 14px;
        font-weight: 600;
        transition: all 0.3s ease;
      " onmouseover="this.style.background='#1d4ed8'" onmouseout="this.style.background='#2563eb'">
        📊 Upload data.xlsx
      </label>
      <input type="file" id="excel-upload" accept=".xlsx,.xls" style="display: none;">
      <div style="margin-top: 8px; font-size: 12px; color: #6b7280;">
        Select the data.xlsx file from your computer
      </div>
    `;
    document.body.appendChild(uploadControl);
    
    document.getElementById('excel-upload').addEventListener('change', handleExcelUpload);
  }
  uploadControl.style.display = 'block';
}

// Initialize data loading when page loads
function initializeMap() {
  if (window.excelParser) {
    loadData();
  } else {
    setTimeout(initializeMap, 100);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeMap);
} else {
  initializeMap();
}