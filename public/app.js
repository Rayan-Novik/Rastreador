/**
 * GPS REALTIME TRACKER - DASHBOARD SCRIPT
 * Gerencia mapa Leaflet, conexão Socket.io e telemetria
 */

// Configuração da URL do Backend (carrega do localStorage se estiver na Vercel ou usa origem atual)
const DEFAULT_BACKEND = window.location.origin;
let backendUrl = localStorage.getItem('gps_backend_url') || DEFAULT_BACKEND;

// Elementos DOM
const connectionBadge = document.getElementById('connectionBadge');
const connectionText = document.getElementById('connectionText');
const deviceSelect = document.getElementById('deviceSelect');
const deviceCountBadge = document.getElementById('deviceCountBadge');
const statusIndicator = document.getElementById('statusIndicator');

const hudLastUpdate = document.getElementById('hudLastUpdate');
const hudTimeAgo = document.getElementById('hudTimeAgo');
const hudSpeed = document.getElementById('hudSpeed');
const hudMovingState = document.getElementById('hudMovingState');
const hudBattery = document.getElementById('hudBattery');
const hudBatteryState = document.getElementById('hudBatteryState');
const hudAccuracy = document.getElementById('hudAccuracy');
const hudAccuracyLevel = document.getElementById('hudAccuracyLevel');
const hudHeading = document.getElementById('hudHeading');
const hudCoords = document.getElementById('hudCoords');
const hudAltitude = document.getElementById('hudAltitude');

const btnFollow = document.getElementById('btnFollow');
const btnToggleTrail = document.getElementById('btnToggleTrail');
const btnOpenMaps = document.getElementById('btnOpenMaps');
const btnClearTrail = document.getElementById('btnClearTrail');
const btnRecenterFloat = document.getElementById('btnRecenterFloat');
const btnLayerToggle = document.getElementById('btnLayerToggle');
const toast = document.getElementById('toast');
const toastMsg = document.getElementById('toastMsg');

// Modal Config
const configModal = document.getElementById('configModal');
const btnConfigModal = document.getElementById('btnConfigModal');
const btnCancelConfig = document.getElementById('btnCancelConfig');
const btnSaveConfig = document.getElementById('btnSaveConfig');
const backendUrlInput = document.getElementById('backendUrlInput');

// Estados
let currentDeviceId = null;
let devicesMap = new Map();
let autoFollow = true;
let showTrail = true;
let map, marker, accuracyCircle, routePolyline;
let activeTileLayer;
let currentLayerIndex = 0;
let routeCoordinates = [];

// Provedores de Tiles do Mapa (100% Livres, Sem Exigência de API Key e Sem Marcas D'água)
const tileProviders = [
  {
    name: 'OpenStreetMap (Padrão)',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  },
  {
    name: 'Satélite Real (ArcGIS ESRI)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community'
  },
  {
    name: 'Ruas & Cidades (ArcGIS ESRI)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ, TomTom, Intermap, iPC, USGS, FAO, NPS, NRCAN, GeoBase, Kadaster NL, Ordnance Survey, Esri Japan, METI, Esri China (Hong Kong), and the GIS User Community'
  },
  {
    name: 'Topográfico (OpenTopoMap)',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, <a href="http://viewfinderpanoramas.org">SRTM</a> | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a>'
  }
];

/**
 * Inicialização do Mapa Leaflet
 */
function initMap() {
  // Posição inicial padrão (Brasil central ou última posição conhecida)
  const defaultPos = [-15.7801, -47.9292]; // Brasília

  map = L.map('map', {
    zoomControl: true,
    attributionControl: false
  }).setView(defaultPos, 5);

  activeTileLayer = L.tileLayer(tileProviders[0].url, {
    maxZoom: 19,
    subdomains: ['a', 'b', 'c'],
    attribution: tileProviders[0].attribution
  }).addTo(map);

  // Ícone animado personalizado para o GPS do celular
  const pulseIcon = L.divIcon({
    className: 'custom-gps-marker',
    html: `
      <div class="marker-pulse"></div>
      <div class="marker-inner" id="markerHead"></div>
    `,
    iconSize: [36, 36],
    iconAnchor: [18, 18]
  });

  marker = L.marker(defaultPos, { icon: pulseIcon }).addTo(map);

  // Círculo de precisão do GPS (em metros)
  accuracyCircle = L.circle(defaultPos, {
    radius: 10,
    color: '#38bdf8',
    fillColor: '#38bdf8',
    fillOpacity: 0.15,
    weight: 1
  }).addTo(map);

  // Polylinha para trilha de rota percorrida
  routePolyline = L.polyline([], {
    color: '#38bdf8',
    weight: 4,
    opacity: 0.8,
    smoothFactor: 1
  }).addTo(map);

  // Ao arrastar o mapa manualmente, desativa temporariamente o autoFollow
  map.on('dragstart', () => {
    autoFollow = false;
    btnFollow.classList.remove('btn-primary');
    btnFollow.classList.add('btn-secondary');
  });

  // Clique no mapa para posicionar Loja / Zona de Entrega
  map.on('click', (e) => {
    if (isSelectingZoneLocation) {
      handleMapZoneSelected(e.latlng.lat, e.latlng.lng);
    }
  });
}

/**
 * Alternar camada visual do mapa
 */
function cycleMapLayer() {
  currentLayerIndex = (currentLayerIndex + 1) % tileProviders.length;
  const nextProvider = tileProviders[currentLayerIndex];
  map.removeLayer(activeTileLayer);
  activeTileLayer = L.tileLayer(nextProvider.url, {
    maxZoom: 19,
    subdomains: ['a', 'b', 'c'],
    attribution: nextProvider.attribution
  }).addTo(map);
  showToast(`Mapa alterado: ${nextProvider.name}`);
}

/**
 * Exibe notificação temporária
 */
function showToast(msg) {
  toastMsg.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3500);
}

/**
 * Atualiza o HUD com dados de telemetria
 */
function updateHUD(dev) {
  if (!dev) return;

  // Status online / offline
  const isOnline = dev.status === 'online';
  statusIndicator.innerHTML = isOnline ? '● Online' : '○ Offline';
  statusIndicator.style.color = isOnline ? 'var(--accent-green)' : 'var(--accent-rose)';

  // Data / Hora
  if (dev.last_updated) {
    const d = new Date(dev.last_updated);
    hudLastUpdate.textContent = d.toLocaleTimeString('pt-BR') + ' ' + d.toLocaleDateString('pt-BR');
    
    const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec < 10) {
      hudTimeAgo.textContent = 'Agora mesmo (tempo real)';
    } else if (diffSec < 60) {
      hudTimeAgo.textContent = `Há ${diffSec} segundos atrás`;
    } else {
      hudTimeAgo.textContent = `Há ${Math.floor(diffSec / 60)} min atrás`;
    }
  }

  // Velocidade (converte m/s para km/h se necessário)
  let speedKmH = 0;
  if (dev.last_speed !== null && dev.last_speed !== undefined) {
    speedKmH = Math.round(dev.last_speed * 3.6);
  }
  hudSpeed.innerHTML = `${speedKmH} <small style="font-size:0.75rem; font-weight:normal;">km/h</small>`;
  hudMovingState.textContent = speedKmH > 3 ? '⚡ Em movimento' : '🅿️ Parado';

  // Bateria
  if (dev.last_battery !== null && dev.last_battery !== undefined) {
    hudBattery.textContent = `${dev.last_battery}%`;
    hudBatteryState.textContent = dev.last_battery <= 20 ? '⚠️ Bateria Fraca' : 'Bateria OK';
  } else {
    hudBattery.textContent = '-- %';
    hudBatteryState.textContent = 'Sem sensor';
  }

  // Precisão
  if (dev.last_accuracy !== null && dev.last_accuracy !== undefined) {
    const acc = Math.round(dev.last_accuracy);
    hudAccuracy.textContent = `± ${acc} m`;
    if (acc <= 10) hudAccuracyLevel.textContent = '🎯 Excelente (GPS Satélite)';
    else if (acc <= 30) hudAccuracyLevel.textContent = '🟡 Média precisão';
    else hudAccuracyLevel.textContent = '🟠 Baixa precisão (Torre/WiFi)';
  } else {
    hudAccuracy.textContent = '-- m';
  }

  // Direção / Ângulo da bússola
  if (dev.last_heading !== null && dev.last_heading !== undefined && !isNaN(dev.last_heading)) {
    const heading = Math.round(dev.last_heading);
    hudHeading.textContent = `${heading}°`;
  } else {
    hudHeading.textContent = '-- °';
  }

  // Coordenadas
  if (dev.last_latitude && dev.last_longitude) {
    hudCoords.textContent = `${dev.last_latitude.toFixed(6)}, ${dev.last_longitude.toFixed(6)}`;
  }

  // Altitude
  if (dev.last_altitude !== null && dev.last_altitude !== undefined) {
    hudAltitude.textContent = `Altitude: ${Math.round(dev.last_altitude)} m`;
  } else {
    hudAltitude.textContent = 'Altitude: --';
  }
}

/**
 * Move o marcador no mapa suavemente com Filtro de Deslocamento Mínimo
 */
function updateMapLocation(lat, lng, accuracy, heading) {
  const newLatLng = new L.LatLng(lat, lng);

  marker.setLatLng(newLatLng);
  accuracyCircle.setLatLng(newLatLng);
  if (accuracy) {
    accuracyCircle.setRadius(accuracy);
  }

  // Verifica se o ponto realmente teve deslocamento significativo antes de adicionar à linha da rota
  if (routeCoordinates.length > 0) {
    const lastPoint = routeCoordinates[routeCoordinates.length - 1];
    const distMeters = map.distance(lastPoint, newLatLng);

    // Se o celular se moveu menos de 10 metros, não cria zigue-zague na linha
    if (distMeters >= 10) {
      routeCoordinates.push(newLatLng);
      if (showTrail) {
        routePolyline.setLatLngs(routeCoordinates);
      }
    }
  } else {
    routeCoordinates.push(newLatLng);
    if (showTrail) {
      routePolyline.setLatLngs(routeCoordinates);
    }
  }

  if (autoFollow) {
    map.panTo(newLatLng, { animate: true, duration: 1 });
    if (map.getZoom() < 16) {
      map.setZoom(17);
    }
  }
}

/**
 * Carrega a rota/histórico de um dispositivo (com filtro de pontos estáticos)
 */
async function loadDeviceHistory(deviceId) {
  try {
    const res = await fetch(`${backendUrl}/api/devices/${deviceId}/history?limit=300`);
    const data = await res.json();
    if (data.success && Array.isArray(data.history)) {
      const filtered = [];
      data.history.forEach(pt => {
        const p = new L.LatLng(pt.latitude, pt.longitude);
        if (filtered.length === 0) {
          filtered.push(p);
        } else {
          const prev = filtered[filtered.length - 1];
          // Só desenha se houver pelo menos 10m de distância entre pontos
          if (map.distance(prev, p) >= 10) {
            filtered.push(p);
          }
        }
      });

      routeCoordinates = filtered;
      if (showTrail) {
        routePolyline.setLatLngs(routeCoordinates);
      }
    }
  } catch (err) {
    console.error('Erro ao carregar histórico:', err);
  }
}

/**
 * Conexão Socket.IO com o backend
 */
let socket;
function setupSocket() {
  connectionBadge.className = 'server-badge offline';
  connectionText.textContent = 'Conectando...';

  // Se a biblioteca do socket.io falhar (por exemplo, na Vercel carregando de domínio cruzado sem script local)
  if (typeof io === 'undefined') {
    const script = document.createElement('script');
    script.src = 'https://cdn.socket.io/4.8.1/socket.io.min.js';
    script.onload = () => connectSocket();
    document.head.appendChild(script);
  } else {
    connectSocket();
  }
}

function connectSocket() {
  if (socket) socket.disconnect();

  console.log('Conectando ao backend Socket.IO:', backendUrl);
  socket = io(backendUrl, {
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 10,
    timeout: 10000
  });

  socket.on('connect', () => {
    connectionBadge.className = 'server-badge';
    connectionText.textContent = 'Online 24/7';
    showToast('Conectado ao servidor de rastreamento');
    fetchDevicesList();
  });

  socket.on('disconnect', () => {
    connectionBadge.className = 'server-badge offline';
    connectionText.textContent = 'Desconectado';
  });

  socket.on('connect_error', (err) => {
    connectionBadge.className = 'server-badge offline';
    connectionText.textContent = 'Erro Conexão';
    console.warn('Erro ao conectar ao socket:', err.message);
  });

  // Lista inicial de dispositivos recebida
  socket.on('devices_list', (devices) => {
    renderDevicesList(devices);
  });

  // Atualização em tempo real de uma localização
  socket.on('location_update', ({ device, location }) => {
    devicesMap.set(device.id, device);

    // Se for o dispositivo selecionado ou o primeiro recebido
    if (!currentDeviceId || currentDeviceId === device.id) {
      if (!currentDeviceId) {
        currentDeviceId = device.id;
      }
      updateHUD(device);
      updateMapLocation(location.latitude, location.longitude, location.accuracy, location.heading);
    }

    renderDevicesSelect();
  });

  socket.on('device_history_cleared', ({ deviceId }) => {
    if (deviceId === currentDeviceId) {
      routeCoordinates = [];
      routePolyline.setLatLngs([]);
      showToast('Histórico do dispositivo foi limpo');
    }
  });

  // Zonas de Entrega / Lojas de Clientes (Geofencing)
  socket.on('zones_list', (list) => {
    updateZones(list);
  });

  socket.on('zones_updated', (list) => {
    updateZones(list);
  });

  socket.on('zone:alert', (alertData) => {
    showZoneAlertBanner(alertData);
  });

  // Escutar eventos do WhatsApp Zapo
  attachWhatsAppSocketListeners(socket);
}

/**
 * Busca lista de dispositivos via REST
 */
async function fetchDevicesList() {
  try {
    const res = await fetch(`${backendUrl}/api/devices`);
    const data = await res.json();
    if (data.success) {
      renderDevicesList(data.devices);
    }
  } catch (err) {
    console.error('Erro ao buscar dispositivos:', err);
  }
}

/**
 * Atualiza o seletor dropdown de dispositivos
 */
function renderDevicesList(devices) {
  devicesMap.clear();
  devices.forEach(d => devicesMap.set(d.id, d));
  renderDevicesSelect();
}

function renderDevicesSelect() {
  const devices = Array.from(devicesMap.values());
  deviceCountBadge.textContent = `${devices.length} dispositivo(s)`;

  if (devices.length === 0) {
    deviceSelect.innerHTML = '<option value="" disabled selected>Aguardando celular transmitir...</option>';
    return;
  }

  deviceSelect.innerHTML = devices.map(d => `
    <option value="${d.id}" ${d.id === currentDeviceId ? 'selected' : ''}>
      ${d.name || d.id} (${d.status === 'online' ? '🟢 Online' : '⚪ Offline'})
    </option>
  `).join('');

  if (!currentDeviceId && devices.length > 0) {
    selectDevice(devices[0].id);
  }
}

function selectDevice(id) {
  currentDeviceId = id;
  const dev = devicesMap.get(id);
  if (dev) {
    updateHUD(dev);
    if (dev.last_latitude && dev.last_longitude) {
      updateMapLocation(dev.last_latitude, dev.last_longitude, dev.last_accuracy, dev.last_heading);
    }
    loadDeviceHistory(id);
  }
}

// Event Listeners
deviceSelect.addEventListener('change', (e) => {
  selectDevice(e.target.value);
});

btnFollow.addEventListener('click', () => {
  autoFollow = true;
  btnFollow.classList.add('btn-primary');
  btnFollow.classList.remove('btn-secondary');
  if (currentDeviceId && devicesMap.get(currentDeviceId)) {
    const dev = devicesMap.get(currentDeviceId);
    if (dev.last_latitude && dev.last_longitude) {
      map.setView([dev.last_latitude, dev.last_longitude], 17);
    }
  }
  showToast('Centralização automática ativada');
});

btnRecenterFloat.addEventListener('click', () => {
  btnFollow.click();
});

btnToggleTrail.addEventListener('click', () => {
  showTrail = !showTrail;
  if (showTrail) {
    routePolyline.setLatLngs(routeCoordinates);
    btnToggleTrail.innerHTML = '<i class="fa-solid fa-route"></i> Ocultar Rota Percorrida';
    showToast('Rota percorrida visível');
  } else {
    routePolyline.setLatLngs([]);
    btnToggleTrail.innerHTML = '<i class="fa-solid fa-route"></i> Mostrar Rota Percorrida';
    showToast('Rota percorrida oculta');
  }
});

btnOpenMaps.addEventListener('click', () => {
  if (!currentDeviceId) return;
  const dev = devicesMap.get(currentDeviceId);
  if (dev && dev.last_latitude && dev.last_longitude) {
    const url = `https://www.google.com/maps?q=${dev.last_latitude},${dev.last_longitude}`;
    window.open(url, '_blank');
  } else {
    alert('Nenhuma coordenada disponível no momento.');
  }
});

btnClearTrail.addEventListener('click', async () => {
  if (!currentDeviceId) return;
  if (!confirm('Deseja realmente apagar o histórico de percurso deste celular?')) return;

  try {
    const res = await fetch(`${backendUrl}/api/devices/${currentDeviceId}/history`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) {
      routeCoordinates = [];
      routePolyline.setLatLngs([]);
      showToast('Histórico excluído com sucesso');
    }
  } catch (err) {
    alert('Erro ao apagar histórico: ' + err.message);
  }
});

btnLayerToggle.addEventListener('click', cycleMapLayer);

// Modal Configuração Backend
btnConfigModal.addEventListener('click', () => {
  backendUrlInput.value = backendUrl;
  configModal.classList.add('open');
});

btnCancelConfig.addEventListener('click', () => {
  configModal.classList.remove('open');
});

btnSaveConfig.addEventListener('click', () => {
  let val = backendUrlInput.value.trim();
  if (val) {
    if (!val.startsWith('http://') && !val.startsWith('https://')) {
      val = 'http://' + val;
    }
    // Remove trailing slash
    val = val.replace(/\/$/, '');
    backendUrl = val;
    localStorage.setItem('gps_backend_url', val);
    configModal.classList.remove('open');
    showToast(`Conectando a: ${backendUrl}`);
    setupSocket();
  }
});

// ==========================================
// MÓDULO WHATSAPP ZAPO (ATENDIMENTO & APAGADAS)
// ==========================================
const btnOpenWhatsApp = document.getElementById('btnOpenWhatsApp');
const whatsappModal = document.getElementById('whatsappModal');
const btnCloseWhatsApp = document.getElementById('btnCloseWhatsApp');
const btnWaLogout = document.getElementById('btnWaLogout');
const waStatusText = document.getElementById('waStatusText');
const waQrSection = document.getElementById('waQrSection');
const waQrImg = document.getElementById('waQrImg');
const waChatSection = document.getElementById('waChatSection');
const waConversationsList = document.getElementById('waConversationsList');
const waMessagesList = document.getElementById('waMessagesList');
const waCurrentContactName = document.getElementById('waCurrentContactName');
const waCurrentContactJid = document.getElementById('waCurrentContactJid');
const waDeletedBadge = document.getElementById('waDeletedBadge');
const waSendForm = document.getElementById('waSendForm');
const waMsgInput = document.getElementById('waMsgInput');
const btnNewChat = document.getElementById('btnNewChat');

let waCurrentChatJid = null;
let waConversations = [];

btnOpenWhatsApp.addEventListener('click', () => {
  whatsappModal.classList.add('open');
  fetchWhatsAppStatus();
  fetchWhatsAppConversations();
});

btnCloseWhatsApp.addEventListener('click', () => {
  whatsappModal.classList.remove('open');
});

async function fetchWhatsAppStatus() {
  try {
    const res = await fetch(`${backendUrl}/api/whatsapp/status`);
    const data = await res.json();
    if (data.success) {
      updateWhatsAppUI(data);
    }
  } catch (err) {
    console.error('Erro ao buscar status do WhatsApp:', err);
  }
}

async function fetchWhatsAppConversations() {
  try {
    const res = await fetch(`${backendUrl}/api/whatsapp/conversations`);
    const data = await res.json();
    if (data.success && Array.isArray(data.conversations)) {
      waConversations = data.conversations;
      renderConversationsList();
      if (waCurrentChatJid) {
        renderCurrentChatMessages();
      }
    }
  } catch (err) {
    console.error('Erro ao buscar conversas:', err);
  }
}

function updateWhatsAppUI(data) {
  if (data.status === 'connected') {
    waStatusText.innerHTML = `<span style="color:var(--accent-green)">● Conectado (${data.me || 'WhatsApp'})</span>`;
    waQrSection.style.display = 'none';
    waChatSection.style.display = 'flex';
  } else if (data.status === 'qrcode' && data.qr) {
    waStatusText.innerHTML = `<span style="color:var(--accent-amber)">● Escaneie o QR Code</span>`;
    waQrImg.src = data.qr;
    waQrSection.style.display = 'flex';
    waChatSection.style.display = 'none';
  } else {
    waStatusText.innerHTML = `<span style="color:var(--accent-rose)">● Desconectado / Conectando...</span>`;
    waQrSection.style.display = 'none';
    waChatSection.style.display = 'flex';
  }
}

function renderConversationsList() {
  if (waConversations.length === 0) {
    waConversationsList.innerHTML = '<div style="color:var(--text-muted); font-size:0.75rem; text-align:center; padding:15px;">Nenhuma conversa recente</div>';
    return;
  }

  waConversationsList.innerHTML = waConversations.map(c => {
    const isSelected = c.chatJid === waCurrentChatJid;
    const phone = c.chatJid.replace('@s.whatsapp.net', '');
    return `
      <div class="wa-chat-item ${isSelected ? 'active' : ''}" onclick="selectWhatsAppChat('${c.chatJid}')" style="padding:10px; border-radius:8px; cursor:pointer; background: ${isSelected ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255,255,255,0.03)'}; border: 1px solid ${isSelected ? 'var(--accent-blue)' : 'transparent'};">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div style="font-weight:600; font-size:0.85rem; color:#fff;">${c.senderName || phone}</div>
          ${c.hasDeleted ? '<span style="color:var(--accent-rose); font-size:0.7rem;" title="Contém mensagens apagadas"><i class="fa-solid fa-eye-slash"></i></span>' : ''}
        </div>
        <div style="font-size:0.75rem; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:3px;">
          ${c.lastMessage}
        </div>
      </div>
    `;
  }).join('');
}

window.selectWhatsAppChat = function(jid) {
  waCurrentChatJid = jid;
  const chat = waConversations.find(c => c.chatJid === jid);
  if (chat) {
    waCurrentContactName.textContent = chat.senderName || chat.chatJid.replace('@s.whatsapp.net', '');
    waCurrentContactJid.textContent = chat.chatJid;
    waDeletedBadge.style.display = chat.hasDeleted ? 'inline-block' : 'none';
  }
  renderConversationsList();
  renderCurrentChatMessages();
};

function renderCurrentChatMessages() {
  if (!waCurrentChatJid) return;
  const chat = waConversations.find(c => c.chatJid === waCurrentChatJid);
  if (!chat || !chat.messages || chat.messages.length === 0) {
    waMessagesList.innerHTML = '<div style="color:var(--text-muted); font-size:0.85rem; text-align:center; margin-top:40px;">Sem mensagens nesta conversa</div>';
    return;
  }

  waMessagesList.innerHTML = chat.messages.map(m => {
    const isMe = m.fromMe;
    const isDeleted = m.deleted;
    const time = new Date(m.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    return `
      <div style="display:flex; justify-content: ${isMe ? 'flex-end' : 'flex-start'};">
        <div style="max-width:75%; padding:10px 14px; border-radius:12px; background: ${isMe ? 'linear-gradient(135deg, #0284c7, #0369a1)' : '#1e293b'}; color:#fff; border: 1px solid ${isDeleted ? 'var(--accent-rose)' : 'var(--border-color)'};">
          ${isDeleted ? `
            <div style="background: rgba(244,63,94,0.25); color: #fca5a5; font-size: 0.72rem; padding: 2px 6px; border-radius: 4px; margin-bottom: 5px; font-weight: bold; display: inline-flex; align-items:center; gap:4px;">
              <i class="fa-solid fa-triangle-exclamation"></i> Mensagem Apagada pelo Cliente (Salva na Zapo)
            </div>
          ` : ''}
          <div style="font-size: 0.9rem; word-break: break-word;">${escapeHtml(m.text)}</div>
          <div style="font-size: 0.68rem; color: rgba(255,255,255,0.6); text-align: right; margin-top: 4px;">
            ${time} ${isMe ? '✓✓' : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');

  waMessagesList.scrollTop = waMessagesList.scrollHeight;
}

function escapeHtml(text) {
  if (!text) return '';
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

waSendForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = waMsgInput.value.trim();
  if (!text) return;
  if (!waCurrentChatJid) {
    alert('Selecione ou inicie uma conversa primeiro!');
    return;
  }

  try {
    const res = await fetch(`${backendUrl}/api/whatsapp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: waCurrentChatJid, text })
    });
    const data = await res.json();
    if (data.success) {
      waMsgInput.value = '';
      fetchWhatsAppConversations();
    } else {
      alert('Erro ao enviar mensagem: ' + data.error);
    }
  } catch (err) {
    alert('Erro de conexão: ' + err.message);
  }
});

btnNewChat.addEventListener('click', () => {
  const number = prompt('Digite o número do WhatsApp com DDD (Ex: 5511999999999):');
  if (number) {
    const clean = number.replace(/\D/g, '');
    const jid = `${clean}@s.whatsapp.net`;
    selectWhatsAppChat(jid);
    if (!waConversations.some(c => c.chatJid === jid)) {
      waConversations.unshift({
        chatJid: jid,
        senderName: clean,
        lastMessage: 'Nova conversa iniciada',
        lastTimestamp: new Date().toISOString(),
        hasDeleted: false,
        messages: []
      });
      renderConversationsList();
      renderCurrentChatMessages();
    }
  }
});

btnWaLogout.addEventListener('click', async () => {
  if (!confirm('Deseja realmente desconectar o WhatsApp da Zapo?')) return;
  try {
    await fetch(`${backendUrl}/api/whatsapp/logout`, { method: 'POST' });
    showToast('WhatsApp desconectado!');
    fetchWhatsAppStatus();
  } catch (err) {
    alert('Erro ao deslogar: ' + err.message);
  }
});

// Eventos de Tempo Real do WhatsApp via Socket.IO
function attachWhatsAppSocketListeners(s) {
  if (!s) return;
  s.on('whatsapp:status', (data) => {
    updateWhatsAppUI(data);
  });

  s.on('whatsapp:message', (msg) => {
    fetchWhatsAppConversations();
    showToast(`WhatsApp: Nova mensagem de ${msg.sender}`);
  });

  s.on('whatsapp:message_deleted', (data) => {
    fetchWhatsAppConversations();
    showToast(`⚠️ WhatsApp: Mensagem apagada foi salva!`);
  });
}

// ==========================================
// MÓDULO DE ZONAS / LOJAS (GEOFENCING)
// ==========================================
const btnAddZone = document.getElementById('btnAddZone');
const zoneModal = document.getElementById('zoneModal');
const btnCloseZoneModal = document.getElementById('btnCloseZoneModal');
const tabNewZone = document.getElementById('tabNewZone');
const tabListZones = document.getElementById('tabListZones');
const zoneFormSection = document.getElementById('zoneFormSection');
const zoneListSection = document.getElementById('zoneListSection');
const zonesCount = document.getElementById('zonesCount');
const zoneForm = document.getElementById('zoneForm');
const zoneIdInput = document.getElementById('zoneId');
const zoneNameInput = document.getElementById('zoneName');
const zoneLatInput = document.getElementById('zoneLat');
const zoneLngInput = document.getElementById('zoneLng');
const btnPickOnMap = document.getElementById('btnPickOnMap');
const zoneRadiusInput = document.getElementById('zoneRadius');
const zonePhoneInput = document.getElementById('zonePhone');
const zoneCustomerNameInput = document.getElementById('zoneCustomerName');
const zoneNotifyEnterInput = document.getElementById('zoneNotifyEnter');
const zoneEnterMsgInput = document.getElementById('zoneEnterMsg');
const zoneNotifyExitInput = document.getElementById('zoneNotifyExit');
const zoneExitMsgInput = document.getElementById('zoneExitMsg');
const btnCancelZoneForm = document.getElementById('btnCancelZoneForm');
const zonesListContainer = document.getElementById('zonesListContainer');

const zoneSelectionBanner = document.getElementById('zoneSelectionBanner');
const btnCancelZoneSelection = document.getElementById('btnCancelZoneSelection');
const zoneAlertBanner = document.getElementById('zoneAlertBanner');
const btnCloseZoneAlert = document.getElementById('btnCloseZoneAlert');
const zoneAlertTitle = document.getElementById('zoneAlertTitle');
const zoneAlertDesc = document.getElementById('zoneAlertDesc');

let zones = [];
let zoneLayers = new Map(); // zoneId => { circle, marker }
let isSelectingZoneLocation = false;
let zoneAlertTimeout = null;

// Áudio de Alerta (Sintetizador Web Audio API nativo)
function playZoneAlertSound(type) {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'enter') {
      // Bip alegre de chegada
      osc.type = 'sine';
      osc.frequency.setValueAtTime(659.25, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } else {
      // Bip de saída (a caminho)
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.setValueAtTime(698.46, ctx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.35, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
      osc.start();
      osc.stop(ctx.currentTime + 0.41);
    }
  } catch (e) {
    console.warn('Alerta sonoro:', e.message);
  }
}

function showZoneAlertBanner(data) {
  playZoneAlertSound(data.type);
  if (!zoneAlertBanner) return;

  if (data.type === 'enter') {
    zoneAlertBanner.className = 'zone-alert-banner';
    zoneAlertTitle.textContent = `🛵 CHEGOU NA LOJA / CLIENTE!`;
    zoneAlertDesc.textContent = `${data.device ? data.device.name : 'Entregador'} chegou em "${data.zone.name}" (${Math.round(data.distance || 0)}m).`;
  } else {
    zoneAlertBanner.className = 'zone-alert-banner exit';
    zoneAlertTitle.textContent = `🚀 SAIU PARA ENTREGA!`;
    zoneAlertDesc.textContent = `${data.device ? data.device.name : 'Entregador'} saiu de "${data.zone.name}" e está a caminho com o pedido!`;
  }

  zoneAlertBanner.style.display = 'flex';

  if (zoneAlertTimeout) clearTimeout(zoneAlertTimeout);
  zoneAlertTimeout = setTimeout(() => {
    zoneAlertBanner.style.display = 'none';
  }, 12000);
}

if (btnCloseZoneAlert) {
  btnCloseZoneAlert.addEventListener('click', () => {
    zoneAlertBanner.style.display = 'none';
  });
}

function updateZones(newZones) {
  if (Array.isArray(newZones)) {
    zones = newZones;
  }
  if (zonesCount) zonesCount.textContent = zones.length;
  renderZoneLayers();
  renderZonesList();
}

function renderZoneLayers() {
  if (!map) return;

  // Remove zonas antigas do mapa
  zoneLayers.forEach(({ circle, marker }) => {
    if (circle) map.removeLayer(circle);
    if (marker) map.removeLayer(marker);
  });
  zoneLayers.clear();

  // Adiciona novas zonas
  zones.forEach(z => {
    const circle = L.circle([z.latitude, z.longitude], {
      radius: z.radius || 150,
      color: '#10b981',
      fillColor: '#10b981',
      fillOpacity: 0.18,
      weight: 2,
      dashArray: '5, 5'
    }).addTo(map);

    const storeIcon = L.divIcon({
      className: 'store-custom-marker',
      html: `<div class="store-map-icon" title="${z.name}"><i class="fa-solid fa-store"></i></div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16]
    });

    const marker = L.marker([z.latitude, z.longitude], { icon: storeIcon }).addTo(map);

    marker.bindPopup(`
      <div style="color: #0f172a; min-width: 200px; font-family: sans-serif;">
        <div style="font-weight: bold; font-size: 1rem; color: #047857; margin-bottom: 4px;">
          <i class="fa-solid fa-store"></i> ${z.name}
        </div>
        <div style="font-size: 0.8rem; color: #475569; margin-bottom: 2px;">
          <strong>Raio de Entrega:</strong> ${z.radius} metros
        </div>
        ${z.customer_name ? `<div style="font-size: 0.8rem; color: #475569;"><strong>Cliente:</strong> ${z.customer_name}</div>` : ''}
        ${z.customer_phone ? `<div style="font-size: 0.8rem; color: #16a34a; font-weight: 600;"><strong>WhatsApp:</strong> ${z.customer_phone}</div>` : ''}
        <div style="margin-top: 10px; border-top: 1px solid #e2e8f0; padding-top: 6px; display: flex; justify-content: flex-end;">
          <button onclick="window.deleteZone('${z.id}')" style="background: #f43f5e; color: #fff; border: none; padding: 4px 10px; border-radius: 6px; font-size: 0.75rem; cursor: pointer;">
            <i class="fa-solid fa-trash-can"></i> Excluir Zona
          </button>
        </div>
      </div>
    `);

    zoneLayers.set(z.id, { circle, marker });
  });
}

function renderZonesList() {
  if (!zonesListContainer) return;

  if (zones.length === 0) {
    zonesListContainer.innerHTML = `
      <div style="text-align: center; color: var(--text-muted); padding: 30px 10px; font-size: 0.85rem;">
        <i class="fa-solid fa-store" style="font-size: 2rem; margin-bottom: 8px; opacity: 0.4;"></i>
        <p>Nenhuma loja ou zona cadastrada ainda.</p>
        <p style="font-size: 0.75rem; margin-top: 4px;">Clique em "Cadastrar Loja" ou selecione direto no mapa!</p>
      </div>
    `;
    return;
  }

  zonesListContainer.innerHTML = zones.map(z => `
    <div style="background: rgba(15, 23, 42, 0.6); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px;">
      <div style="flex: 1;">
        <div style="font-weight: 600; font-size: 0.95rem; color: #fff; display: flex; align-items: center; gap: 6px;">
          <i class="fa-solid fa-store" style="color: var(--accent-green);"></i> ${z.name}
        </div>
        <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 2px;">
          Raio: <strong>${z.radius}m</strong> | Lat: ${z.latitude.toFixed(4)}, Lng: ${z.longitude.toFixed(4)}
        </div>
        ${z.customer_phone ? `
          <div style="font-size: 0.75rem; color: var(--accent-green); margin-top: 3px;">
            <i class="fa-brands fa-whatsapp"></i> ${z.customer_phone} ${z.customer_name ? `(${z.customer_name})` : ''}
          </div>
        ` : ''}
      </div>
      <div style="display: flex; gap: 6px;">
        <button onclick="window.focusZone('${z.id}')" class="btn btn-secondary" style="padding: 6px 10px; font-size: 0.75rem;" title="Ver no Mapa">
          <i class="fa-solid fa-eye"></i>
        </button>
        <button onclick="window.deleteZone('${z.id}')" class="btn btn-danger" style="padding: 6px 10px; font-size: 0.75rem;" title="Excluir">
          <i class="fa-solid fa-trash-can"></i>
        </button>
      </div>
    </div>
  `).join('');
}

// Abrir e fechar modal de zonas
if (btnAddZone) {
  btnAddZone.addEventListener('click', () => {
    zoneModal.classList.add('open');
    switchZoneTab('new');
    fetchZones();
  });
}

if (btnCloseZoneModal) {
  btnCloseZoneModal.addEventListener('click', () => {
    zoneModal.classList.remove('open');
  });
}

if (btnCancelZoneForm) {
  btnCancelZoneForm.addEventListener('click', () => {
    zoneModal.classList.remove('open');
  });
}

// Alternar abas do modal
function switchZoneTab(tab) {
  if (!tabNewZone || !tabListZones || !zoneFormSection || !zoneListSection) return;
  if (tab === 'new') {
    tabNewZone.className = 'btn btn-primary';
    tabListZones.className = 'btn btn-secondary';
    zoneFormSection.style.display = 'block';
    zoneListSection.style.display = 'none';
  } else {
    tabNewZone.className = 'btn btn-secondary';
    tabListZones.className = 'btn btn-primary';
    zoneFormSection.style.display = 'none';
    zoneListSection.style.display = 'block';
  }
}

if (tabNewZone) tabNewZone.addEventListener('click', () => switchZoneTab('new'));
if (tabListZones) tabListZones.addEventListener('click', () => switchZoneTab('list'));

// Botão "Clicar no Mapa para Selecionar"
if (btnPickOnMap) {
  btnPickOnMap.addEventListener('click', () => {
    zoneModal.classList.remove('open');
    isSelectingZoneLocation = true;
    zoneSelectionBanner.style.display = 'flex';
    showToast('Clique no ponto do mapa onde fica a loja!');
  });
}

if (btnCancelZoneSelection) {
  btnCancelZoneSelection.addEventListener('click', () => {
    isSelectingZoneLocation = false;
    zoneSelectionBanner.style.display = 'none';
    zoneModal.classList.add('open');
  });
}

function handleMapZoneSelected(lat, lng) {
  isSelectingZoneLocation = false;
  zoneSelectionBanner.style.display = 'none';
  zoneLatInput.value = lat.toFixed(6);
  zoneLngInput.value = lng.toFixed(6);
  zoneModal.classList.add('open');
  switchZoneTab('new');
  showToast(`Local selecionado: ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
}

// Salvar zona
if (zoneForm) {
  zoneForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      id: zoneIdInput.value || undefined,
      name: zoneNameInput.value.trim(),
      latitude: parseFloat(zoneLatInput.value),
      longitude: parseFloat(zoneLngInput.value),
      radius: parseInt(zoneRadiusInput.value, 10) || 150,
      customer_phone: zonePhoneInput.value.trim(),
      customer_name: zoneCustomerNameInput.value.trim(),
      notify_on_enter: zoneNotifyEnterInput.checked ? 1 : 0,
      notify_on_exit: zoneNotifyExitInput.checked ? 1 : 0,
      enter_message: zoneEnterMsgInput.value.trim(),
      exit_message: zoneExitMsgInput.value.trim()
    };

    try {
      const res = await fetch(`${backendUrl}/api/zones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast('Loja / Zona cadastrada com sucesso!');
        zoneForm.reset();
        zoneIdInput.value = '';
        zoneRadiusInput.value = '150';
        zoneNotifyEnterInput.checked = true;
        zoneNotifyExitInput.checked = true;
        switchZoneTab('list');
        fetchZones();
      } else {
        alert('Erro ao salvar zona: ' + data.error);
      }
    } catch (err) {
      alert('Erro de conexão: ' + err.message);
    }
  });
}

async function fetchZones() {
  try {
    const res = await fetch(`${backendUrl}/api/zones`);
    const data = await res.json();
    if (data.success) {
      updateZones(data.zones);
    }
  } catch (err) {
    console.error('Erro ao buscar zonas:', err);
  }
}

window.deleteZone = async function(id) {
  if (!confirm('Deseja realmente excluir esta loja / zona de entrega?')) return;
  try {
    const res = await fetch(`${backendUrl}/api/zones/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) {
      showToast('Zona excluída com sucesso!');
      fetchZones();
    } else {
      alert('Erro ao excluir zona: ' + data.error);
    }
  } catch (err) {
    alert('Erro de conexão: ' + err.message);
  }
};

window.focusZone = function(id) {
  const z = zones.find(item => item.id === id);
  if (z && map) {
    zoneModal.classList.remove('open');
    map.setView([z.latitude, z.longitude], 17);
    const layer = zoneLayers.get(id);
    if (layer && layer.marker) {
      layer.marker.openPopup();
    }
  }
};

// ============================================================================
// MÓDULO DE VISUALIZAÇÃO E CAPTURA DE ROSTOS (APK & WEB - TEMPO REAL)
// ============================================================================

let facesList = [];
let webFaceStream = null;
let webFaceBase64 = '';

const btnOpenFaces = document.getElementById('btnOpenFaces');
const facesCountBadge = document.getElementById('facesCountBadge');
const facesModal = document.getElementById('facesModal');
const facesModalCount = document.getElementById('facesModalCount');
const btnCloseFacesModal = document.getElementById('btnCloseFacesModal');
const btnRefreshFaces = document.getElementById('btnRefreshFaces');
const tabFacesList = document.getElementById('tabFacesList');
const tabFacesCapture = document.getElementById('tabFacesCapture');
const facesListSection = document.getElementById('facesListSection');
const facesCaptureSection = document.getElementById('facesCaptureSection');
const facesGridContainer = document.getElementById('facesGridContainer');

const webFaceVideo = document.getElementById('webFaceVideo');
const webFacePreview = document.getElementById('webFacePreview');
const webFacePlaceholder = document.getElementById('webFacePlaceholder');
const webFaceCanvas = document.getElementById('webFaceCanvas');
const webFaceFileInput = document.getElementById('webFaceFileInput');
const btnWebStartCam = document.getElementById('btnWebStartCam');
const btnWebSnapCam = document.getElementById('btnWebSnapCam');
const btnWebStopCam = document.getElementById('btnWebStopCam');
const btnWebUploadFile = document.getElementById('btnWebUploadFile');
const webFaceForm = document.getElementById('webFaceForm');

function escapeFaceHtml(str) {
  return String(str || '').replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  }[m]));
}

function resolveFacePhotoUrl(photoUrl) {
  if (!photoUrl) return '';
  if (photoUrl.startsWith('http://') || photoUrl.startsWith('https://')) return photoUrl;
  const base = (backendUrl || window.location.origin).replace(/\/+$/, '');
  return base + photoUrl;
}

function renderFacesGallery(list) {
  facesList = Array.isArray(list) ? list : [];
  if (facesCountBadge) facesCountBadge.textContent = facesList.length;
  if (facesModalCount) facesModalCount.textContent = facesList.length;
  if (!facesGridContainer) return;

  if (facesList.length === 0) {
    facesGridContainer.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 36px 16px; color: var(--text-muted); font-size: 0.85rem;">
        Nenhum rosto capturado ainda. Envie pelo APK no celular ou pela aba "Capturar / Enviar Rosto".
      </div>
    `;
    return;
  }

  facesGridContainer.innerHTML = facesList.map(f => {
    const imgUrl = resolveFacePhotoUrl(f.photoUrl);
    const dt = f.timestamp ? new Date(f.timestamp).toLocaleString('pt-BR') : '-';
    return `
      <div style="background: rgba(15, 23, 42, 0.85); border: 1px solid var(--border-color); border-radius: 10px; overflow: hidden; display: flex; flex-direction: column;">
        <a href="${imgUrl}" target="_blank" title="Abrir foto em tela cheia" style="display: block; width: 100%; height: 185px; background: #070b14; overflow: hidden;">
          <img src="${imgUrl}" alt="${escapeFaceHtml(f.name)}" style="width: 100%; height: 100%; object-fit: cover; display: block;" />
        </a>
        <div style="padding: 10px 12px; display: flex; flex-direction: column; gap: 4px; flex: 1;">
          <div style="font-weight: 700; font-size: 0.9rem; color: #fff;">${escapeFaceHtml(f.name)}</div>
          ${f.document ? `<div style="font-size: 0.74rem; color: var(--text-muted);">Doc: ${escapeFaceHtml(f.document)}</div>` : ''}
          ${f.notes ? `<div style="font-size: 0.74rem; color: #cbd5e1;">${escapeFaceHtml(f.notes)}</div>` : ''}
          <div style="font-size: 0.7rem; color: var(--accent-blue); margin-top: 2px;">Origem: ${escapeFaceHtml(f.deviceName || f.deviceId)}</div>
          <div style="font-size: 0.7rem; color: var(--text-muted);">${escapeFaceHtml(dt)}</div>
          <div style="display: flex; gap: 6px; margin-top: 8px;">
            <a href="${imgUrl}" target="_blank" class="btn btn-secondary" style="flex: 1; text-align: center; padding: 5px 8px; font-size: 0.72rem; text-decoration: none;">Abrir</a>
            <button onclick="window.deleteFace('${escapeFaceHtml(f.id)}')" class="btn btn-danger" style="padding: 5px 9px; font-size: 0.72rem;">Excluir</button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

async function fetchFaces() {
  try {
    const res = await fetch(`${backendUrl}/api/faces`);
    const data = await res.json();
    if (data.success) {
      renderFacesGallery(data.faces);
    }
  } catch (err) {
    console.error('Erro ao buscar rostos:', err);
  }
}

window.deleteFace = async function(id) {
  if (!confirm('Deseja excluir esta foto facial?')) return;
  try {
    const res = await fetch(`${backendUrl}/api/faces/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) {
      showToast('Foto facial removida.');
      fetchFaces();
    }
  } catch (err) {
    alert('Erro ao excluir foto: ' + err.message);
  }
};

function switchFacesTab(tab) {
  if (!tabFacesList || !tabFacesCapture) return;
  if (tab === 'list') {
    tabFacesList.className = 'btn btn-primary';
    tabFacesCapture.className = 'btn btn-secondary';
    facesListSection.style.display = 'block';
    facesCaptureSection.style.display = 'none';
    stopWebFaceCamera();
  } else {
    tabFacesList.className = 'btn btn-secondary';
    tabFacesCapture.className = 'btn btn-primary';
    facesListSection.style.display = 'none';
    facesCaptureSection.style.display = 'block';
  }
}

function stopWebFaceCamera() {
  if (webFaceStream) {
    webFaceStream.getTracks().forEach(t => t.stop());
    webFaceStream = null;
  }
  if (webFaceVideo) webFaceVideo.style.display = 'none';
  if (btnWebStartCam) btnWebStartCam.style.display = 'inline-block';
  if (btnWebSnapCam) btnWebSnapCam.style.display = 'none';
  if (btnWebStopCam) btnWebStopCam.style.display = 'none';
  if (!webFaceBase64 && webFacePlaceholder) webFacePlaceholder.style.display = 'block';
}

if (btnOpenFaces) {
  btnOpenFaces.addEventListener('click', () => {
    facesModal.classList.add('open');
    switchFacesTab('list');
    fetchFaces();
  });
}
if (btnCloseFacesModal) {
  btnCloseFacesModal.addEventListener('click', () => {
    stopWebFaceCamera();
    facesModal.classList.remove('open');
  });
}
if (btnRefreshFaces) btnRefreshFaces.addEventListener('click', fetchFaces);
if (tabFacesList) tabFacesList.addEventListener('click', () => switchFacesTab('list'));
if (tabFacesCapture) tabFacesCapture.addEventListener('click', () => switchFacesTab('capture'));

if (btnWebStartCam) {
  btnWebStartCam.addEventListener('click', async () => {
    try {
      webFaceStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } });
      webFaceVideo.srcObject = webFaceStream;
      webFaceVideo.style.display = 'block';
      webFacePreview.style.display = 'none';
      webFacePlaceholder.style.display = 'none';
      btnWebStartCam.style.display = 'none';
      btnWebSnapCam.style.display = 'inline-block';
      btnWebStopCam.style.display = 'inline-block';
    } catch (err) {
      alert('Nao foi possivel abrir a camera: ' + err.message);
    }
  });
}

if (btnWebStopCam) btnWebStopCam.addEventListener('click', stopWebFaceCamera);

if (btnWebSnapCam) {
  btnWebSnapCam.addEventListener('click', () => {
    webFaceCanvas.width = webFaceVideo.videoWidth || 640;
    webFaceCanvas.height = webFaceVideo.videoHeight || 480;
    webFaceCanvas.getContext('2d').drawImage(webFaceVideo, 0, 0, webFaceCanvas.width, webFaceCanvas.height);
    webFaceBase64 = webFaceCanvas.toDataURL('image/jpeg', 0.88);
    webFacePreview.src = webFaceBase64;
    webFacePreview.style.display = 'block';
    webFacePlaceholder.style.display = 'none';
    stopWebFaceCamera();
  });
}

if (btnWebUploadFile) btnWebUploadFile.addEventListener('click', () => webFaceFileInput.click());

if (webFaceFileInput) {
  webFaceFileInput.addEventListener('change', (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1024;
        let w = img.width, h = img.height;
        if (w > maxDim || h > maxDim) {
          const r = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * r);
          h = Math.round(h * r);
        }
        webFaceCanvas.width = w;
        webFaceCanvas.height = h;
        webFaceCanvas.getContext('2d').drawImage(img, 0, 0, w, h);
        webFaceBase64 = webFaceCanvas.toDataURL('image/jpeg', 0.88);
        stopWebFaceCamera();
        webFacePreview.src = webFaceBase64;
        webFacePreview.style.display = 'block';
        webFacePlaceholder.style.display = 'none';
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
    ev.target.value = '';
  });
}

if (webFaceForm) {
  webFaceForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!webFaceBase64) {
      alert('Capture ou envie uma foto do rosto primeiro.');
      return;
    }
    try {
      const res = await fetch(`${backendUrl}/api/faces`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: 'painel-web',
          deviceName: 'Painel Web',
          name: document.getElementById('webFaceName').value.trim(),
          document: document.getElementById('webFaceDoc').value.trim(),
          notes: document.getElementById('webFaceNotes').value.trim(),
          image_base64: webFaceBase64
        })
      });
      const data = await res.json();
      if (data.success) {
        showToast('Rosto salvo com sucesso!');
        webFaceBase64 = '';
        webFaceForm.reset();
        webFacePreview.style.display = 'none';
        webFacePlaceholder.style.display = 'block';
        switchFacesTab('list');
        fetchFaces();
      } else {
        alert('Erro ao salvar rosto: ' + data.error);
      }
    } catch (err) {
      alert('Erro de conexao: ' + err.message);
    }
  });
}

function attachFacesSocketListeners(sock) {
  sock.on('faces_list', (list) => renderFacesGallery(list));
  sock.on('faces_updated', (list) => renderFacesGallery(list));
  sock.on('face_capture', (record) => {
    showToast(`Novo rosto recebido de ${record.deviceName || 'APK'}: ${record.name}`);
  });
}

// Inicialização Geral
window.addEventListener('DOMContentLoaded', () => {
  initMap();
  setupSocket();
  fetchZones();
  fetchFaces();
  if (socket) {
    attachWhatsAppSocketListeners(socket);
    attachFacesSocketListeners(socket);
  }
});
