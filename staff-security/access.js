import {initializeApp} from "https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js";
import {getAuth,browserSessionPersistence,setPersistence,signInWithEmailAndPassword,signOut,sendPasswordResetEmail,multiFactor,TotpMultiFactorGenerator,getMultiFactorResolver} from "https://www.gstatic.com/firebasejs/10.12.4/firebase-auth.js";
const cfg={"apiKey":"AIzaSyAypfnHTCIMUD1oKPHrFElWA7jzs7aaRC4","authDomain":"pct-tax-return-review.firebaseapp.com","projectId":"pct-tax-return-review","storageBucket":"pct-tax-return-review.firebasestorage.app","messagingSenderId":"494334478239","appId":"1:494334478239:web:1849b621d4dca4e0c95faa","measurementId":"G-H735CZ0CYW"};
const $=id=>document.getElementById(id);
const destinations={admin:'/admin/',agent:'/agent-portal/',audit:'/status-audit/',launch:'/launch-readiness/',returning:'/returning-clients/',contractors:'/contractors/'};
const dest=new URLSearchParams(location.search).get('next')||'admin';
const next=Object.hasOwn(destinations,dest)?destinations[dest]:destinations.admin;
const auth=getAuth(initializeApp(cfg));
let challenge=null,secret=null,timeout=0,busy=false;
function say(t){$('note').textContent=t}
function lock(on){busy=on;for(const id of ['submit','reset','cancel','check'])$(id).disabled=on;}
function clearPrivate(){
 clearTimeout(timeout);secret=challenge=null;
 $('qr').width=1;$('qr').height=1;$('manual').open=false;
 $('setupKey').textContent=$('otp').value=$('password').value='';
 $('enroll').hidden=$('verify').hidden=true;
}
async function restart(msg){
 clearPrivate();await signOut(auth);$('login').hidden=false;$('title').textContent='Staff sign-in';say(msg);$('password').focus()
}
async function allowed(u,claims){
 if(!u.emailVerified||!u.email||!claims.email_verified)return false;
 const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(u.email.trim().toLowerCase()));
 const mail=[...new Uint8Array(h)].map(n=>n.toString(16).padStart(2,'0')).join('');
 return ["cc4ddd8139b449ac7c85e2f40dbd43aec4e5dedd6ddeb9800f433f8db2e56630","eed7f99305a763f4dc687b57902f9df3e26c70ffd05f8326b39e6d869f5fed1e"].includes(mail)||claims.admin===true||claims.staff===true||claims.pctMfaEnrollmentOnly===true||['master_admin','preparer_agent'].includes(claims.role)
}
function qr(value){
 const q=window.qrcode(0,'M');q.addData(value);q.make();
 const c=$('qr'),z=7,n=q.getModuleCount();c.width=c.height=(n+8)*z;
 const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.fillStyle='#101010';
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(q.isDark(y,x))g.fillRect((x+4)*z,(y+4)*z,z,z)
}
function ask(enrolling){
 $('login').hidden=true;$('enroll').hidden=!enrolling;$('verify').hidden=false;
 $('title').textContent=enrolling?'Set up your authenticator':'Verify your sign-in';
 $('hint').textContent=enrolling?'Enter the code shown in the app to finish setup.':'Enter the current PCT code from your authenticator app.';
 $('check').textContent=enrolling?'Finish setup':'Verify and continue';
 say('');if(!enrolling)$('otp').focus();
 timeout=setTimeout(()=>{if(!busy)restart('Your verification expired. Sign in again.').catch(()=>location.reload())},240000);
}
async function completed(u){
 const {claims}=await u.getIdTokenResult(true);
 if(!await allowed(u,claims)||claims.firebase?.sign_in_second_factor!=='totp')return restart('A verified staff account and an authenticator code are required.');
 clearPrivate();$('login').hidden=true;say('Verified. Opening your private workspace…');location.replace(next)
}
$('login').addEventListener('submit',async ev=>{
 ev.preventDefault();if(busy)return;lock(true);say('Checking your sign-in…');
 try{
  const email=$('email').value.trim(),pass=$('password').value;$('password').value='';
  let u;
  try{u=(await signInWithEmailAndPassword(auth,email,pass)).user}
  catch(err){
   if(err.code!=='auth/multi-factor-auth-required')throw err;
   const resolver=getMultiFactorResolver(auth,err),factor=resolver.hints.find(f=>f.factorId===TotpMultiFactorGenerator.FACTOR_ID);
   if(!factor)throw Error('factor');
   challenge={resolver,id:factor.uid};ask(false);return
  }
  const {claims}=await u.getIdTokenResult(true);
  if(!await allowed(u,claims))return await restart('Use a verified PCT staff account or contact your administrator.');
  const manager=multiFactor(u);
  if(manager.enrolledFactors.length)return await restart('Sign in again to verify your authenticator.');
  secret=await TotpMultiFactorGenerator.generateSecret(await manager.getSession());
  qr(secret.generateQrCodeUrl(u.email,'PCT Professional Services'));
  $('setupKey').textContent=secret.secretKey;ask(true)
 }catch(e){await restart(e.code==='auth/too-many-requests'?'Too many attempts. Please wait before trying again.':'We could not complete sign-in. Check your details or contact the PCT administrator.')}
 finally{lock(false)}
});
$('verify').addEventListener('submit',async ev=>{
 ev.preventDefault();if(busy)return;
 const code=$('otp').value.trim();$('otp').value='';if(!/^\d{6}$/.test(code))return;
 lock(true);say('Verifying…');
 try{
  if(secret){
   const proof=TotpMultiFactorGenerator.assertionForEnrollment(secret,code);
   await multiFactor(auth.currentUser).enroll(proof,'PCT authenticator');
   await restart('Authenticator saved. Sign in again and enter a fresh code to open your dashboard.');
   return
  }
  if(!challenge)return await restart('Sign in again.');
  const proof=TotpMultiFactorGenerator.assertionForSignIn(challenge.id,code);
  const {user}=await challenge.resolver.resolveSignIn(proof);await completed(user)
 }catch(e){
  if(['auth/invalid-verification-code','auth/invalid-argument','auth/code-expired'].includes(e.code)){say('Try the next code from your authenticator. Check automatic date and time.');$('otp').focus()}
  else await restart('Verification could not finish. Sign in again. Keep any existing authenticator entry until verified.')
 }finally{lock(false)}
});
$('cancel').onclick=()=>{if(!busy)restart('Sign in to continue.').catch(()=>location.reload())};
$('reset').onclick=async()=>{
 if(busy)return;
 if($('login').hidden||!$('email').value.trim())return say('Start over and enter your staff email before requesting a password reset.');
 lock(true);try{await sendPasswordResetEmail(auth,$('email').value.trim())}catch{}finally{lock(false);say('If the account is eligible, check the address on file for reset instructions. You still need the authenticator.')}
};
window.addEventListener('pagehide',()=>{if(secret&&auth.currentUser)signOut(auth).catch(()=>{});clearPrivate()});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
try{
 if(window.top!==window.self)throw Error('frame');
 await auth.authStateReady();await setPersistence(auth,browserSessionPersistence);
 if(auth.currentUser)await signOut(auth);
 $('email').focus();say('');lock(false)
}catch{lock(true);say('Open this page directly in a browser with session storage enabled.')}
