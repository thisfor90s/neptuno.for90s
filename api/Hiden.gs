/** Hiden backend. Single-owner vault; encrypted envelopes only. */
const HIDEN_HEADERS = ['idx','merchant','username','web_password','atm_password','email','status','created_at','updated_at','owner_id','archived'];
const HIDEN_SESSION_SECONDS = 300;
const HIDEN_IDLE_SECONDS = 20;
const HIDEN_REVEAL_SECONDS = 60;
const HIDEN_KDF_ITERATIONS = 600000;
const HIDEN_BACKEND_DEBUG = true;

// Log only fixed diagnostic messages, never request or response contents.
function hidenDebug_(message) {
  if (HIDEN_BACKEND_DEBUG) Logger.log('[HIDEN] ' + message);
}

function hidenDigest_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)
    .map(function(b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function hidenEqual_(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i=0;i<a.length;i++) diff |= a.charCodeAt(i)^b.charCodeAt(i);
  return diff === 0;
}
function hidenConfig_() {
  var p = PropertiesService.getScriptProperties();
  var c = {owner:p.getProperty('HIDEN_OWNER_ID'), salt:p.getProperty('HIDEN_MASTER_SALT'), verifier:p.getProperty('HIDEN_MASTER_HASH'), encryptionKey:p.getProperty('HIDEN_ENCRYPTION_KEY')};
  if (!/^[a-f0-9]{64}$/.test(c.encryptionKey || '') || !c.owner || !/^[a-f0-9]{32}$/.test(c.salt || '') || !/^[a-f0-9]{64}$/.test(c.verifier || '')) throw new Error('Vault is not configured');
  hidenDebug_('Configuration validated');
  return c;
}
// Derive a separate AES-256 key for each record from a random server secret.
function hidenRecordKey_(config,id) {
  return Utilities.computeHmacSha256Signature('hiden-record-v2:'+hidenId_(id),config.encryptionKey)
    .map(function(b){return ('0'+(b&255).toString(16)).slice(-2);}).join('');
}
function hidenToken_() { return Utilities.getUuid().replace(/-/g,'') + Utilities.getUuid().replace(/-/g,''); }
function hidenCacheKey_(token) { return 'hiden:s:' + hidenDigest_(token); }
function hidenSession_(payload, config, cache) {
  if (!/^[a-f0-9]{64}$/.test(payload.token || '')) throw new Error('Authorization required');
  var key = hidenCacheKey_(payload.token);
  var raw = cache.get(key);
  if (!raw) throw new Error('Authorization expired');
  var session = JSON.parse(raw);
  if (session.owner !== config.owner || !Number.isFinite(session.expires) || !Number.isFinite(session.idleExpires) || Math.min(session.expires,session.idleExpires) <= Date.now()) { cache.remove(key); throw new Error('Authorization expired'); }
  hidenDebug_('Session validated');
  return {key:key, session:session};
}
// Renew only after a validated request; never extend the absolute deadline.
function hidenTouch_(auth,cache) {
  var now=Date.now();
  if (Math.min(auth.session.expires,auth.session.idleExpires)<=now) {
    cache.remove(auth.key); throw new Error('Authorization expired');
  }
  auth.session.idleExpires=Math.min(auth.session.expires,now+HIDEN_IDLE_SECONDS*1000);
  cache.put(auth.key,JSON.stringify(auth.session),Math.max(1,Math.ceil((auth.session.idleExpires-now)/1000)));
  return {idle_expires_in_ms:auth.session.idleExpires-now,expires_in_ms:auth.session.expires-now};
}

function hidenGrant_(auth,id) {
  if (!auth.session.grants || !(auth.session.grants[id] > Date.now())) throw new Error('Reveal this record first');
}
function hidenId_(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) throw new Error('Invalid record ID');
  return id;
}
function hidenText_(value, required) {
  if (typeof value !== 'string' || value.length > 512 || (required && !value.trim())) throw new Error('Invalid text field');
  return value;
}
// Envelope: v1.<base64url 12-byte IV>.<base64url ciphertext and 16-byte GCM tag>.
function hidenEnvelope_(value, required) {
  if (!required && value === '') return '';
  if (typeof value !== 'string' || value.length > 8192 || !/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{23,}$/.test(value)) throw new Error('Invalid encrypted envelope');
  var parts = value.split('.');
  if (Utilities.base64DecodeWebSafe(parts[1]).length !== 12 || Utilities.base64DecodeWebSafe(parts[2]).length < 17) throw new Error('Invalid encrypted envelope');
  return value;
}
function hidenRecord_(record) {
  if (!record || typeof record !== 'object') throw new Error('Invalid record');
  return [hidenText_(record.merchant,true),hidenText_(record.username,false),hidenEnvelope_(record.web_password,true),hidenEnvelope_(record.atm_password,false),hidenText_(record.email,false)];
}
function hidenReadRows_() {
  var rows = Sheets.Spreadsheets.Values.get(MY_SPACE_SHEET_ID, "'"+HIDEN_SHEET_NAME+"'!A:K", {valueRenderOption:'UNFORMATTED_VALUE'}).values || [];
  if (!rows.length || HIDEN_HEADERS.some(function(h,i){return rows[0][i]!==h;})) throw new Error('Invalid Hiden headers');
  hidenDebug_('Spreadsheet read and headers validated; rows=' + (rows.length - 1));
  return rows.slice(1);
}
function hidenFind_(rows,id,owner) {
  var matches=[];
  rows.forEach(function(r,i){if(r[0]===id) matches.push({row:r,index:i+2});});
  if(matches.length!==1 || matches[0].row[9]!==owner || matches[0].row[6]!=='h') throw new Error('Record not found');
  return matches[0];
}
function hidenArchived_(value) {
  if (value == null || value === '') return false;
  if (typeof value !== 'boolean') throw new Error('Invalid archived value');
  return value;
}
function hidenPublic_(r) { return {idx:r[0],merchant:r[1],username:r[2],has_web_password:!!r[3],has_atm_password:!!r[4],email:r[5],status:r[6],created_at:r[7],updated_at:r[8],archived:hidenArchived_(r[10])}; }
function hidenWrite_(index,row) {
  row = row.slice();
  row[10] = hidenArchived_(row[10]);
  hidenDebug_('Spreadsheet write started');
  var range="'"+HIDEN_SHEET_NAME+"'!A"+index+':K'+index;
  Sheets.Spreadsheets.Values.update({values:[row]},MY_SPACE_SHEET_ID,range,{valueInputOption:'RAW'});
  var actual=Sheets.Spreadsheets.Values.get(MY_SPACE_SHEET_ID,range,{valueRenderOption:'UNFORMATTED_VALUE'}).values[0];
  if(actual[10] !== row[10] || row.some(function(v,i){return String(actual[i] == null ? '' : actual[i])!==String(v);})) throw new Error('Write could not be verified');
  hidenDebug_('Spreadsheet write verified');
}
function hidenDispatch_(action,payload) {
  var start=Date.now();
  var allowed=['getHidenConfig','hidenAuthenticate','getHidenData','revealHidenRecord','hidenPrepareRecord','saveHidenRecord','updateHidenRecord','softDeleteHidenRecord','setHidenArchived','hidenTouch','hidenLock'];
  var label=allowed.indexOf(action)>=0?action:'unknown';
  hidenDebug_('START ' + label);
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(10000)) { hidenDebug_('REJECTED: vault busy'); return apiError('Vault is busy'); }
  try {
    var result=apiSuccess(hidenExecute_(action,payload || {}));
    hidenDebug_('SUCCESS ' + label);
    return result;
  } catch(error) {
    // Only allow known, fixed error messages in logs.
    var safeErrors=['Vault is not configured','Authorization required','Authorization expired','Reveal this record first','Invalid record ID','Invalid text field','Invalid encrypted envelope','Invalid record','Invalid Hiden headers','Record not found','Write could not be verified','Try again later','Invalid authorization','Record ID already exists','Record changed; reload','Unknown Hiden action','Invalid archived value','Invalid record version'];
    hidenDebug_('FAIL ' + label + ': ' + (safeErrors.indexOf(error.message)>=0?error.message:'Unexpected error or storage failure'));
    return apiError('Hiden operation failed: '+ (error.hidenSafe ? error.message : 'Request rejected or storage unavailable'));
  } finally { lock.releaseLock(); hidenDebug_('END ' + label + ' | ' + (Date.now()-start) + ' ms'); }
}
function hidenVerifyProof_(proof,c,props) {
    var now=Date.now(), until=Number(props.getProperty('HIDEN_AUTH_BLOCK_UNTIL')||0);
    if(until>now) throw new Error('Try again later');
    if(typeof proof!=='string'||! /^[a-f0-9]{64}$/.test(proof)||!hidenEqual_(hidenDigest_(proof),c.verifier)) {
      var failures=Number(props.getProperty('HIDEN_AUTH_FAILURES')||0)+1;
      props.setProperty('HIDEN_AUTH_FAILURES',String(failures>=5?0:failures));
      if(failures>=5) props.setProperty('HIDEN_AUTH_BLOCK_UNTIL',String(now+300000));
      throw new Error('Invalid authorization');
    }
    props.deleteProperty('HIDEN_AUTH_FAILURES'); props.deleteProperty('HIDEN_AUTH_BLOCK_UNTIL');
    hidenDebug_('Authentication proof accepted');
}
// Archive changes only the version and archive flag, never encrypted fields.
function hidenArchivePlan_(payload, row) {
  if (typeof payload.archived !== 'boolean') throw new Error('Invalid archived value');
  if (payload.expected_updated_at !== row[8]) throw new Error('Record changed; reload');
  var current = hidenArchived_(row[10]);
  var next = row.slice();
  if (current === payload.archived) return {changed:false,row:next};
  var previous = Date.parse(row[8]);
  if (!Number.isFinite(previous)) throw new Error('Invalid record version');
  next[8] = new Date(Math.max(Date.now(),previous+1)).toISOString();
  next[10] = payload.archived;
  return {changed:true,row:next};
}
function hidenRevokeArchiveGrant_(auth, id, cache) {
  var remaining = Math.min(auth.session.expires,auth.session.idleExpires) - Date.now();
  if (remaining <= 0) { cache.remove(auth.key); throw new Error('Authorization expired'); }
  if (auth.session.grants) delete auth.session.grants[id];
  cache.put(auth.key,JSON.stringify(auth.session),Math.max(1,Math.ceil(remaining/1000)));
  hidenDebug_('Record reveal grant revoked');
}
function hidenSetArchived_(payload,found,auth,cache) {
  hidenDebug_('Archive operation started');
  var plan = hidenArchivePlan_(payload,found.row);
  hidenDebug_('Archive value and record version validated');
  hidenRevokeArchiveGrant_(auth,found.row[0],cache);
  if (plan.changed) {
    var prefix = "'"+HIDEN_SHEET_NAME+"'!";
    var index = found.index;
    hidenDebug_('Archive metadata write started');
    Sheets.Spreadsheets.Values.batchUpdate({valueInputOption:'RAW',data:[
      {range:prefix+'I'+index,values:[[plan.row[8]]]},
      {range:prefix+'K'+index,values:[[plan.row[10]]]}
    ]},MY_SPACE_SHEET_ID);
    var actual = (Sheets.Spreadsheets.Values.get(MY_SPACE_SHEET_ID,prefix+'A'+index+':K'+index,{valueRenderOption:'UNFORMATTED_VALUE'}).values || [])[0] || [];
    if (actual[10] !== plan.row[10] || HIDEN_HEADERS.some(function(h,i){
      return String(actual[i] == null ? '' : actual[i]) !== String(plan.row[i] == null ? '' : plan.row[i]);
    })) throw new Error('Write could not be verified');
    hidenDebug_('Archive metadata and record integrity verified');
  } else { hidenDebug_('Archive state already matches'); }
  hidenDebug_('General session preserved');
  return {verified:true,changed:plan.changed,archived:hidenArchived_(plan.row[10]),item:hidenPublic_(plan.row)};
}
function hidenExecute_(action,payload) {
  var c=hidenConfig_(), cache=CacheService.getScriptCache(), props=PropertiesService.getScriptProperties();
  if(action==='getHidenConfig') return {salt:c.salt,iterations:HIDEN_KDF_ITERATIONS,version:2};
  if(action==='hidenAuthenticate') {
    hidenVerifyProof_(payload.proof,c,props);
    var now=Date.now();
    var token=hidenToken_();
    cache.put(hidenCacheKey_(token),JSON.stringify({owner:c.owner,expires:now+HIDEN_SESSION_SECONDS*1000,idleExpires:now+HIDEN_IDLE_SECONDS*1000,grants:{}}),HIDEN_IDLE_SECONDS);
    hidenDebug_('Session created');
    return {token:token,expires_in:HIDEN_SESSION_SECONDS,idle_expires_in_ms:HIDEN_IDLE_SECONDS*1000};
  }
  var auth=hidenSession_(payload,c,cache);
  if(action==='hidenLock') {cache.remove(auth.key);hidenDebug_('Session revoked');return {locked:true};}
  if(action==='hidenTouch') return hidenTouch_(auth,cache);
  hidenTouch_(auth,cache);
  var rows=hidenReadRows_();
  if(action==='getHidenData') return {items:rows.filter(function(r){return r[9]===c.owner&&r[6]==='h';}).map(hidenPublic_)};
  var id=hidenId_(payload.id);
  if (action === 'hidenPrepareRecord') {

    hidenDebug_('Preparing new record');

    // The active session has already been validated.
    hidenDebug_('Using existing authorized session');

    if (rows.some(function(r) {
      return r[0] === id;
    })) {
      throw new Error('Record ID already exists');
    }

    var encryptionKey = hidenRecordKey_(c, id);

    hidenDebug_('Record key successfully prepared');

    return {
      idx: id,
      encryption_key: encryptionKey
    };
  }
  if(action==='saveHidenRecord') {
    var fields=hidenRecord_(payload.record), existing=rows.filter(function(r){return r[0]===id;});
    if(existing.length) {
      if(existing.length===1&&existing[0][9]===c.owner&&existing[0][6]==='h'&&fields.every(function(v,i){return existing[0][i+1]===v;})) return {created:true,verified:true,item:hidenPublic_(existing[0])};
      throw new Error('Record ID already exists');
    }
    var stamp=new Date().toISOString(), row=[id].concat(fields,['h',stamp,stamp,c.owner,false]);
    hidenWrite_(rows.length+2,row);return {created:true,verified:true,item:hidenPublic_(row)};
  }
  var found=hidenFind_(rows,id,c.owner), r=found.row.slice();
  if(action==='setHidenArchived') return hidenSetArchived_(payload,found,auth,cache);
  if(action==='revealHidenRecord') {
    // The initial PIN authorizes reveals within the active session.
    hidenTouch_(auth,cache);
    auth.session.grants={};auth.session.grants[id]=Math.min(Date.now()+HIDEN_REVEAL_SECONDS*1000,auth.session.expires);
    cache.put(auth.key,JSON.stringify(auth.session),Math.max(1,Math.ceil((auth.session.idleExpires-Date.now())/1000)));
    hidenDebug_('Record reveal granted');
    return {idx:id,encryption_key:hidenRecordKey_(c,id),web_password:r[3],atm_password:r[4],expires_in:Math.max(0,Math.floor((auth.session.grants[id]-Date.now())/1000))};
  }
  hidenGrant_(auth,id);
  hidenDebug_('Record grant validated');
  if(payload.expected_updated_at!==r[8]) throw new Error('Record changed; reload');
  if(action==='updateHidenRecord') {
    var updated=hidenRecord_(payload.record);updated.forEach(function(v,i){r[i+1]=v;});
  } else if(action==='softDeleteHidenRecord') {r[6]='n';}
  else throw new Error('Unknown Hiden action');
  r[8]=new Date(Math.max(Date.now(),Date.parse(r[8])+1)).toISOString();
  // Consume the reveal grant before writing; preserve the vault session.
  hidenRevokeArchiveGrant_(auth,id,cache);
  hidenWrite_(found.index,r);
  hidenDebug_('Record grant consumed after mutation');
  return {verified:true,updated:action==='updateHidenRecord',deleted:action==='softDeleteHidenRecord',item:hidenPublic_(r)};
}


/** Non-destructive tests. No production writes or real credentials. */
function testHidenAssert_(condition, message) { if (!condition) { Logger.log('[FAIL] ' + message); throw new Error(message); } Logger.log('[PASS] ' + message); }
function testHidenReject_(fn) { var rejected=false; try {fn();} catch(e){rejected=true;} testHidenAssert_(rejected,'Expected rejection'); }
function testHidenConfiguration() { hidenConfig_(); Logger.log('[PASS] Configuration'); hidenReadRows_(); Logger.log('[PASS] Spreadsheet and headers'); return 'PASS: configuration and headers'; }
function testHidenUnit() {
  var id='12345678-1234-4234-8234-123456789abc';
  var envelope='v1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAA';
  testHidenAssert_(hidenId_(id)===id,'ID');
  testHidenReject_(function(){hidenId_('1');});
  testHidenReject_(function(){hidenEnvelope_('plaintext',true);});
  testHidenReject_(function(){hidenEnvelope_('',true);});
  testHidenAssert_(hidenEnvelope_('',false)==='','Optional ATM');
  testHidenAssert_(hidenEnvelope_(envelope,true)===envelope,'Envelope format');
  var row=[id,'Demo','001',envelope,'','demo@example.com','h','2026-01-01','2026-01-01','owner'];
  var publicRow=hidenPublic_(row);
  testHidenAssert_(!('web_password' in publicRow)&&!('atm_password' in publicRow),'Secret leakage');
  testHidenAssert_(publicRow.username==='001','Leading zeros');
  testHidenReject_(function(){hidenFind_([row],id,'other');});
  testHidenReject_(function(){hidenGrant_({session:{grants:{}}},id);});
  testHidenReject_(function(){hidenSession_({}, {owner:'owner'}, {});});
  testHidenAssert_(hidenFind_([row],id,'owner').index===2,'Row lookup');
  row[6]='n';testHidenReject_(function(){hidenFind_([row],id,'owner');});
  testHidenAssert_(hidenDigest_('abc')==='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad','SHA-256');
  var config={encryptionKey:'a'.repeat(64)};
  var key=hidenRecordKey_(config,id);
  testHidenAssert_(/^[a-f0-9]{64}$/.test(key),'Record key format');
  testHidenAssert_(key===hidenRecordKey_(config,id),'Stable record key');
  testHidenAssert_(key!==hidenRecordKey_(config,'12345678-1234-4234-8234-123456789abd'),'Key separation');
  return 'PASS: Hiden unit tests';
}


function testHidenPrepareRecord() {

  var start = Date.now();

  Logger.log('========================================');
  Logger.log('HIDEN - PREPARE RECORD TEST');
  Logger.log('========================================');

  try {

    // 01. Configuration
    Logger.log('[STEP 01] Validating configuration');

    var config = hidenConfig_();

    testHidenAssert_(
      !!config.owner &&
      /^[a-f0-9]{64}$/.test(config.encryptionKey),
      'Configuration validated'
    );

    // 02. Spreadsheet connection
    Logger.log('[STEP 02] Reading Hiden spreadsheet');

    var rows = hidenReadRows_();

    Logger.log('[INFO] Stored rows: ' + rows.length);

    // 03. Record ID
    Logger.log('[STEP 03] Generating test record ID');

    var id = Utilities.getUuid().toLowerCase();

    testHidenAssert_(
      hidenId_(id) === id,
      'Record ID validated'
    );

    testHidenAssert_(
      !rows.some(function(r) {
        return r[0] === id;
      }),
      'Record ID is available'
    );

    // 04. API routing
    Logger.log('[STEP 04] Checking API routing');

    var response = doPost({
      postData: {
        contents: JSON.stringify({
          action: 'hidenPrepareRecord',
          payload: {
            id: id
          }
        })
      }
    });

    var result = JSON.parse(response.getContent());

    testHidenAssert_(
      result.message !== 'Acción POST no válida',
      'Prepare record route registered'
    );

    // 05. Authorization protection
    Logger.log('[STEP 05] Checking authorization');

    testHidenAssert_(
      result.success === false &&
      result.message ===
        'Hiden operation failed: Request rejected or storage unavailable',
      'Unauthorized request rejected'
    );

    var authorizationRejected = false;

    try {
      hidenSession_(
        {},
        config,
        CacheService.getScriptCache()
      );
    } catch (error) {
      authorizationRejected =
        error.message === 'Authorization required';
    }

    testHidenAssert_(
      authorizationRejected,
      'Session authorization is required'
    );

    // 06. Record encryption key
    Logger.log('[STEP 06] Deriving record key');

    var key = hidenRecordKey_(config, id);

    testHidenAssert_(
      /^[a-f0-9]{64}$/.test(key),
      'Encryption key format validated'
    );

    // 07. Key consistency
    Logger.log('[STEP 07] Checking key consistency');

    testHidenAssert_(
      key === hidenRecordKey_(config, id),
      'Stable record encryption key'
    );

    // 08. Key separation
    Logger.log('[STEP 08] Checking key separation');

    var anotherId = Utilities.getUuid().toLowerCase();

    testHidenAssert_(
      key !== hidenRecordKey_(config, anotherId),
      'Independent record encryption keys'
    );

    // 09. Storage integrity
    Logger.log('[STEP 09] Checking storage integrity');

    var finalRows = hidenReadRows_();

    testHidenAssert_(
      JSON.stringify(rows) === JSON.stringify(finalRows),
      'Spreadsheet remains unchanged'
    );

    Logger.log('----------------------------------------');
    Logger.log('RESULT: ALL TESTS PASSED');

    return 'PASS: Prepare record tests';

  } catch (error) {

    Logger.log('----------------------------------------');
    Logger.log('RESULT: TEST FAILED');

    throw new Error(
      'Prepare record test failed. Review previous logs.'
    );

  } finally {

    Logger.log(
      'Execution time: ' +
      (Date.now() - start) +
      ' ms'
    );

    Logger.log('========================================');

  }
}



// Non-destructive archive tests: real routing and schema, simulated mutation plan/cache.
function testHidenArchive() {
  var start = Date.now();
  Logger.log('========== HIDEN ARCHIVE TEST ==========');
  try {
    hidenConfig_();
    var before = hidenReadRows_();
    testHidenAssert_(HIDEN_HEADERS.length===11 && HIDEN_HEADERS[10]==='archived','Archive schema');
    before.forEach(function(r){hidenArchived_(r[10]);});
    testHidenAssert_(hidenArchived_(undefined)===false && hidenArchived_('')===false && hidenArchived_(null)===false,'Legacy compatibility');
    testHidenReject_(function(){hidenArchived_('true');});
    var id = '12345678-1234-4234-8234-123456789abc';
    var row = [id,'Demo','001','fixture-web','fixture-atm','','h','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z','test-owner'];
    var a = hidenArchivePlan_({archived:true,expected_updated_at:row[8]},row);
    testHidenAssert_(a.changed && a.row[10]===true,'Archive plan');
    testHidenAssert_(row[10]===undefined && row.every(function(v,i){return i===8 || a.row[i]===v;}),'Original row and encrypted fields preserved');
    var b = hidenArchivePlan_({archived:false,expected_updated_at:a.row[8]},a.row);
    testHidenAssert_(b.changed && b.row[10]===false && Date.parse(b.row[8])>Date.parse(a.row[8]),'Restore plan and version');
    testHidenAssert_(!hidenArchivePlan_({archived:false,expected_updated_at:b.row[8]},b.row).changed,'No-op archive plan');
    testHidenReject_(function(){hidenArchivePlan_({archived:'true',expected_updated_at:row[8]},row);});
    testHidenReject_(function(){hidenArchivePlan_({archived:false,expected_updated_at:row[8]},a.row);});
    testHidenReject_(function(){hidenFind_([row],id,'other');});
    var deleted = row.slice(); deleted[6]='n';
    testHidenReject_(function(){hidenFind_([deleted],id,'test-owner');});
    var publicRow = hidenPublic_(a.row);
    testHidenAssert_(publicRow.archived===true && !('web_password' in publicRow) && !('atm_password' in publicRow) && !('encryption_key' in publicRow),'Public response excludes secrets');
    var auth = {key:'test',session:{owner:'test-owner',expires:Date.now()+60000,idleExpires:Date.now()+20000,grants:{}}};
    auth.session.grants[id]=Date.now()+30000;
    var saved;
    hidenRevokeArchiveGrant_(auth,id,{put:function(k,v){saved=JSON.parse(v);}});
    testHidenAssert_(saved.owner==='test-owner' && saved.expires===auth.session.expires && !saved.grants[id],'Reveal grant revoked; session preserved');
    var result=JSON.parse(doPost({postData:{contents:JSON.stringify({action:'setHidenArchived',payload:{id:id,archived:true}})}}).getContent());
    testHidenAssert_(result.success===false && result.message==='Hiden operation failed: Request rejected or storage unavailable','Route registered and unauthorized request rejected');
    testHidenAssert_(JSON.stringify(before)===JSON.stringify(hidenReadRows_()),'Spreadsheet unchanged');
    Logger.log('RESULT: ALL TESTS PASSED');
    return 'PASS: Archive tests';
  } finally { Logger.log('Execution time: '+(Date.now()-start)+' ms'); }
}

// Non-destructive session tests using an isolated in-memory cache.
function testHidenSessionV23() {
  var token='a'.repeat(64), key=hidenCacheKey_(token), now=Date.now();
  var store={}, cache={get:function(k){return store[k];},put:function(k,v){store[k]=v;},remove:function(k){delete store[k];}};
  var config={owner:'fixture-owner'};
  var session={owner:config.owner,expires:now+300000,idleExpires:now+10000,grants:{}};
  cache.put(key,JSON.stringify(session));
  var auth=hidenSession_({token:token},config,cache);
  var result=hidenTouch_(auth,cache);
  testHidenAssert_(result.idle_expires_in_ms===20000,'Idle renewal');
  testHidenAssert_(auth.session.expires===session.expires,'Absolute deadline preserved');
  auth.session.expires=Date.now()+5000;
  hidenTouch_(auth,cache);
  testHidenAssert_(auth.session.idleExpires===auth.session.expires,'Renewal capped at absolute deadline');
  auth.session.idleExpires=Date.now()-1;
  cache.put(key,JSON.stringify(auth.session));
  testHidenReject_(function(){hidenSession_({token:token},config,cache);});
  testHidenAssert_(!cache.get(key),'Expired session removed');
  delete session.idleExpires;
  cache.put(key,JSON.stringify(session));
  testHidenReject_(function(){hidenSession_({token:token},config,cache);});
  ['hidenTouch','revealHidenRecord'].forEach(function(action){
    var r=JSON.parse(doPost({postData:{contents:JSON.stringify({action:action,payload:{}})}}).getContent());
    testHidenAssert_(r.success===false && r.message==='Hiden operation failed: Request rejected or storage unavailable','Unauthorized '+action+' rejected');
  });
  Logger.log('RESULT: ALL SESSION TESTS PASSED');
}
