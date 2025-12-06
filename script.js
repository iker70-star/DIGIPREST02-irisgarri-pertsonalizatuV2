/* CONFIG — reemplaza con tus valores */
const GSI_CLIENT_ID = '154691369064-t3e1d5qocc1ug8q6rtalcmsqv07h7ksm.apps.googleusercontent.com';
const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzLoWV_OPaNxybou6GL4nmN0AkzYApT7UxuTVKw2iPsNu6m1QhZ7p8P3PFRGTGjw_Eo/exec';

// Rangos aceptables para cada parámetro
const RANGES = {
  hezetasuna: { min: 40, max: 60 },
  tenperatura: { min: 50, max: 65 },
  ph: { min: 6, max: 8 },
  cn: { min: 25, max: 35 },
  denbora: { min: 60, max: 180 }
};

let audioEnabled = true;
let currentFontSize = 18;
let preferredVoice = null;
let preferredLang = 'eu';

// Métricas / usuario
let signedInEmail = null;
let idTokenForServer = null;
let formStartTime = null;
let attemptCount = 0;
let isAuthenticated = false;

// Voces TTS
function initVoices(){
  const synth = window.speechSynthesis;
  if(!synth) return;
  const setPreferred = () => {
    const voices = synth.getVoices() || [];
    let v = voices.find(v => {
      const lang = (v.lang || '').toLowerCase();
      const name = (v.name || '').toLowerCase();
      return lang.startsWith('eu') || name.includes('eusk') || name.includes('basque') || lang.includes('eus');
    });
    if(v){ preferredVoice = v; preferredLang = v.lang || 'eu'; return; }
    v = voices.find(v => {
      const lang = (v.lang || '').toLowerCase();
      const name = (v.name || '').toLowerCase();
      return lang.startsWith('es') || name.includes('spanish') || name.includes('español') || lang.includes('es-');
    });
    if(v){ preferredVoice = v; preferredLang = v.lang || 'es'; return; }
    preferredVoice = null;
  };
  setPreferred();
  synth.onvoiceschanged = setPreferred;
}

function speak(text){
  if(!audioEnabled || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    if(preferredVoice) utter.voice = preferredVoice;
    else utter.lang = preferredLang || 'eu';
    utter.rate = 1;
    utter.pitch = 1;
    window.speechSynthesis.speak(utter);
  } catch (e) {
    console.warn('TTS error', e);
  }
}

function parseJwt (token) {
  try {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(atob(base64).split('').map(function(c) {
      return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
    }).join(''));
    return JSON.parse(jsonPayload);
  } catch(e){
    return null;
  }
}

// Leer campo por id
function readFieldById(id){
  const input = document.getElementById(id);
  if(!input) return;
  const label = document.querySelector(`label[for="${id}"]`);
  const labelText = label ? label.textContent.trim() : id;
  const value = input.value ? input.value : 'ez dago baliorik';
  speak(`${labelText}: ${value}`);
}

// Ajuste fuente
function setFontSize(delta){
  currentFontSize = Math.max(12, Math.min(28, currentFontSize + delta));
  document.documentElement.style.setProperty('--font-size', currentFontSize + 'px');
  document.body.style.fontSize = currentFontSize + 'px';
  speak(`Letra tamaina ${currentFontSize} pixel`);
}

// Contraste
function toggleContrast(){
  const body = document.body;
  const pressed = body.classList.toggle('high-contrast');
  const btn = document.getElementById('contrast-toggle');
  if(btn) btn.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  speak(pressed ? 'Kontraste altua aktibatuta' : 'Kontraste altua desaktibatuta');
}

// Reset formulario
function resetForm(){
  const form = document.getElementById('compostForm');
  if(!form) return;
  form.reset();
  form.querySelectorAll('input').forEach(i => i.disabled = false);
  const resultEl = document.getElementById('emaitza');
  if(resultEl) resultEl.textContent = '';
  const success = document.getElementById('success');
  if(success){
    success.hidden = true;
    success.setAttribute('aria-hidden', 'true');
    const img = document.getElementById('success-img');
    if(img) img.src = '';
  }
  // reset métricas
  formStartTime = null;
  attemptCount = 0;
  speak('Formularioa berriro hasi da');
}

// Enviar métricas al Apps Script
async function sendMetrics(metrics){
  if(!APPS_SCRIPT_URL){
    console.warn('APPS_SCRIPT_URL no configurado. No se envía métrica.');
    return;
  }
  if(!idTokenForServer){
    console.warn('Usuario no identificado.');
    return;
  }
  const payload = { id_token: idTokenForServer, metrics };
  try {
    const res = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
      credentials: 'omit'
    });
    const data = await res.json().catch(()=>null);
    if(res.ok){
      console.debug('Métrica enviada', data);
    } else {
      console.warn('Error al enviar métricas', res.status, data);
    }
  } catch(err){
    console.warn('Network error sending metrics', err);
  }
}

// Validación + métricas
function konfirmatu(){
  const get = id => {
    const el = document.getElementById(id);
    if(!el) return NaN;
    return parseFloat(el.value);
  };

  const values = {
    hezetasuna: get('hezetasuna'),
    tenperatura: get('tenperatura'),
    ph: get('ph'),
    cn: get('cn'),
    denbora: get('denbora')
  };

  const errors = [];

  for(const key in RANGES){
    const v = values[key];
    const r = RANGES[key];
    if(!Number.isFinite(v)){
      errors.push(`${formatLabel(key)} falta da`);
      continue;
    }
    if(v < r.min || v > r.max){
      errors.push(`${formatLabel(key)} kanpoan dago (${r.min}‑${r.max})`);
    }
  }

  const resultEl = document.getElementById('emaitza');
  const success = document.getElementById('success');

  if(!resultEl) return;

  attemptCount++;
  const now = Date.now();
  const duration = formStartTime ? (now - formStartTime) : 0;
  const successFlag = errors.length === 0;

  if(successFlag){
    resultEl.innerHTML = '<strong>✅ Baldintzak egokiak dira konpostatzeko.</strong>';
    if(success){
      const img = document.getElementById('success-img');
      if(img){
        img.src = 'konpostagailua.png';
        img.alt = 'Konpostontzia — baldintza egokiak';
      }
      success.hidden = false;
      success.setAttribute('aria-hidden', 'false');
    }
    speak('Ondo! Baldintzak egokiak dira konpostatzeko.');
    const form = document.getElementById('compostForm');
    if(form) form.querySelectorAll('input').forEach(i => i.disabled = true);
  } else {
    if(success){
      success.hidden = true;
      success.setAttribute('aria-hidden', 'true');
      const img = document.getElementById('success-img');
      if(img) img.src = '';
    }
    resultEl.innerHTML = `<strong style="color:#b71c1c">⚠️ Mesedez egokitu: ${errors.join(', ')}</strong>`;
    speak('Kontuz. Parametro batzuk zuzendu behar dira.');
  }

  const metrics = {
    timestamp: new Date().toISOString(),
    attempt: attemptCount,
    success: successFlag,
    errors: errors,
    duration_ms: duration,
    values: values,
    page: location.pathname
  };

  sendMetrics(metrics);
}

// Formato label
function formatLabel(key){
  switch(key){
    case 'hezetasuna': return 'Hezetasuna';
    case 'tenperatura': return 'Tenperatura';
    case 'ph': return 'pH';
    case 'cn': return 'C/N erlazioa';
    case 'denbora': return 'Denbora';
    default: return key;
  }
}

function readPage(){
  const title = document.getElementById('site-title')?.textContent || 'Konpostaje Simulagailua';
  const instructions = 'Sartu hezetasuna, tenperatura, pH, C slash N eta denbora. Ondoren sakatu KonfirmatU.';
  speak(`${title}. ${instructions}`);
}

// Controlar visibilidad según autenticación
function updateUIAuthState(){
  const loginSection = document.getElementById('login-required');
  const gameSection = document.getElementById('game-section');
  const gsiButton = document.getElementById('gsi-button');
  const logoutBtn = document.getElementById('logout-btn');
  const userBadge = document.getElementById('user-badge');

  if(isAuthenticated && signedInEmail){
    // Mostrar juego, ocultar login
    if(loginSection) loginSection.style.display = 'none';
    if(gameSection) gameSection.style.display = 'flex';
    if(gsiButton) gsiButton.style.display = 'none';
    if(logoutBtn) logoutBtn.style.display = 'block';
    if(userBadge) userBadge.textContent = `📧 ${signedInEmail}`;
  } else {
    // Mostrar login, ocultar juego
    if(loginSection) loginSection.style.display = 'flex';
    if(gameSection) gameSection.style.display = 'none';
    if(gsiButton) gsiButton.style.display = 'block';
    if(logoutBtn) logoutBtn.style.display = 'none';
    if(userBadge) userBadge.textContent = '';
  }
}

// GSI
function handleCredentialResponse(response){
  if(!response || !response.credential) return;
  const jwt = response.credential;
  const payload = parseJwt(jwt);
  if(payload){
    signedInEmail = payload.email || null;
    idTokenForServer = jwt;
    isAuthenticated = true;
    speak(signedInEmail ? `Ongi etorri, ${signedInEmail}. Jokoa hasi dezakezu.` : 'Identifikazioa jaso da');
    updateUIAuthState();
    formStartTime = null;
    attemptCount = 0;
  } else {
    console.warn('No se pudo parsear id_token');
  }
}

function handleLogout(){
  signedInEmail = null;
  idTokenForServer = null;
  isAuthenticated = false;
  speak('Sesioa itxita.');
  updateUIAuthState();
  // reinicializar GSI para que se muestre el botón de nuevo
  if(typeof google !== 'undefined' && google.accounts && google.accounts.id){
    google.accounts.id.renderButton(
      document.getElementById('gsi-button'),
      { theme: 'outline', size: 'small', text: 'signin_with' }
    );
  }
}

function initGSI(){
  if(typeof google === 'undefined' || !google.accounts || !google.accounts.id){
    return;
  }
  google.accounts.id.initialize({
    client_id: GSI_CLIENT_ID,
    callback: handleCredentialResponse,
    ux_mode: 'popup'
  });
  // renderizar en dos lugares: header y login panel
  const headerButton = document.getElementById('gsi-button');
  if(headerButton){
    google.accounts.id.renderButton(
      headerButton,
      { theme: 'outline', size: 'small', text: 'signin_with' }
    );
  }
  const loginButton = document.getElementById('gsi-button-login');
  if(loginButton){
    google.accounts.id.renderButton(
      loginButton,
      { theme: 'filled', size: 'large', text: 'signin' }
    );
  }
}

// Init
document.addEventListener('DOMContentLoaded', () => {
  initVoices();

  // intentar inicializar GSI cuando esté disponible
  if(typeof google !== 'undefined' && google.accounts && google.accounts.id){
    initGSI();
  } else {
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      if(typeof google !== 'undefined' && google.accounts && google.accounts.id){
        initGSI();
        clearInterval(t);
      } else if(tries > 8){
        clearInterval(t);
      }
    }, 300);
  }

  // Botón logout
  const logoutBtn = document.getElementById('logout-btn');
  if(logoutBtn){
    logoutBtn.addEventListener('click', handleLogout);
  }

  const audioToggle = document.getElementById('audio-toggle');
  if(audioToggle){
    audioToggle.setAttribute('aria-pressed', audioEnabled ? 'true' : 'false');
    audioToggle.textContent = audioEnabled ? 'Audio: ON (Alt+V)' : 'Audio: OFF (Alt+V)';
    audioToggle.addEventListener('click', (e) => {
      audioEnabled = !audioEnabled;
      e.currentTarget.setAttribute('aria-pressed', audioEnabled ? 'true' : 'false');
      e.currentTarget.textContent = audioEnabled ? 'Audio: ON (Alt+V)' : 'Audio: OFF (Alt+V)';
      speak(audioEnabled ? 'Audio gaituta' : 'Audio desgaituta');
    });
  }

  const finc = document.getElementById('font-increase');
  const fdec = document.getElementById('font-decrease');
  if(finc) finc.addEventListener('click', () => setFontSize(2));
  if(fdec) fdec.addEventListener('click', () => setFontSize(-2));

  const contrastBtn = document.getElementById('contrast-toggle');
  if(contrastBtn) contrastBtn.addEventListener('click', toggleContrast);

  const confirmBtn = document.getElementById('confirm-btn');
  const resetBtn = document.getElementById('reset-btn');
  if(confirmBtn) confirmBtn.addEventListener('click', konfirmatu);
  if(resetBtn) resetBtn.addEventListener('click', resetForm);

  document.querySelectorAll('.read-field').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.target;
      readFieldById(target);
    });
  });

  document.querySelectorAll('#compostForm input').forEach(inp => {
    inp.addEventListener('focus', () => {
      if(!formStartTime) formStartTime = Date.now();
    }, { once: true });
    inp.addEventListener('input', () => {
      if(!formStartTime) formStartTime = Date.now();
    }, { once: true });
  });

  document.addEventListener('keydown', (ev) => {
    if(!ev.altKey) return;
    const k = ev.key;
    if(k.toLowerCase() === 'v'){ ev.preventDefault(); readPage(); }
    if(k.toLowerCase() === 'c'){ ev.preventDefault(); toggleContrast(); }
    if(k === '+' || k === '='){ ev.preventDefault(); setFontSize(2); }
    if(k === '-') { ev.preventDefault(); setFontSize(-2); }
  });

  document.documentElement.style.setProperty('--font-size', currentFontSize + 'px');
  document.body.style.fontSize = currentFontSize + 'px';

  // Estado inicial UI
  updateUIAuthState();

  setTimeout(() => {
    if(audioEnabled){
      if(preferredVoice && (preferredVoice.lang || '').toLowerCase().startsWith('es')){
        speak('Audiodeskripzioa gaituta. Espainieraz irakurriko da.');
      } else {
        speak('Audiodeskripzioa gaituta. Euskara erabiltzeko ahalegina egingo da.');
      }
    }
  }, 500);
});

// Google Apps Script - doPost handler
const SPREADSHEET_ID = 'SPREADSHEET_ID';

function doPost(e){
  try {
    if(!e.postData || !e.postData.contents){
      return ContentService.createTextOutput(JSON.stringify({error:'No post data'})).setMimeType(ContentService.MimeType.JSON);
    }
    const body = JSON.parse(e.postData.contents);
    const idToken = body.id_token;
    const metrics = body.metrics || {};
    // Verificar id_token
    const tokenInfoUrl = 'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken);
    const resp = UrlFetchApp.fetch(tokenInfoUrl, {muteHttpExceptions:true});
    if(resp.getResponseCode() !== 200){
      return ContentService.createTextOutput(JSON.stringify({error:'Invalid id_token', code: resp.getResponseCode()})).setMimeType(ContentService.MimeType.JSON);
    }
    const tokenJson = JSON.parse(resp.getContentText());
    const email = tokenJson.email || 'unknown';

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    let sheet = ss.getSheetByName('Logs');
    if(!sheet) sheet = ss.insertSheet('Logs');
    if(sheet.getLastRow() === 0){
      sheet.appendRow(['Date', 'Email', 'Attempt', 'Success', 'ErrorList', 'DurationMs', 'ValuesJSON']);
    }
    const row = [
      new Date(),
      email,
      metrics.attempt || '',
      (metrics.success ? 'yes' : 'no'),
      (metrics.errors && metrics.errors.length ? metrics.errors.join(' | ') : ''),
      metrics.duration_ms || '',
      JSON.stringify(metrics.values || {})
    ];
    sheet.appendRow(row);
    return ContentService.createTextOutput(JSON.stringify({status:'ok'})).setMimeType(ContentService.MimeType.JSON);
  } catch(err){
    return ContentService.createTextOutput(JSON.stringify({error: err.toString()})).setMimeType(ContentService.MimeType.JSON);
  }
}
