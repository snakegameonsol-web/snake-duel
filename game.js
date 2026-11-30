(() => {
  'use strict';

  const canvas = document.querySelector('#game');
  const ctx = canvas.getContext('2d');
  const overlay = document.querySelector('#overlay');
  const startButton = document.querySelector('#startButton');
  const findButton = document.querySelector('#findButton');
  const fullscreenButton = document.querySelector('#fullscreenBtn');
  const fullscreenLabel = document.querySelector('#fullscreenLabel');
  const fullscreenIcon = document.querySelector('#fullscreenIcon');
  const gameColumn = document.querySelector('.game-column');
  const queueNote = document.querySelector('#queueNote');
  const matchbar = document.querySelector('.matchbar');
  const connectionState = document.querySelector('#connectionState');
  const scoreEls = [document.querySelector('#score'), document.querySelector('#opponentScore')];
  const selfScoreLabel = document.querySelector('#selfScoreLabel');
  const size = 25;
  const cell = canvas.width / size;
  const SERVER_URL = window.SNAKE_DUEL_SERVER_URL || (location.hostname === 'localhost' ? 'ws://localhost:10000/ws' : '');
  const SUPABASE_URL = window.SNAKE_DUEL_SUPABASE_URL || '';
  const SUPABASE_PUBLISHABLE_KEY = window.SNAKE_DUEL_SUPABASE_PUBLISHABLE_KEY || '';
  const supabaseClient = window.supabase?.createClient && SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY) : null;
  const directions = { up:{x:0,y:-1}, down:{x:0,y:1}, left:{x:-1,y:0}, right:{x:1,y:0} };
  const reverse = new Map([[directions.up,directions.down],[directions.down,directions.up],[directions.left,directions.right],[directions.right,directions.left]]);
  const colors = ['#d2ff87','#ff8c86'];

  let socket = null;
  let reconnectTimer = null;
  let reconnectDelay = 1000;
  let shouldConnect = true;
  let playerId = getPlayerId();
  let playerName = getPlayerName();
  let profileId = getProfileId();
  let activeMatchId = (() => { try { return sessionStorage.getItem('snakeDuelActiveMatchId') || ''; } catch { return ''; } })();
  let matchHistory = loadMatchHistory();
  let cloudMatchHistory = [];
  let currentSession = null;
  let currentUser = null;
  let historySyncReady = false;
  let authMode = 'signin';
  let playerIndex = 0;
  let phase = (() => { try { return sessionStorage.getItem('snakeDuelMatchActive') === '1' ? 'reconnecting' : 'idle'; } catch { return 'idle'; } })();
  let matchPaused = phase === 'reconnecting';
  let wantsQueue = false;
  let intentionallyLeaving = false;
  let snapshot = null;
  let elapsedSeconds = 0;
  let clockTimer = null;
  let seatColorCopy = '';

  function setResumeFlag(active) {
    try { if (active) sessionStorage.setItem('snakeDuelMatchActive','1'); else sessionStorage.removeItem('snakeDuelMatchActive'); } catch {}
  }

  function getPlayerId() {
    try {
      let id = sessionStorage.getItem('snakeDuelGuestId');
      if (!id) { id = crypto.randomUUID(); sessionStorage.setItem('snakeDuelGuestId', id); }
      return id;
    } catch { return crypto.randomUUID(); }
  }

  function getProfileId() {
    try {
      let id = localStorage.getItem('snakeDuelProfileId');
      if (!id) { id = crypto.randomUUID(); localStorage.setItem('snakeDuelProfileId', id); }
      return id;
    } catch { return 'guest-profile'; }
  }

  function cleanPlayerName(value) {
    return typeof value === 'string' ? value.replace(/[<>\u0000-\u001f]/g,'').trim().replace(/\s+/g,' ').slice(0,20) : '';
  }

  function isLegacyAutoName(value) {
    return /^(LimeFox|MintDash|QuickTail|NightOwl|GreenComet|SwiftSnake)-\d{2}$/.test(value || '');
  }

  function setPlayerName(value) {
    const cleaned=cleanPlayerName(value);
    if(!cleaned)return false;
    playerName=cleaned;
    try{localStorage.setItem('snakeDuelGuestName',cleaned);}catch{}
    return true;
  }

  function applyAccountName(user) {
    const accountName=cleanPlayerName(user?.user_metadata?.display_name);
    if(accountName)setPlayerName(isLegacyAutoName(accountName)?'Player':accountName);
  }

  function getPlayerName() {
    try {
      const saved = cleanPlayerName(localStorage.getItem('snakeDuelGuestName') || '');
      return saved && !isLegacyAutoName(saved) ? saved : 'Player';
    } catch { return 'Player'; }
  }

  function historyStorageKey() { return `snakeDuelHistory:${profileId}`; }

  function loadMatchHistory() {
    try { const saved = JSON.parse(localStorage.getItem(historyStorageKey()) || '[]'); return Array.isArray(saved) ? saved.slice(0,20) : []; }
    catch { return []; }
  }

  function renderMatchHistory() {
    const records = currentUser && historySyncReady ? cloudMatchHistory : matchHistory;
    const played = records.length;
    const wins = records.filter(item => item.result === 'VICTORY').length;
    document.querySelector('#recordHeading').textContent = playerName;
    const storageLabel = document.querySelector('#recordStorageLabel');
    storageLabel.textContent = currentUser && historySyncReady ? 'ACCOUNT SYNC' : currentUser ? 'LOCAL ONLY' : 'THIS BROWSER';
    document.querySelector('#recordPlayed').textContent = String(played);
    document.querySelector('#recordWins').textContent = String(wins);
    document.querySelector('#recordWinRate').textContent = `${played ? Math.round(wins / played * 100) : 0}%`;
    const list = document.querySelector('#matchHistoryList');
    list.replaceChildren();
    if (!played) { const empty = document.createElement('li'); empty.className = 'history-empty'; empty.textContent = 'Your completed free matches will appear here.'; list.append(empty); return; }
    for (const item of records.slice(0,5)) {
      const row = document.createElement('li'); row.className = 'history-row';
      const badge = document.createElement('span'); badge.className = `history-result ${item.result.toLowerCase()}`; badge.textContent = item.result === 'VICTORY' ? 'W' : item.result === 'DEFEAT' ? 'L' : 'D';
      const details = document.createElement('div'); details.className = 'history-details';
      const opponent = document.createElement('strong'); opponent.textContent = item.opponent || 'Guest opponent';
      const meta = document.createElement('small'); meta.textContent = `${new Date(item.endedAt).toLocaleDateString()} · ${formatDuration(item.duration)}`;
      details.append(opponent,meta);
      const score = document.createElement('b'); score.textContent = `${item.yourScore} : ${item.opponentScore}`;
      row.append(badge,details,score); list.append(row);
    }
  }

  function formatDuration(value) {
    const total = Math.max(0, Number(value) || 0);
    return `${String(Math.floor(total/60)).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`;
  }

  function recordMatchResult(result, reason = 'normal') {
    const id = activeMatchId || crypto.randomUUID();
    if (currentUser && historySyncReady) {
      activeMatchId = ''; try { sessionStorage.removeItem('snakeDuelActiveMatchId'); } catch {}
      setTimeout(() => { void loadCloudHistory(); }, 1200);
      return;
    }
    if (matchHistory.some(item => item.id === id)) return;
    const scores = snapshot?.scores || [];
    const duration = snapshot?.elapsedSeconds ?? elapsedSeconds;
    const opponent = document.querySelector('#opponentName').textContent || 'Guest opponent';
    matchHistory.unshift({ id, result, reason, yourScore:Number(scores[playerIndex] || 0), opponentScore:Number(scores[1-playerIndex] || 0), duration:Number(duration) || 0, opponent, endedAt:new Date().toISOString() });
    matchHistory = matchHistory.slice(0,20);
    try { localStorage.setItem(historyStorageKey(), JSON.stringify(matchHistory)); } catch {}
    renderMatchHistory();
    activeMatchId = '';
    try { sessionStorage.removeItem('snakeDuelActiveMatchId'); } catch {}
  }

  function renderAccountState() {
    const status=document.querySelector('#accountStatus'); const message=document.querySelector('#accountMessage'); const toggle=document.querySelector('#accountToggle'); const signOut=document.querySelector('#signOutButton'); const form=document.querySelector('#accountForm'); const nameTools=document.querySelector('#displayNameTools');
    if (!supabaseClient) { status.textContent='Account sync is not configured yet.'; if(message)message.textContent='Add the Supabase project URL and publishable key in supabase-config.js.'; toggle.textContent='Account setup required'; signOut.hidden=true; nameTools.hidden=true; return; }
    form.classList.toggle('is-authenticated',Boolean(currentUser) && authMode !== 'recovery');
    nameTools.hidden=!currentUser;
    if (currentUser) { status.textContent='Signed in as '+(currentUser.email||'player')+'.'; toggle.textContent='Account connected'; signOut.hidden=false; if(message)message.textContent=historySyncReady?'Your match history syncs to your account.':'Server history storage still needs setup in Render.'; }
    else { status.textContent='An email account is required before joining a duel.'; toggle.textContent='Sign in or create an account'; signOut.hidden=true; }
  }

  async function loadCloudHistory() {
    if(!supabaseClient||!currentUser)return;
    const {data,error}=await supabaseClient.from('match_history').select('match_id,opponent_name,result,your_score,opponent_score,duration_seconds,reason,created_at').order('created_at',{ascending:false}).limit(20);
    if(error){document.querySelector('#accountMessage').textContent='Could not load account history. Check the match_history table and its access policy.';return;}
    cloudMatchHistory=(data||[]).map(row=>({id:row.match_id,result:row.result,opponent:row.opponent_name,yourScore:row.your_score,opponentScore:row.opponent_score,duration:row.duration_seconds,reason:row.reason,endedAt:row.created_at}));
    renderMatchHistory(); renderAccountState();
  }

  function sendHello() {
    send({type:'hello',playerId,name:playerName,resumeMatch:phase==='reconnecting',accessToken:currentSession?.access_token||null});
  }

  async function initializeAuth() {
    renderAccountState();
    if(!supabaseClient)return;
    supabaseClient.auth.onAuthStateChange((event,session)=>{
      currentSession=session; currentUser=session?.user||null; historySyncReady=false; cloudMatchHistory=[];
      if(currentUser)applyAccountName(currentUser);
      if(event==='PASSWORD_RECOVERY'){
        setAuthMode('recovery');
        document.querySelector('#accountForm').hidden=false;
      }
      renderAccountState(); renderMatchHistory(); updateButtons();
      if(event==='PASSWORD_RECOVERY'){
        setAccountMessage('Enter a new password to finish resetting your account.','success');
        document.querySelector('#accountForm').scrollIntoView({behavior:'smooth',block:'center'});
      }
      if(!currentUser&&phase==='queued')send({type:'cancel_queue'});
      if(socket?.readyState===WebSocket.OPEN)sendHello();
      if(currentUser)void loadCloudHistory();
    });
    const {data,error}=await supabaseClient.auth.getSession();
    if(!error){currentSession=data.session;currentUser=data.session?.user||null;if(currentUser)applyAccountName(currentUser);}
    renderAccountState(); updateButtons();
    if(currentUser)void loadCloudHistory();
  }

  function setAccountMessage(text, kind='') {
    const message=document.querySelector('#accountMessage');
    message.textContent=text;
    message.classList.toggle('is-error',kind==='error');
    message.classList.toggle('is-success',kind==='success');
  }

  function setAuthMode(mode) {
    authMode=mode;
    const recovery=mode==='recovery';
    document.querySelector('#authSubmit').textContent=mode==='signup'?'Create account':recovery?'Save new password':'Sign in';
    document.querySelector('#authModeToggle').textContent=mode==='signup'?'I already have an account':'Create an account';
    document.querySelector('#authModeToggle').hidden=recovery;
    document.querySelector('#forgotPassword').hidden=mode!=='signin';
    document.querySelector('#accountPasswordLabel').textContent=recovery?'New password':'Password';
    const nameInput=document.querySelector('#signupName');
    document.querySelector('#signupNameLabel').hidden=mode!=='signup';
    nameInput.hidden=mode!=='signup';
    nameInput.required=mode==='signup';
    document.querySelector('#accountPassword').autocomplete=mode==='signup'||recovery?'new-password':'current-password';
    document.querySelector('#accountEmailLabel').hidden=recovery;
    document.querySelector('#accountEmail').hidden=recovery;
    document.querySelector('#accountEmail').required=!recovery;
    document.querySelector('#accountPassword').readOnly=false;
    setAccountMessage(mode==='signup'?'Use at least 8 characters. You may need to confirm your email.':recovery?'Enter a new password with at least 8 characters.':'');
  }

  function setConnection(kind, text) {
    connectionState.classList.remove('is-online','is-offline','is-searching');
    connectionState.classList.add(kind === 'online' ? 'is-online' : kind === 'searching' ? 'is-searching' : 'is-offline');
    connectionState.lastChild.textContent = ` ${text}`;
  }

  function setStatus(message, searching = false) {
    queueNote.classList.toggle('is-searching', searching);
    queueNote.innerHTML = `<span class="queue-icon">${searching ? '◷' : '✳'}</span> ${message}`;
  }

  function showOverlay(kicker, title, copy, symbol = '⚔', buttonText = 'Find a free duel') {
    document.querySelector('#overlaySymbol').textContent = symbol;
    document.querySelector('#overlayEyebrow').textContent = kicker;
    document.querySelector('#overlayTitle').textContent = title;
    document.querySelector('#overlayCopy').textContent = copy;
    document.querySelector('#matchResult').hidden = true;
    startButton.innerHTML = `${buttonText} <span>→</span>`;
    overlay.classList.remove('hidden');
  }

  function showResultOverlay(kicker, title, copy, symbol, buttonText, outcome) {
    showOverlay(kicker, title, copy, symbol, buttonText);
    const scores = snapshot?.scores || [];
    const duration = snapshot?.elapsedSeconds ?? elapsedSeconds;
    const minutes = Math.floor(duration / 60);
    const seconds = duration % 60;
    const result = document.querySelector('#matchResult');
    document.querySelector('#resultOutcome').textContent = outcome;
    result.dataset.result = outcome;
    document.querySelector('#resultYourScore').textContent = String(scores[playerIndex] ?? 0).padStart(2,'0');
    document.querySelector('#resultOpponentScore').textContent = String(scores[1-playerIndex] ?? 0).padStart(2,'0');
    document.querySelector('#resultDuration').textContent = `${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
    result.hidden = false;
  }

  function send(data) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
  }

  function connect() {
    if (!SERVER_URL) {
      setConnection('offline','SERVER NOT SET');
      setStatus('Game server URL is not set yet.');
      return;
    }
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
    setConnection('searching','CONNECTING');
    try { socket = new WebSocket(SERVER_URL); }
    catch { setConnection('offline','OFFLINE'); scheduleReconnect(); return; }

    socket.addEventListener('open', () => {
      reconnectDelay = 1000;
      setConnection('online','ONLINE');
      const reconnectingMatch = phase === 'reconnecting';
      sendHello();
      if (reconnectingMatch) setStatus('Back online. Restoring your paused match…', true);
      else setStatus('Connected. Find an opponent to enter the queue.');
      if (wantsQueue) { wantsQueue = false; send({type:'join_queue', name:playerName}); }
    });
    socket.addEventListener('message', event => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      handleMessage(message);
    });
    socket.addEventListener('error', () => setConnection('offline','CONNECTION ERROR'));
    socket.addEventListener('close', () => {
      socket = null;
      clearInterval(clockTimer);
      const wasInMatch = phase === 'playing' || phase === 'countdown' || phase === 'reconnecting';
      if (wasInMatch) {
        phase = 'reconnecting';
        matchPaused = true;
        setConnection('searching','RECONNECTING');
        showOverlay('CONNECTION LOST','Reconnecting…','Your match is paused. Reconnect within 15 seconds to continue.','◷','Reconnecting…');
        document.querySelector('#modeLabel').textContent = 'RECONNECTING';
        setStatus('Connection lost. The match is paused while we reconnect you.', true);
      } else {
        phase = 'idle'; snapshot = null;
        setConnection('offline','OFFLINE');
        setStatus('Trying to reconnect…', true);
      }
      updateButtons();
      scheduleReconnect();
    });
  }

  function scheduleReconnect() {
    if (!shouldConnect || reconnectTimer || !SERVER_URL) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
      reconnectDelay = Math.min(reconnectDelay * 1.8, 10000);
    }, reconnectDelay);
  }

  function applyPlayerIdentity(players, index) {
    playerIndex = index;
    const selfName = players[index].name;
    const opponentName = players[1-index].name;
    const selfColor = colors[index];
    const opponentColor = colors[1-index];
    const colorNames = ['lime green','coral pink'];
    document.querySelector('#selfName').textContent = selfName;
    document.querySelector('#selfCaption').textContent = 'YOUR SNAKE';
    document.querySelector('#selfCaption').style.setProperty('--snake-color',selfColor);
    document.querySelector('#selfCaption').classList.add('color-known');
    document.querySelector('#selfAvatar').textContent = selfName.slice(0,1).toUpperCase();
    document.querySelector('#selfAvatar').style.color = selfColor;
    document.querySelector('#selfAvatar').style.borderColor = selfColor;
    document.querySelector('#opponentName').textContent = opponentName.toUpperCase();
    document.querySelector('#opponentName').style.setProperty('--snake-color',opponentColor);
    document.querySelector('#opponentName').classList.add('color-known');
    scoreEls[0].style.color = selfColor;
    selfScoreLabel.style.color = selfColor;
    scoreEls[1].style.color = opponentColor;
    seatColorCopy = `Your snake is ${colorNames[index]}; ${opponentName}'s snake is ${colorNames[1-index]}.`;
    return { selfName, opponentName };
  }

  function startMatchClock() {
    clearInterval(clockTimer);
    clockTimer = setInterval(() => { elapsedSeconds++; updateClock(); },1000);
  }

  function handleMessage(message) {
    switch (message.type) {
      case 'welcome':
        if (message.playerId) playerId = message.playerId;
        historySyncReady=Boolean(message.historySyncReady);
        renderAccountState(); renderMatchHistory();
        if(currentUser&&historySyncReady)void loadCloudHistory();
        break;
      case 'auth_error':
        document.querySelector('#accountMessage').textContent=message.message||'Please sign in again.';
        break;
      case 'auth_required':
        setStatus(message.message||'Create an account and sign in with email before playing.');
        document.querySelector('#accountForm').hidden=false;
        document.querySelector('#accountForm').scrollIntoView({behavior:'smooth',block:'center'});
        break;
      case 'match_resumed': {
        setResumeFlag(true);
        activeMatchId=message.matchId||activeMatchId;
        try{if(activeMatchId)sessionStorage.setItem('snakeDuelActiveMatchId',activeMatchId);}catch{}
        const names = applyPlayerIdentity(message.players, message.playerIndex);
        snapshot = message.state;
        phase = message.phase;
        matchPaused = Boolean(message.paused);
        elapsedSeconds = snapshot?.elapsedSeconds || 0;
        updateButtons(); draw(); updateScores(); updateClock();
        if (phase === 'countdown') {
          matchbar.classList.remove('is-live'); matchbar.classList.add('is-countdown');
          document.querySelector('#modeLabel').textContent = 'OPPONENT FOUND';
          if (matchPaused) {
            showOverlay('OPPONENT RECONNECTING','Match paused.','Your match is restored. Waiting for the other player to reconnect.','◷','Waiting…');
          } else {
            showOverlay('MATCH RESTORED',String(message.countdownSeconds || 1),seatColorCopy,'✳','Starting…');
          }
        } else {
          matchbar.classList.remove('is-countdown'); matchbar.classList.add('is-live');
          document.querySelector('#modeLabel').textContent = 'LIVE FREE DUEL';
          startMatchClock();
          if (matchPaused) {
            showOverlay('OPPONENT RECONNECTING','Match paused.','Your match is restored. Waiting for the other player to reconnect.','◷','Waiting…');
            setStatus('Your match is restored. Waiting for your opponent…', true);
          } else {
            overlay.classList.add('hidden');
            setConnection('online','ONLINE');
            setStatus(`Match resumed with ${names.opponentName}.`);
          }
        }
        updateButtons();
        break;
      }
      case 'match_expired':
        setResumeFlag(false);
        phase = 'finished'; matchPaused = false; playerIndex = message.playerIndex;
        if (message.players) applyPlayerIdentity(message.players, message.playerIndex);
        snapshot = message.state || snapshot;
        clearInterval(clockTimer); matchbar.classList.remove('is-live','is-countdown');
        document.querySelector('#modeLabel').textContent = 'DUEL COMPLETE';
        draw(); updateScores(); updateClock(); updateButtons();
        recordMatchResult(message.winner===null?'DRAW':message.winner===playerIndex?'VICTORY':'DEFEAT',message.reason||'reconnect_timeout');
        if (message.winner === null) {
          showResultOverlay('MATCH ENDED','No winner.','Both players lost connection before either returned.','↻','Find a new duel','DRAW');
          setStatus('The reconnect window expired for both players.');
        } else if (message.winner === playerIndex) {
          showResultOverlay('YOU WIN BY FORFEIT','Your opponent did not reconnect.','The 15-second reconnect window expired.','✳','Find a new duel','VICTORY');
          setStatus('Your opponent did not reconnect in time.');
        } else {
          showResultOverlay('MATCH ENDED','Reconnect window expired.','The match ended while you were disconnected.','↻','Find a new duel','DEFEAT');
          setStatus('Your reconnect window expired.');
        }
        break;
      case 'resume_unavailable':
        setResumeFlag(false);
        phase = 'finished'; matchPaused = false; clearInterval(clockTimer);
        document.querySelector('#modeLabel').textContent = 'DUEL COMPLETE';
        showOverlay('MATCH NOT RESTORED','Reconnect window expired.','This match is no longer active. Start a new free duel when you are ready.','↻','Find a new duel');
        setStatus('This match could not be restored.');
        updateButtons();
        break;
      case 'queue':
        phase = 'queued'; updateButtons(); setConnection('searching','FINDING MATCH');
        overlay.classList.add('hidden');
        setStatus('Looking for another player… You can cancel any time.', true);
        document.querySelector('#modeLabel').textContent = 'FREE DUEL · QUEUE';
        break;
      case 'queue_cancelled':
        phase = 'idle'; updateButtons(); setConnection('online','ONLINE');
        setStatus('Search cancelled. Find an opponent when ready.');
        document.querySelector('#modeLabel').textContent = 'FREE DUEL · IDLE';
        showOverlay('FREE MATCHMAKING','Find your opponent.','Join the queue and get matched with another player online.');
        break;
      case 'match_found':
        setResumeFlag(true);
        activeMatchId=message.matchId||crypto.randomUUID();
        try{sessionStorage.setItem('snakeDuelActiveMatchId',activeMatchId);}catch{}
        phase = 'countdown'; matchPaused = false;
        const { opponentName } = applyPlayerIdentity(message.players, message.playerIndex);
        setStatus(`Matched with ${opponentName}. Get ready!`);
        updateButtons();
        document.querySelector('#modeLabel').textContent = 'OPPONENT FOUND';
        matchbar.classList.add('is-countdown');
        showOverlay('OPPONENT FOUND','Get ready!',seatColorCopy,'✳','Starting…');
        startButton.disabled = true;
        break;
      case 'countdown':
        phase = 'countdown';
        document.querySelector('#overlayTitle').textContent = String(message.seconds);
        document.querySelector('#overlayCopy').textContent = seatColorCopy || 'Take your starting position.';
        break;
      case 'match_start':
        phase = 'playing'; matchPaused = false; snapshot = message.state; elapsedSeconds = 0;
        overlay.classList.add('hidden'); matchbar.classList.remove('is-countdown'); matchbar.classList.add('is-live');
        document.querySelector('#modeLabel').textContent = 'LIVE FREE DUEL';
        setStatus('Duel live. Collect fruit and stay alive.');
        startMatchClock();
        draw(); updateScores(); updateClock(); updateButtons();
        break;
      case 'state':
        snapshot = message.state; phase = 'playing'; draw(); updateScores(); updateClock();
        break;
      case 'opponent_disconnected':
        phase = message.phase || phase;
        matchPaused = true;
        snapshot = message.state || snapshot;
        clearInterval(clockTimer);
        draw(); updateScores(); updateClock();
        document.querySelector('#modeLabel').textContent = 'MATCH PAUSED';
        showOverlay('OPPONENT DISCONNECTED','Match paused.',`Waiting up to ${message.reconnectInSeconds || 15} seconds for your opponent to return.`,'◷','Waiting…');
        startButton.disabled = true;
        setStatus('Your opponent lost connection. The match is paused for up to 15 seconds.', true);
        break;
      case 'opponent_reconnected':
        snapshot = message.state || snapshot;
        phase = message.phase || phase;
        matchPaused = Boolean(message.paused);
        draw(); updateScores(); updateClock();
        if (phase === 'playing') {
          matchbar.classList.remove('is-countdown'); matchbar.classList.add('is-live');
          document.querySelector('#modeLabel').textContent = matchPaused ? 'MATCH PAUSED' : 'LIVE FREE DUEL';
          if (matchPaused) {
            showOverlay('OPPONENT RECONNECTED','Match paused.','Waiting for the other player to reconnect.','◷','Waiting…');
          } else {
            overlay.classList.add('hidden');
            startMatchClock();
            setStatus('Opponent reconnected. The duel continues.');
          }
        } else if (phase === 'countdown') {
          matchbar.classList.remove('is-live'); matchbar.classList.add('is-countdown');
          document.querySelector('#modeLabel').textContent = matchPaused ? 'MATCH PAUSED' : 'OPPONENT FOUND';
          if (matchPaused) showOverlay('OPPONENT RECONNECTED','Match paused.','Waiting for the other player to reconnect.','◷','Waiting…');
          else {
            showOverlay('OPPONENT RECONNECTED',String(message.countdownSeconds || 1),seatColorCopy,'✳','Starting…');
            setStatus('Opponent reconnected. The countdown continues.');
          }
        }
        updateButtons();
        break;
      case 'match_over':
        if (intentionallyLeaving) { intentionallyLeaving = false; break; }
        setResumeFlag(false);
        phase = 'finished'; matchPaused = false; snapshot = message.state || snapshot;
        clearInterval(clockTimer); draw(); updateScores(); updateClock();
        recordMatchResult(message.winner===null?'DRAW':message.winner===playerIndex?'VICTORY':'DEFEAT');
        matchbar.classList.remove('is-live','is-countdown');
        document.querySelector('#modeLabel').textContent = 'DUEL COMPLETE';
        updateButtons();
        if (message.winner === null) {
          showResultOverlay('DRAW','Both snakes are out.','That was close. Queue up for another free duel.','↻','Play again','DRAW');
          setStatus('Draw match. Both snakes crashed in the same tick.');
        } else if (message.winner === playerIndex) {
          showResultOverlay('YOU WIN','Last snake standing.','Nice run. Find another opponent for a rematch.','✳','Play again','VICTORY');
          setStatus('Victory. Your opponent is out.');
        } else {
          showResultOverlay('MATCH OVER','Your opponent wins.','Queue again when you are ready for another duel.','↻','Play again','DEFEAT');
          setStatus('Defeat. Find another opponent for a rematch.');
        }
        break;
      case 'opponent_left':
        setResumeFlag(false);
        phase = 'finished'; matchPaused = false; snapshot = message.state || snapshot;
        clearInterval(clockTimer); matchbar.classList.remove('is-live','is-countdown');
        draw(); updateScores(); updateClock(); updateButtons();
        recordMatchResult('VICTORY','opponent_left');
        showResultOverlay('OPPONENT LEFT','You win by forfeit.','Your opponent disconnected. Find another free duel.','✳','Play again','VICTORY');
        setStatus('Opponent disconnected. Victory awarded by forfeit.');
        document.querySelector('#modeLabel').textContent = 'DUEL COMPLETE';
        break;
      case 'error':
        setStatus(message.message || 'Something went wrong.');
        break;
      case 'pong':
        break;
    }
  }

  function updateButtons() {
    const isQueued = phase === 'queued';
    const inMatch = phase === 'countdown' || phase === 'playing' || phase === 'reconnecting';
    const canPlay = Boolean(currentUser && currentSession?.access_token);
    findButton.disabled = inMatch || matchPaused;
    findButton.innerHTML = isQueued ? 'Cancel search <span>×</span>' : canPlay ? 'Find opponent <span>↗</span>' : 'Sign in to play <span>↗</span>';
    startButton.disabled = inMatch || matchPaused;
    if (!inMatch) startButton.innerHTML = canPlay ? 'Find a free duel <span>→</span>' : 'Sign in to play <span>→</span>';
  }

  function enterQueue() {
    if (phase === 'queued') { send({type:'cancel_queue'}); return; }
    if (!currentUser || !currentSession?.access_token) {
      setStatus('Create an account or sign in with email before joining a match.');
      const form=document.querySelector('#accountForm'); form.hidden=false;
      form.scrollIntoView({behavior:'smooth',block:'center'});
      document.querySelector('#accountMessage').textContent='An email account is required to play.';
      return;
    }
    if (phase === 'finished') { setResumeFlag(false); phase = 'idle'; matchPaused = false; snapshot = null; matchbar.classList.remove('is-live','is-countdown'); }
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      connect();
      if (SERVER_URL) wantsQueue = true;
      setStatus(SERVER_URL ? 'Connecting to the match server…' : 'Set the game server URL in config.js first.');
      return;
    }
    send({type:'join_queue', name:playerName});
    setConnection('searching','FINDING MATCH');
    setStatus('Looking for another player… You can cancel any time.', true);
    findButton.disabled = true;
  }

  function sendTurn(name) {
    if (phase !== 'playing' || matchPaused || !directions[name]) return;
    const dir = directions[name];
    const current = snapshot?.snakes?.[playerIndex]?.direction;
    if (current && dir.x === -current.x && dir.y === -current.y) return;
    send({type:'turn', direction:name});
  }

  function updateScores() {
    if (!snapshot?.scores) return;
    scoreEls[0].textContent = String(snapshot.scores[playerIndex] ?? 0).padStart(2,'0');
    scoreEls[1].textContent = String(snapshot.scores[1-playerIndex] ?? 0).padStart(2,'0');
    updatePace();
  }

  function updatePace() {
    const speeds = snapshot?.speedMultipliers;
    if (!Array.isArray(speeds)) return;
    const selfSpeed = Number(speeds[playerIndex] || 1).toFixed(1);
    const opponentSpeed = Number(speeds[1-playerIndex] || 1).toFixed(1);
    document.querySelector('#matchPace').textContent = `PACE ${selfSpeed}× / ${opponentSpeed}×`;
  }

  function updateClock() {
    if (snapshot?.elapsedSeconds !== undefined) elapsedSeconds = snapshot.elapsedSeconds;
    document.querySelector('#matchClock').textContent = `${String(Math.floor(elapsedSeconds/60)).padStart(2,'0')}:${String(elapsedSeconds%60).padStart(2,'0')}`;
  }

  function draw() {
    ctx.fillStyle = '#0b110e'; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.strokeStyle = 'rgba(135,164,139,.055)'; ctx.lineWidth=1;
    for(let i=0;i<=size;i++){const p=i*cell+.5;ctx.beginPath();ctx.moveTo(p,0);ctx.lineTo(p,canvas.height);ctx.stroke();ctx.beginPath();ctx.moveTo(0,p);ctx.lineTo(canvas.width,p);ctx.stroke();}
    if (!snapshot) { updateScores(); return; }
    if(snapshot.food) drawApple(snapshot.food);
    snapshot.snakes?.forEach((snake,player)=>snake.body.forEach((part,index)=>{
      if(index===0){drawSnakeHead(part,snake,colors[player]);return;}
      ctx.fillStyle = player===0 ? `hsl(89 72% ${52-Math.min(index,12)*1.05}%)` : `hsl(5 80% ${67-Math.min(index,12)*1.05}%)`;
      const inset=3;ctx.beginPath();ctx.roundRect(part.x*cell+inset,part.y*cell+inset,cell-inset*2,cell-inset*2,5);ctx.fill();
    }));
  }

  function drawApple(point) {
    const cx = point.x * cell + cell / 2;
    const cy = point.y * cell + cell / 2;
    const scale = cell / 24;
    ctx.save();
    ctx.shadowColor = '#ff5261';
    ctx.shadowBlur = 13 * scale;
    const appleGradient = ctx.createLinearGradient(cx - 9*scale, cy - 8*scale, cx + 8*scale, cy + 9*scale);
    appleGradient.addColorStop(0, '#ff9b8c');
    appleGradient.addColorStop(.42, '#f34e59');
    appleGradient.addColorStop(1, '#b91f3b');
    ctx.fillStyle = appleGradient;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 3*scale);
    ctx.bezierCurveTo(cx - 4*scale, cy - 10*scale, cx - 11*scale, cy - 7*scale, cx - 10*scale, cy);
    ctx.bezierCurveTo(cx - 10*scale, cy + 7*scale, cx - 4*scale, cy + 10*scale, cx, cy + 8*scale);
    ctx.bezierCurveTo(cx + 4*scale, cy + 10*scale, cx + 10*scale, cy + 6*scale, cx + 10*scale, cy);
    ctx.bezierCurveTo(cx + 11*scale, cy - 7*scale, cx + 4*scale, cy - 10*scale, cx, cy - 3*scale);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#8f2635';
    ctx.lineWidth = 1*scale;
    ctx.stroke();
    ctx.strokeStyle = '#714425';
    ctx.lineWidth = 2*scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6*scale);
    ctx.quadraticCurveTo(cx + 1*scale, cy - 11*scale, cx + 4*scale, cy - 11*scale);
    ctx.stroke();
    ctx.fillStyle = '#8ddc72';
    ctx.beginPath();
    ctx.ellipse(cx + 5*scale, cy - 9*scale, 4*scale, 2*scale, -.45, 0, Math.PI*2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,239,205,.75)';
    ctx.beginPath();
    ctx.ellipse(cx - 5*scale, cy - 2*scale, 1.4*scale, 2.5*scale, -.25, 0, Math.PI*2);
    ctx.fill();
    ctx.restore();
  }

  function drawSnakeHead(part, snake, color) {
    const x = part.x * cell;
    const y = part.y * cell;
    const direction = snake.direction || {x:1,y:0};
    const perpendicular = {x:-direction.y,y:direction.x};
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x+2,y+2,cell-4,cell-4,7);
    ctx.fill();
    ctx.shadowBlur = 0;
    for (const side of [-1,1]) {
      const eyeX = x + cell/2 + direction.x*4 + perpendicular.x*4*side;
      const eyeY = y + cell/2 + direction.y*4 + perpendicular.y*4*side;
      ctx.fillStyle = '#f7fff0';
      ctx.beginPath();
      ctx.arc(eyeX,eyeY,2.8,0,Math.PI*2);
      ctx.fill();
      ctx.fillStyle = '#172019';
      ctx.beginPath();
      ctx.arc(eyeX+direction.x,eyeY+direction.y,1.35,0,Math.PI*2);
      ctx.fill();
    }
    ctx.restore();
  }

  function updateFullscreenButton() {
    const nativeFullscreen = document.fullscreenElement === gameColumn || document.webkitFullscreenElement === gameColumn;
    const expanded = gameColumn.classList.contains('is-expanded');
    const active = nativeFullscreen || expanded;
    fullscreenLabel.textContent = active ? 'Exit full screen' : 'Full screen';
    fullscreenIcon.textContent = active ? '⤢' : '⛶';
    fullscreenButton.setAttribute('aria-label', active ? 'Exit full screen' : 'Enter full screen');
    fullscreenButton.title = active ? 'Exit full screen' : 'Use full screen to keep the board in view';
  }

  async function toggleFullscreen() {
    const nativeFullscreen = document.fullscreenElement === gameColumn || document.webkitFullscreenElement === gameColumn;
    if (nativeFullscreen) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) await exit.call(document);
      return;
    }
    if (gameColumn.classList.contains('is-expanded')) {
      gameColumn.classList.remove('is-expanded');
      updateFullscreenButton();
      return;
    }
    const request = gameColumn.requestFullscreen || gameColumn.webkitRequestFullscreen;
    if (request) {
      try { await request.call(gameColumn); }
      catch { gameColumn.classList.add('is-expanded'); }
    } else {
      gameColumn.classList.add('is-expanded');
    }
    updateFullscreenButton();
  }

  document.querySelector('#accountToggle').addEventListener('click',()=>{const form=document.querySelector('#accountForm');form.hidden=!form.hidden;if(!form.hidden){document.querySelector('#accountMessage').textContent=supabaseClient?'':'Add the Supabase URL and publishable key in supabase-config.js first.';}});
  document.querySelector('#authModeToggle').addEventListener('click',()=>setAuthMode(authMode==='signin'?'signup':'signin'));
  document.querySelector('#accountForm').addEventListener('submit',async event=>{
    event.preventDefault();if(!supabaseClient){renderAccountState();return;}
    const email=document.querySelector('#accountEmail').value.trim();
    const requestedName=cleanPlayerName(document.querySelector('#signupName').value);
    const password=document.querySelector('#accountPassword').value;
    if(authMode==='signup'&&Array.from(requestedName).length<2){setAccountMessage('Choose a player name with at least 2 characters.','error');document.querySelector('#signupName').focus();return;}
    const submit=document.querySelector('#authSubmit');
    const resendButton=document.querySelector('#resendConfirmation');
    submit.disabled=true;
    setAccountMessage(authMode==='signup'?'Creating your account…':authMode==='recovery'?'Updating your password…':'Signing in…');
    try{
      if(authMode==='recovery'){
        const {error}=await supabaseClient.auth.updateUser({password});
        if(error)throw error;
        setAccountMessage('Your password has been updated. You can now play.','success');
        document.querySelector('#accountForm').hidden=true;
        return;
      }
      const result=authMode==='signup'
        ?await supabaseClient.auth.signUp({email,password,options:{data:{display_name:requestedName},emailRedirectTo:location.origin+location.pathname}})
        :await supabaseClient.auth.signInWithPassword({email,password});
      if(result.error)throw result.error;
      if(authMode==='signup'&&result.data.user?.identities?.length===0){
        setAuthMode('signin');
        resendButton.hidden=false;
        setAccountMessage('This email is already registered. Sign in, reset your password, or resend the confirmation email.','error');
      }else if(authMode==='signup'&&!result.data.session){
        setPlayerName(requestedName);
        setAccountMessage('Check your email and confirm your account, then sign in here.','success');
        resendButton.hidden=false;
      }else{
        if(authMode==='signup')setPlayerName(requestedName);
        setAccountMessage('Account connected. Loading your match history…','success');
        resendButton.hidden=true;
        document.querySelector('#accountForm').hidden=true;
      }
    }catch(error){
      const errorText=error.message||'Could not connect your account.';
      const emailUnconfirmed=error.code==='email_not_confirmed'||/email.*not confirmed|not confirmed/i.test(errorText);
      if(authMode==='signup'&&/already registered|already exists/i.test(errorText)){
        setAuthMode('signin');
        resendButton.hidden=false;
        setAccountMessage('This email is already registered. Sign in, reset your password, or resend the confirmation email.','error');
      }else{
        setAccountMessage(errorText,'error');
        if(authMode==='signup'||emailUnconfirmed)resendButton.hidden=false;
      }
    }finally{submit.disabled=false;}
  });
  document.querySelector('#forgotPassword').addEventListener('click',async()=>{
    const email=document.querySelector('#accountEmail').value.trim();
    const button=document.querySelector('#forgotPassword');
    if(!email){setAccountMessage('Enter your email address first.','error');document.querySelector('#accountEmail').focus();return;}
    button.disabled=true;
    setAccountMessage('Sending a password reset email…');
    try{
      const {error}=await supabaseClient.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
      if(error)throw error;
      setAccountMessage('If an account exists for this email, a password reset link will be sent.','success');
    }catch(error){setAccountMessage(error.message||'Could not send the reset email.','error');}
    finally{button.disabled=false;}
  });
  document.querySelector('#resendConfirmation').addEventListener('click',async()=>{
    const email=document.querySelector('#accountEmail').value.trim();const button=document.querySelector('#resendConfirmation');
    if(!email){setAccountMessage('Enter your email address first.','error');document.querySelector('#accountEmail').focus();return;}
    button.disabled=true;setAccountMessage('Sending a new confirmation email…');
    try{const {error}=await supabaseClient.auth.resend({type:'signup',email,options:{emailRedirectTo:location.origin+location.pathname}});if(error)throw error;setAccountMessage('A new confirmation email was sent. Use the newest email link.','success');}
    catch(error){setAccountMessage(error.message||'Could not resend the confirmation email.','error');}
    finally{button.disabled=false;}
  });
  document.querySelector('#displayNameTools').hidden=!currentUser;
  document.querySelector('#editDisplayNameButton').addEventListener('click',()=>{
    document.querySelector('#displayNameInput').value=playerName;
    document.querySelector('#displayNameForm').hidden=false;
    document.querySelector('#editDisplayNameButton').hidden=true;
    document.querySelector('#displayNameInput').focus();
  });
  document.querySelector('#cancelDisplayNameButton').addEventListener('click',()=>{
    document.querySelector('#displayNameForm').hidden=true;
    document.querySelector('#editDisplayNameButton').hidden=false;
    document.querySelector('#displayNameMessage').textContent='';
  });
  document.querySelector('#displayNameForm').addEventListener('submit',async event=>{
    event.preventDefault();
    const name=cleanPlayerName(document.querySelector('#displayNameInput').value);
    const message=document.querySelector('#displayNameMessage');
    const save=document.querySelector('#saveDisplayNameButton');
    if(Array.from(name).length<2){message.textContent='Choose a name with at least 2 characters.';message.className='is-error';return;}
    save.disabled=true;message.className='';message.textContent='Saving your player name…';
    try{
      const {data,error}=await supabaseClient.auth.updateUser({data:{display_name:name}});
      if(error)throw error;
      currentUser=data.user||currentUser;
      setPlayerName(name);
      renderMatchHistory();
      if(socket?.readyState===WebSocket.OPEN)sendHello();
      message.className='is-success';message.textContent='Your player name has been updated.';
      document.querySelector('#displayNameForm').hidden=true;
      document.querySelector('#editDisplayNameButton').hidden=false;
    }catch(error){message.className='is-error';message.textContent=error.message||'Could not save your player name.';}
    finally{save.disabled=false;}
  });
  document.querySelector('#signOutButton').addEventListener('click',async()=>{if(!supabaseClient)return;const {error}=await supabaseClient.auth.signOut();document.querySelector('#accountMessage').textContent=error?error.message:'Signed out. Guest stats remain in this browser.';});
  setAuthMode('signin');
  findButton.addEventListener('click', enterQueue);
  startButton.addEventListener('click', enterQueue);
  fullscreenButton.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', updateFullscreenButton);
  document.addEventListener('webkitfullscreenchange', updateFullscreenButton);
  document.querySelector('#restartButton').addEventListener('click', () => {
    if (phase === 'queued') { send({type:'cancel_queue'}); return; }
    if (phase === 'playing' || phase === 'countdown') { recordMatchResult('DEFEAT','left_match'); setResumeFlag(false); intentionallyLeaving=true; send({type:'leave_match'}); phase='idle'; snapshot=null; clearInterval(clockTimer); }
    showOverlay('FREE MATCHMAKING','Find your opponent.','Join the queue and get matched with another player online.');
    matchbar.classList.remove('is-live','is-countdown');
    document.querySelector('#modeLabel').textContent='FREE DUEL · IDLE';
    setStatus('Ready when you are.'); updateButtons(); draw();
  });

  document.addEventListener('keydown', event => {
    const editableSelector='input, textarea, select, [contenteditable="true"]';
    const eventTargetIsEditable=event.target instanceof Element&&event.target.closest(editableSelector);
    const activeElementIsEditable=document.activeElement instanceof Element&&document.activeElement.closest(editableSelector);
    if(eventTargetIsEditable||activeElementIsEditable)return;
    if(event.key==='Escape'&&gameColumn.classList.contains('is-expanded')){gameColumn.classList.remove('is-expanded');updateFullscreenButton();return;}
    const keys = {ArrowUp:'up',w:'up',W:'up',ArrowDown:'down',s:'down',S:'down',ArrowLeft:'left',a:'left',A:'left',ArrowRight:'right',d:'right',D:'right'};
    const direction = keys[event.key];
    if(direction){event.preventDefault();sendTurn(direction);}
  });
  document.querySelectorAll('[data-dir]').forEach(button => button.addEventListener('pointerdown',event=>{event.preventDefault();sendTurn(button.dataset.dir);}));
  window.addEventListener('beforeunload',()=>{shouldConnect=false;socket?.close();});
  setInterval(()=>send({type:'ping'}),20000);
  if (phase === 'reconnecting') showOverlay('RECONNECTING','Restoring your match…','The match is paused while we reconnect you.','◷','Reconnecting…');
  renderMatchHistory();
  draw(); updateButtons(); updateFullscreenButton();
  initializeAuth().then(()=>connect()).catch(()=>connect());
})();
