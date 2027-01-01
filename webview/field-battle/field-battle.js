/*
 * The practice battlefield (docs/RTS_STORY_DESIGN.md, stage 1). Shown by the
 * extension's panel and by the standalone page: build_field_battle.js --page.
 */
'use strict';
{
// 計算は core.js（LoreRelay本体の戦闘計算をそのまままとめたもの）。このファイルは表示と命令だけ。
const $=i=>document.getElementById(i),cv=$('cv'),g=cv.getContext('2d'),calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc=t=>String(t).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
let W=360;const H=600,RATE=30,DT=1/RATE,TAU=Math.PI*2;
let MW=W,MH=H,cam={x:0,y:0};
const B={W,H,RIVER:{y0:250,y1:320},BRIDGE:{x0:160,x1:200}};
let mend=true;try{mend=localStorage.getItem('mend')!=='off'}catch{}
const SHAPES={ring:'円陣',wedge:'三角の陣',horseshoe:'逆U字'},SHAPE_HINT={ring:'円陣: 立ち止まって守ると堅い。囲まれたときに',wedge:'三角の陣: 突撃が重い。横と後ろは弱く、先頭の隊長が狙われます',horseshoe:'逆U字: 正面に堅く、内側の弓が強い。弓の隊長に'};
let towers=true;let drill='wedge',bow=false;const opts=()=>({mending:mend,formation:drill,bow});
const SCENES={party:{name:'5人の作戦',spec:s=>PartyUI.spec(s),party:true,hint:'5人は作戦のとおりに動きます。「作戦を組む」で、誰に何をするかを変えられます'},
 tank:{name:'戦車狩り',spec:s=>Core.tankSpec(s,undefined,undefined,opts()),mends:true,musou:true,lead:true,hint:'正面の装甲は硬い。横へ回って足回りを壊し、弓で砲塔を黙らせます。戦車を倒せば勝ち'},
 captain:{name:'小隊長の合戦',spec:s=>Core.captainSpec(s,undefined,opts()),mends:true,musou:true,lead:true,hint:'動きたい向きへずらして走ります。隊をまとめ、味方の列と一緒に押し、旗の敵大将を討てば勝ち'},
 musou:{name:'百人斬り',spec:Core.musouSpec,musou:true,hint:'画面のどこかを押したまま、動きたい向きへずらすと走ります。赤い扇は満ちる前に外へ'},
 fort:{name:'砦の防衛',spec:s=>Core.fortressDefenceSpec(s,undefined,{towers}),towers:true,hint:'櫓を押すと弓が登って強くなりますが、橙色の壊し屋に狙われます。空けておくと、敵の弓に奪われます。地面を押すと、選んだ仲間の持ち場になります'},
 bridge:{name:'橋の防衛',spec:Core.bridgeDefenceSpec,hint:'前衛を選んで橋の上を押すと、橋をふさげます'}};
const NAMES={hero:'アキ',shield:'盾',bow:'弓',healer:'癒し',ballista:'大弩',mortar:'迫撃砲',grunt:'小鬼',sapper:'壊し屋',spear:'槍兵',archer:'射手',catapult:'投石機',captain:'足軽頭',pikeman:'槍持ち',bomber:'焙烙使い',ogre:'大鬼',general:'敵大将',tank:'戦車',officer:'侍大将',guard:'旗本',foot:'足軽',hand:'部下'};
const kindOf=n=>n.replace(/^(w|ally|foe|picket|guard|squad)\d*_/,'').replace(/_\d+$/,'');
const party=()=>!!SCENES[scene].party,nm=n=>party()?PartyUI.NAMES[kindOf(n)]||kindOf(n):NAMES[kindOf(n)];let lineUse={};
const groups=[...Object.entries(PartyUI.SHORT).map(([k,v])=>[k,v,q=>q===k]),['front','前衛',k=>k==='hero'||k==='shield'],['bow','弓',k=>k==='bow'],['healer','癒し',k=>k==='healer'],['all','全員',k=>k!=='ballista'&&k!=='mortar'],['mortar','迫撃砲',k=>k==='mortar'],['ballista','大弩',k=>k==='ballista']];
let flag=null,scene='fort',seed=1,spec,ctx,st,s,events,looksOf,sel='front',one='',spy='',started=false,paused=false,speed=1,ranges=true,fx=[],kills=0,prev=new Map(),acc=0,last=0,scale=1,ground,shake=0,hintUntil=0,shown=false,outcome='',total=0,foes=0,auto=true,warned=new Set(),fast=false,stick=null,keys=new Set(),byHand=true,slow=true,tempo=1,lastSteer='',trail=[];
const FINE=matchMedia('(hover:hover) and (pointer:fine)').matches;let mouseStick=false;try{mouseStick=localStorage.getItem('mouse-move')==='stick'}catch{}
const quarry=()=>st.units[spec.field.objective.unitId],PARTS={turret:'砲塔',front:'正面装甲',engine:'機関部',track_right:'右の足回り',track_left:'左の足回り'},broken=(u,k)=>u._parts?.[k]===0;
const lead=()=>!!SCENES[scene].lead,squad=()=>mine().filter(u=>(st.tick?st.posts?.[u.name]?.squad?.leader:u.leader)==='hero');
const musou=()=>!!SCENES[scene].musou,hero=()=>st.units.hero;
const alive=u=>u&&!u._dead&&u.hp>0,units=()=>Object.values(st.units),mine=()=>units().filter(u=>u.team===0&&alive(u));
const chosen=()=>one?mine().filter(u=>u.name===one):mine().filter(u=>groups.find(x=>x[0]===sel)[2](kindOf(u.name)));
function say(t,ms=5000){$('hint').textContent=t;hintUntil=performance.now()+ms}
function order(command,unitIds,extra={}){if(unitIds.length)events.push({tick:st.tick+1,seq:events.length,issuerTeam:0,unitIds,command,...extra})}
function load(id,keep){scene=id;spec=SCENES[id].spec(seed);MW=spec.viewport.width;MH=spec.viewport.height;flag=null;events=[];ctx={...Core.createCombatStepContext(spec,spec.viewport),commandLog:{schemaVersion:'combat-command-input-v2',tickRate:RATE,events}};st=Core.createCombatState(spec);
 total=spec.initialState.units.enemies.length;foes=0;kills=0;looksOf=new Map();sel='front';one='';spy='';started=false;paused=false;fx=[];prev.clear();acc=0;shown=false;outcome='';warned.clear();s={tick:0};
 stick=null;dest=null;mouse=false;keys.clear();byHand=true;tempo=1;lastSteer='';trail=[];if(musou())order('steer',['hero'],{point:{x:hero().pos_x,y:hero().pos_y}});else if(party()){sel='all';lineUse={}}else order('set_stance',mine().filter(u=>u.move_speed>0).map(u=>u.name),{stance:'hold'});if(keep)for(const e of keep)order(e.command,e.unitIds,e.formation?{formation:e.formation}:e.point?{point:e.point}:{stance:e.stance});
 $('end').className='';$('title').textContent=SCENES[id].name;size();ui();say(musou()&&FINE&&!mouseStick?'押した所へ走ります。押したままなら、マウスについて行きます。矢印キーでも動けます。'+(scene==='tank'?'戦車は正面が硬いので、横へ回ってください':lead()?'敵大将を討てば勝ち':'赤い扇は満ちる前に外へ'):SCENES[id].hint,12000)}
const postOf=n=>{for(let i=events.length;i--;){const e=events[i];if(e.tick>st.tick&&e.command==='take_post'&&e.unitIds.includes(n))return e.point}return st.posts?.[n]};
const stanceOf=n=>{for(let i=events.length;i--;){const e=events[i];if(e.command==='set_stance'&&e.unitIds.includes(n))return e.stance}return'hold'};
const walkers=()=>chosen().filter(u=>u.move_speed>0);
function ui(){$('scenes').innerHTML=Object.entries(SCENES).map(([k,v])=>`<button data-s="${k}" aria-pressed="${k===scene}">${v.name}</button>`).join('')+`<button id="auto" aria-pressed="${auto}" style="margin-left:auto">自動で止まる</button>`;
 $('who').innerHTML=groups.filter(x=>mine().some(u=>x[2](kindOf(u.name)))).map(x=>`<button class="grow" data-g="${x[0]}" aria-pressed="${!one&&sel===x[0]}">${x[1]}</button>`).join('');if(party())$('who').innerHTML=units().filter(u=>!u.team).map(u=>`<button class="mate" data-g="${u.name}" aria-pressed="${sel===u.name}"><b>${PartyUI.SHORT[u.name]}</b><i><u></u></i><small></small></button>`).join('')+`<button data-g="all" aria-pressed="${sel==='all'}">全員</button>`;
 $('who').hidden=musou();$('stance').hidden=musou()||party();$('tactics').hidden=!party();$('auto').hidden=musou();$('act').hidden=!musou();for(const i of['hand','slow'])$(i).hidden=!musou();$('slow').hidden=!musou()||lead();$('big').hidden=lead();$('rally').hidden=$('charge').hidden=!lead();$('mstyle').hidden=!musou()||!FINE;$('tower').hidden=!SCENES[scene].towers;$('tower').textContent='櫓: '+(towers?'あり':'なし');$('mend').hidden=$('bowman').hidden=!SCENES[scene].mends;$('bowman').textContent='隊長: '+(bow?'弓':'刀');$('shapes').hidden=!lead();if(lead())$('shapes').innerHTML=Object.entries(SHAPES).map(([k,v],i)=>`<button class="grow" data-f="${k}" data-key="${i+1}" aria-pressed="${k===(started&&hero()._formation?.shape||drill)}">${v}</button>`).join('');$('mend').textContent='回復: '+(mend?'あり':'なし');$('mend').setAttribute('aria-pressed',mend);$('mstyle').textContent=mouseStick?'移動: スティック':'移動: 押した所';$('hand').textContent=byHand?'自分で動かす':'作戦に任せる';$('hand').setAttribute('aria-pressed',byHand);$('slow').setAttribute('aria-pressed',slow);$('reach').hidden=musou();
 $('start').hidden=started;for(const i of['pause','speed','skip'])$(i).hidden=!started;
 const c=walkers(),ch=c.length>0&&c.every(u=>stanceOf(u.name)==='chase');$('stance').disabled=!c.length;$('stance').textContent=ch?'追いかける':'持ち場を守る';$('stance').setAttribute('aria-pressed',ch);
 $('reach').setAttribute('aria-pressed',ranges);$('pause').textContent=paused?'動かす':'止める';$('pause').setAttribute('aria-pressed',paused);$('speed').textContent=speed+'倍';if(musou())$('speed').hidden=true;keyed()}
function stat(){if(lead()){const h=hero(),g=quarry(),q=squad(),m=st.morale||0;$('stat').innerHTML=`隊 <b>${q.length}</b>人　体力 <b>${Math.max(0,Math.ceil(h.hp/h.max_hp*100))}%</b><br>${g.parts?`足回り <b>${['停止','半分','無事'][2-broken(g,'track_right')-broken(g,'track_left')]}</b>　砲塔 <b>${broken(g,'turret')?'沈黙':'健在'}</b>`:`士気 <b>${m>.05?'優勢':m<-.05?'劣勢':'互角'}</b>`}　${NAMES[g.name]} <b>${Math.max(0,Math.ceil(g.hp/g.max_hp*100))}%</b>`;$('rally').disabled=$('charge').disabled=!started||!alive(h);
 const R=rushing(),bar=$('charge').firstChild;if(R.length){const all=Core.SQUAD_TUNING.rushSeconds,left=Math.max(0,all-Math.max(0,st.tick-Math.max(...R.map(u=>st.posts[u.name].squad.rush.since)))/RATE);bar.style.width=left/all*100+'%';$('charge').className='shout go';$('chargeNote').textContent=`あと${Math.ceil(left)}秒・体当たり${rammed.size}人`}
 else{bar.style.width=0;const p=started&&alive(h)&&!outcome?planned():null;$('charge').className='shout go'+(p&&(!p.to||!p.ram)?' short':'');$('chargeNote').textContent=!p?'':!p.men?'走れる兵がいない':!p.to?'前に敵がいない':p.ram?`体当たり 約${p.ram}人`:'敵が近くて助走なし'}return}if(musou()){const h=hero(),wait=h._weapons?.[0].timer||0,all=h.weapons[0].cooldownSeconds;$('stat').innerHTML=`倒した数 <b>${kills}</b>/${total}　体力 <b>${Math.max(0,Math.ceil(h.hp/h.max_hp*100))}%</b>`;$('big').disabled=!started||wait>0||!alive(h);$('big').firstChild.style.width=wait>0?(1-wait/all)*100+'%':0;return}if(party()){$('stat').innerHTML=`倒した数 <b>${kills}</b>/${total}`;for(const b of $('who').children){const u=st.units[b.dataset.g];if(!u)continue;const t=u.tactics?.[u._tactic],o=st.orders?.[u.name],w=!alive(u)?'倒れた':o?'命令中':!started?'待機':u._cast?PartyUI.USES[u._cast.skill][0]+'…':t?`${u._tactic+1} ${PartyUI.USES[t.use][0]}`:'待機',e=b.lastChild;if(e.textContent!==w)e.textContent=w;b.children[1].firstChild.style.width=Math.max(0,u.hp/u.max_hp*100)+'%';b.classList.toggle('low',u.hp<u.max_hp*.35)}return}const gate=spec.field.objects[0];$('stat').innerHTML=`残り <b>${total-kills}</b>　門 <b>${Math.ceil((st.objects?.gate??gate.hp)/gate.hp*100)}%</b>`}
$('scenes').onclick=e=>{if(e.target.id==='auto'){auto=!auto;say(auto?'新しい波、仲間の危機、着弾の予告で止まります':'自動では止まりません',3000);ui();return}const k=e.target.dataset.s;if(k)load(k)};
$('who').onclick=e=>{const k=e.target.closest('button')?.dataset.g;if(!k)return;if(party()){if(sel===k&&k!=='all'){plans(k);return}sel=k;one='';say(k==='all'?'':`${PartyUI.NAMES[k]}: 地面か敵を押すと命令。もう一度押すと作戦`,3500);ui();return}sel=k;one='';say(k==='mortar'?'撃つ場所を押してください。近すぎる所は撃てません。味方も巻き込みます':k==='ballista'?'大弩は自動で撃ちます。扇の中だけ狙えます':'',4000);ui()};
// 作戦の表。戦いの途中でも変えられる。変えた人は、その場で新しい表に従う
function plans(role){const was=paused;if(started&&!outcome)paused=true;ui();PartyUI.open(role||(sel!=='all'?sel:null),{usage:lineUse,changed:r=>{if(!started||outcome||r===null){if(!started)load(scene);else if(!outcome)say('連れて行く人と敵の強さは、次の戦いから変わります',4000);return}lineUse[r]={};const u=st.units[r];if(!u)return;const n={...u,...Core.tacticFields(PartyUI.tacticsOf(r))};delete n._cast;delete n._tactic;st={...st,units:{...st.units,[r]:n}}},closed:()=>{paused=was;if(outcome)load(scene);else ui()}})}
$('tactics').onclick=()=>plans();
$('start').onclick=()=>{started=true;say(lead()?'近くの敵は自動で斬ります。前に出すぎると狙われます':musou()?'近くの敵は自動で斬ります':'止めている間も、命令できます',4000);ui()};
// 百人斬り: 押した所からのずれが、走る向きになる。命令は計算側の steer（そこへ行く）と fire_at（大技）だけ
const big=()=>{const h=hero();if(!lead()&&started&&!paused&&alive(h)&&!(h._weapons?.[0].timer>0))order('fire_at',['hero'],{point:{x:Math.max(0,h.pos_x+(h.face_x>0?5:-5)),y:h.pos_y}})};
// 集まれ: 隊を呼び戻し、18人に足りなければ近くの足軽も入れる。突撃: 向いている先の敵へ走り、7秒ほどで自分から戻ってくる
const rally=()=>{if(!started||outcome||!alive(hero()))return;const h=hero(),q=squad(),d=u=>Math.hypot(u.pos_x-h.pos_x,u.pos_y-h.pos_y);
 const more=mine().filter(u=>u.enlists&&!st.posts?.[u.name]?.squad&&d(u)<=Core.SQUAD_TUNING.callReach).sort((a,b)=>d(a)-d(b)).slice(0,Math.max(0,Core.CAPTAIN_SQUAD_SIZE-q.length));
 flag=null;order('rally',[...q,...more].map(u=>u.name),{targetId:'hero'});fx.push({k:'call',x:h.pos_x,y:h.pos_y,t:0,d:.6});if(more.length)say(`近くの足軽${more.length}人が隊に入りました`,2500)};
// 突撃先: 向いている先の、いちばん近い敵。押す前の印も、押したときの命令も、同じこの点を使う
let rammed=new Set();
const chargeAim=()=>{const h=hero(),v=pull()||(dest&&Math.hypot(dest.x-h.pos_x,dest.y-h.pos_y)>12?{x:dest.x-h.pos_x,y:dest.y-h.pos_y}:{x:h.face_x||0,y:h.face_y??-1}),n=Math.hypot(v.x,v.y)||1,ax=h.pos_x+v.x/n*90,ay=h.pos_y+v.y/n*90;let to=null,b=130;for(const u of units())if(u.team&&alive(u)){const k=Math.hypot(u.pos_x-ax,u.pos_y-ay);if(k<b){b=k;to=u}}
 const c=(v,m)=>Math.round(Math.max(12,Math.min(m-12,v))*10)/10;return{to,point:{x:c(to?to.pos_x:ax,MW),y:c(to?to.pos_y:ay,MH)}}};
// 体当たりになる人数の見込み。走り出すとき一番近い敵まで35以上あれば、助走が足りることが多い（自動32回で、実際とのずれは平均1.4人）
const chargePlan=()=>{const T=Core.SQUAD_TUNING,{to,point}=chargeAim(),men=squad().filter(u=>u.attack_range<=T.archerReach&&!(u.heal_power>0)&&!(hero()._formation&&u.hp<u.max_hp*.5)),foes=units().filter(u=>u.team&&alive(u));let ram=0;
 for(const u of men){let d=1e9;for(const e of foes)d=Math.min(d,Math.hypot(e.pos_x-u.pos_x,e.pos_y-u.pos_y)-u.radius-e.radius);if(d>=35&&d<1e9)ram++}
 return{to,point,ram,men:men.length,at:st.tick}};
const rushing=()=>squad().filter(u=>st.posts?.[u.name]?.squad?.rush);
let plan=null;const planned=()=>{if(!plan||plan.of!==st||performance.now()-plan.when>150)plan={...chargePlan(),of:st,when:performance.now()};return plan};
const charge=()=>{if(!started||outcome||!alive(hero()))return;const h=hero(),q=squad();if(!q.length){say('隊がいません。味方の足軽のそばで「集まれ」',3000);return}
 const {point}=chargeAim();rammed=new Set();order('charge',q.map(u=>u.name),{point});flag={...point,until:st.tick+Core.SQUAD_TUNING.rushSeconds*RATE};fx.push({k:'ping',x:point.x,y:point.y,c:'#f0653a',t:0,d:.6})};
$('rally').onclick=rally;$('charge').onclick=charge;
$('big').onclick=big;$('slow').onclick=()=>{slow=!slow;say(slow?'走る間、周りがゆっくりになります':'周りはいつもの速さです',2500);ui()};
$('hand').onclick=()=>{byHand=!byHand;dest=null;lastSteer='';if(!byHand)order('resume_gambit',['hero']);say(byHand?'自分で動かします':'避けるのも、号令や大技も、作戦が自分でやります',3000);ui()};
const pull=()=>{let x=0,y=0;if(stick){x=stick.x-stick.x0;y=stick.y-stick.y0;if(Math.hypot(x,y)<8)return null}else{x=keys.has('arrowright')-keys.has('arrowleft');y=keys.has('arrowdown')-keys.has('arrowup')}const d=Math.hypot(x,y);return d?{x:x/d,y:y/d}:null};
// マウスは押した所へ走る。指は押した所からのずれが向きになる
let dest=null;const aim=e=>{const q=cv.getBoundingClientRect();dest={x:(e.clientX-q.left)/scale+cam.x,y:(e.clientY-q.top)/scale+cam.y}};
const running=()=>!!pull()||!!dest&&Math.hypot(dest.x-hero().pos_x,dest.y-hero().pos_y)>12;
function steer(){if(!musou()||!byHand||!alive(hero()))return;const h=hero(),v=pull(),R=h.radius+1,c=(n,m)=>Math.round(Math.max(R,Math.min(m-R,n))*10)/10,p=v?{x:c(h.pos_x+v.x*40,MW),y:c(h.pos_y+v.y*40,MH)}:dest?{x:c(dest.x,MW),y:c(dest.y,MH)}:null,key=p?p.x+','+p.y:'stop';if(key===lastSteer)return;lastSteer=key;order('steer',['hero'],{point:p||{x:c(h.pos_x,MW),y:c(h.pos_y,MH)}})}
cv.addEventListener('pointerdown',e=>{if(!musou()||stick)return;cv.setPointerCapture(e.pointerId);if(e.pointerType==='mouse'&&!mouseStick){mouse=true;aim(e);fx.push({k:'ping',x:dest.x,y:dest.y,c:'#f7f1de',t:0,d:.4});if(!byHand){byHand=true;lastSteer='';ui()}return}dest=null;stick={id:e.pointerId,x0:e.clientX,y0:e.clientY,x:e.clientX,y:e.clientY};if(!byHand){byHand=true;ui()}});
$('bowman').onclick=()=>{bow=!bow;if(bow)drill='horseshoe';load(scene);say(bow?'弓の隊長: 離れた敵を射ます。体力は低め。隊の内側にいると安全です':'刀の隊長: 前で斬ります',7000)};
const formUp=k=>{if(!lead()||!SHAPES[k])return;drill=k;if(started&&!outcome&&alive(hero())){order('form_up',['hero'],{formation:k});shown0=k;flash=st.tick+45}else load(scene);say(SHAPE_HINT[k],4500);ui();[...$('shapes').children].forEach(b=>b.setAttribute('aria-pressed',b.dataset.f===k))};
let flash=0,shown0='';$('shapes').onclick=e=>{const k=e.target.dataset.f;if(k)formUp(k)};
$('tower').onclick=()=>{towers=!towers;load(scene);say(towers?'櫓あり: 押すと弓が登ります':'櫓なし: 弓は地面から撃ちます',5000)};
$('mend').onclick=()=>{mend=!mend;try{localStorage.setItem('mend',mend?'on':'off')}catch{}load(scene);say(mend?'回復あり: 斬ると少し、敵から離れるとゆっくり、侍大将や戦車の部位を壊すとまとめて戻ります':'回復なし: 癒し手だけが頼りです',9000)};
$('mstyle').onclick=()=>{mouseStick=!mouseStick;dest=null;try{localStorage.setItem('mouse-move',mouseStick?'stick':'point')}catch{}say(mouseStick?'押した点からずらした向きへ走ります。離すと止まります':'押した所へ走ります',3000);ui()};
let mouse=false;cv.addEventListener('contextmenu',e=>{if(musou())e.preventDefault()});
cv.addEventListener('pointermove',e=>{if(mouse&&e.pointerType==='mouse'){aim(e);return}if(stick?.id!==e.pointerId)return;stick.x=e.clientX;stick.y=e.clientY;const dx=stick.x-stick.x0,dy=stick.y-stick.y0,d=Math.hypot(dx,dy);if(d>56){stick.x0=stick.x-dx/d*56;stick.y0=stick.y-dy/d*56}});
for(const n of['pointerup','pointercancel'])cv.addEventListener(n,e=>{if(e.pointerType==='mouse')mouse=false;if(stick?.id===e.pointerId)stick=null});
addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));addEventListener('blur',()=>{keys.clear();stick=null});
$('stance').onclick=()=>{const c=walkers(),on=!c.every(u=>stanceOf(u.name)==='chase');order('set_stance',c.map(u=>u.name),{stance:on?'chase':'hold'});say(on?'離れた敵も追いかけます':'持ち場のそばだけで戦います',2500);ui()};
$('reach').onclick=()=>{ranges=!ranges;ui()};$('pause').onclick=()=>{paused=!paused;if(!paused)hintUntil=1;ui()};$('speed').onclick=()=>{speed=speed===1?2:speed===2?3:1;ui()};
$('skip').onclick=()=>{fast=true;if(musou())order('resume_gambit',['hero']);while(!outcome)step();fast=false;$('hint').textContent='';fx=[];finish()};
// 2つの型が同時に効く: マウスで移動＋Q・W・E・Rで技、矢印キーで移動＋Z・X・Cで技。大技はQかZで、残りは技が増えたとき用。
// 押したボタンに焦点が残るとSpaceがそちらへ行くので、マウスや指で押したら外す
addEventListener('click',e=>{if(e.detail)e.target.closest?.('button')?.blur()});
const press=id=>{const b=$(id);if(b&&!b.hidden&&!b.disabled)b.click()};
addEventListener('keydown',e=>{if(e.ctrlKey||e.metaKey||e.altKey)return;const k=e.key.toLowerCase();if(PartyUI.isOpen()){if(k==='escape')PartyUI.close();return}if(k==='t'){press('tactics');return}
 if(musou()&&/^arrow(up|down|left|right)$/.test(k)){keys.add(k);dest=null;if(!byHand){byHand=true;lastSteer='';ui()}e.preventDefault();return}
 if(e.target.closest?.('button')&&(k===' '||k==='enter'))return;if(e.repeat)return;
 if(k===' '){e.preventDefault();press(outcome?'again':started?'pause':'start')}
 else if(k==='enter')press(outcome?'again':'start');
 else if(musou()){if(lead()&&(k==='q'||k==='z'))rally();else if(lead()&&(k==='w'||k==='x'))charge();else if(lead()&&/^[123]$/.test(k))formUp(Object.keys(SHAPES)[k-1]);else if(lead()&&(k==='e'||k==='c')){const a=Object.keys(SHAPES);formUp(a[(a.indexOf(hero()._formation?.shape||drill)+1)%3])}else if(k==='q'||k==='z')big();else if(k==='s')dest=null;else if(k==='v')press('slow');else if(k==='m')press('mstyle');else if(k==='f')press('hand')}
 else if(/^[1-6]$/.test(k))$('who').children[k-1]?.click();
 else if(k==='q')press('stance');else if(k==='e')press('reach');else if(k==='f')press('speed')});
// マウスのある画面だけ、ボタンにキーを書く
const keyed=()=>{for(const[id,k]of Object.entries(musou()?{big:'Q / Z',rally:'Q / Z',charge:'W / X',hand:'F',slow:'V',mstyle:'M',pause:'Space',start:'Space'}:{start:'Space',pause:'Space',stance:'Q',reach:'E',speed:'F',tactics:'T'}))$(id).dataset.key=k;[...$('who').children].forEach((b,i)=>b.dataset.key=i+1)};
// 押した所を中心に、前衛・弓・癒しの順で隊列を作る
function formation(list,x,y){const row=k=>k==='bow'?1:k==='healer'?2:0,rows=[[],[],[]];for(const u of list)rows[row(kindOf(u.name))].push(u);rows[0].sort((a,b)=>a.pos_x-b.pos_x);let d=0;const out=[];for(const r of rows){if(!r.length)continue;r.forEach((u,i)=>{const gap=r===rows[1]?26:20;out.push([u,x+(i-(r.length-1)/2)*gap,y+d])});d+=26}return out}
cv.addEventListener('click',e=>{if(outcome||musou())return;const r=cv.getBoundingClientRect(),x=(e.clientX-r.left)/scale,y=(e.clientY-r.top)/scale;
 const near=(list,m)=>{let b=null,d=1e9;for(const u of list){const q=Math.hypot(u.pos_x-x,u.pos_y-6-y)-u.radius;if(q<m&&q<d){d=q;b=u}}return b};
 const point={x:Math.round(Math.max(0,Math.min(W,x))*10)/10,y:Math.round(Math.max(0,Math.min(H,y))*10)/10},c=chosen(),lob=c.length>0&&c.every(u=>kindOf(u.name)==='mortar');
 if(lob){order('fire_at',c.map(u=>u.name),{point});fx.push({k:'ping',x,y,c:'#f3c64f',t:0,d:.6});return}
 const foe=near(units().filter(u=>u.team===1&&alive(u)),9);if(foe){spy=foe.name;order('attack_target',walkers().map(u=>u.name),{targetId:foe.name});fx.push({k:'ping',x:foe.pos_x,y:foe.pos_y,c:'#f0653a',t:0,d:.5});return}
 const tower=spec.field.towers?.find(t=>(st.objects?.[t.id]??1)>0&&Math.hypot(t.x-x,t.y-10-y)<22);if(tower&&!holders().has(near(mine(),5)?.name)){const free=mine().filter(u=>kindOf(u.name)==='bow'),pick=(c.some(u=>free.includes(u))?free.filter(u=>c.includes(u)):free).sort((a,b)=>holders().has(a.name)-holders().has(b.name)||Math.hypot(a.pos_x-tower.x,a.pos_y-tower.y)-Math.hypot(b.pos_x-tower.x,b.pos_y-tower.y))[0];
  const by=units().find(u=>holders().get(u.name)===tower);if(by?.team){spy=by.name;order('attack_target',walkers().map(u=>u.name),{targetId:by.name});fx.push({k:'ping',x:tower.x,y:tower.y,c:'#f0653a',t:0,d:.5});say('櫓を奪った敵を狙います',2500)}else if(by)say('この櫓にはもう弓がいます',2500);else if(pick){order('take_post',[pick.name],{point:{x:tower.x,y:tower.y}});fx.push({k:'ping',x:tower.x,y:tower.y,c:'#7fd0ff',t:0,d:.6});say(`弓が櫓へ向かいます。射程${tower.reach}倍、威力${tower.power}倍`,3500);ui()}else say('登れる弓がいません',2500);return}
 const pal=near(mine(),5);if(pal){if(party()){sel=sel===pal.name?'all':pal.name;ui();return}one=one===pal.name?'':pal.name;say(one?`${NAMES[kindOf(pal.name)]}に命令します`:'',2500);ui();return}
 const w=walkers();if(party()){for(const[u,px,py]of formation(w,point.x,point.y))order('move_to',[u.name],{point:{x:Math.round(Math.max(12,Math.min(W-12,px))*10)/10,y:Math.round(Math.max(12,Math.min(H-12,py))*10)/10}});fx.push({k:'ping',x,y,c:'#f7f1de',t:0,d:.5});say('そこへ行ってから、作戦に戻ります',2500);return}if(!w.length){say('これは動かせません',2000);return}
 for(const[u,px,py]of formation(w,point.x,point.y))order('take_post',[u.name],{point:{x:Math.round(px*10)/10,y:Math.round(py*10)/10}});
 fx.push({k:'ping',x,y,c:'#f7f1de',t:0,d:.5});ui()});

const quarry0=()=>scene==='tank';
function step(){if(!fast)steer();outcome=Core.combatTerminalOutcome(st,ctx);if(outcome)return;const before=st,r=Core.stepCombat(st,ctx);st=r.state;s.tick=st.tick;const ev=r.events;prev.clear();for(const u of Object.values(before.units))prev.set(u.name,[u.pos_x,u.pos_y]);
 for(const a of ev.attacks){const u=st.units[a.unit??a.attacker],t=st.units[a.target];if(!u)continue;look(u).swing=st.tick;if(!t)continue;look(t).hurt=st.tick;if(!a.weapon&&u.attack_range>40)fx.push({k:'arrow',x:u.pos_x,y:u.pos_y-6,x2:t.pos_x,y2:t.pos_y-6,team:u.team,t:0,d:.18})}
 if(party()){for(const u of units())if(!u.team&&u._tactic>=0&&alive(u)&&!st.orders?.[u.name])(lineUse[u.name]??={})[u._tactic]=(lineUse[u.name][u._tactic]||0)+1;
  for(const q of ev.skills||[]){const u=st.units[q.unit];if(!u||q.phase==='cast')continue;const c=u.team?'#ffb0a0':'#fff3b0';fx.push({k:'word',x:u.pos_x,y:u.pos_y-u.radius*2.4,w:q.phase==='broken'?'中断':PartyUI.USES[q.skill]?.[0]||q.skill,c,t:0,d:.9});if(q.phase==='broken')continue;if(q.radius)fx.push({k:'blast',x:q.x,y:q.y,r:q.radius,own:q.skill!=='fireball',t:0,d:.4});if(q.skill==='taunt')fx.push({k:'blast',x:q.x,y:q.y,r:95,own:1,t:0,d:.5});if(['snipe','lance','pin'].includes(q.skill))fx.push({k:'arrow',x:u.pos_x,y:u.pos_y-6,x2:q.x,y2:q.y-6,team:0,big:1,t:0,d:.18})}}
 if(ev.attacks.some(a=>a.weapon==='siege')){const h=hero();fx.push({k:'blast',x:h.pos_x,y:h.pos_y,r:h.radius+h.siege.reach,own:1,t:0,d:.35});if(!calm)shake=7}
 if(quarry0()){const u=st.units.tank,o=before.units.tank;for(const p of u.parts)if((o._parts?.[p.id]??p.hp)>0&&u._parts?.[p.id]===0){say(`${PARTS[p.id]}を壊した！ `+{turret:'もう大砲は撃てない',front:'正面からも効く',engine:'向きを変えるのが遅くなった',track_right:'足が遅くなった',track_left:'足が遅くなった'}[p.id],4500);fx.push({k:'blast',x:u.pos_x,y:u.pos_y,r:46,own:1,t:0,d:.5})}}
 for(const a of ev.attacks)if(a.weapon==='charge'){const q=st.units[a.target];if(st.units[a.unit]?.team===0)rammed.add(a.unit);if(q)fx.push({k:'clash',x:q.pos_x,y:q.pos_y,t:0,d:.4})}
 if(lead())for(const x of ev.deaths){const u=st.units[x.unit];if(u?.officer&&u!==quarry())say(u.team?'敵の侍大将を討った！ 味方が勢いづく':'味方の侍大将が倒れた… 味方が浮き足立つ',4500)}
 if(lead()&&!fast){const k=hero()._formation?.shape;if(k&&k!==shown0){if(shown0&&!byHand)say(`作戦が${SHAPES[k]}に替えました`,2500);shown0=k;flash=st.tick+45;ui()}}
 if(musou()&&(hero()._siege||0)>.35)halt('足元の黄色い輪は包囲ゲージ。満ちる前に離れるか、斬る','siege');
 if(spec.field.towers?.length)for(const n of holders().keys())if(st.units[n].team)halt('敵の弓に櫓を奪われました。櫓を押すと、選んだ仲間が狙います','seized');
 for(const h of ev.objectHits||[]){const T=spec.field.towers?.find(t=>t.id===h.object);if(T){fx.push({k:'puff',x:T.x,y:T.y,t:0,d:.4});if(h.hp<=0)say('櫓が壊されました。弓の射程と威力が元に戻ります',4500);else halt('橙色の壊し屋が櫓を壊しています。盾や刀で止めましょう','sapper')}const u=st.units[h.unit];if(u)look(u).swing=st.tick;if(!calm)shake=Math.max(shake,2)}
 for(const h of ev.heals){const t=st.units[h.unit];if(t)fx.push({k:'heal',x:t.pos_x,y:t.pos_y,t:0,d:.6})}
 for(const q of ev.shots||[]){const u=st.units[q.unit];if(q.impactTick<=q.tick&&!u?.weapons.find(w=>w.id===q.weapon)?.sweepDegrees)fx.push({k:'arrow',x:q.fromX,y:q.fromY-6,x2:q.x,y2:q.y-6,team:u?.team,big:1,t:0,d:.14});if(u)look(u).swing=st.tick}
 for(const b of ev.blasts||[]){const mineIs=st.units[b.unit]?.team===0;fx.push({k:'blast',x:b.x,y:b.y,r:b.radius,fan:b.fan,own:mineIs&&b.fan,t:0,d:b.fan?.28:.45});if(!calm)shake=b.fan&&!mineIs?2:6}
 if(musou()&&ev.attacks.some(a=>a.unit==='hero'&&!a.weapon)){const h=hero(),a=ev.attacks.find(a=>a.unit==='hero'),q=st.units[a.target];fx.push({k:'slash',x:h.pos_x,y:h.pos_y,r:h.radius+h.attack_range,a:Math.atan2(q.pos_y-h.pos_y,q.pos_x-h.pos_x),t:0,d:.16})}
 for(const u of Object.values(st.units)){const p=before.units[u.name];if(!p){continue}if(alive(p)&&!alive(u)){if(u.team)kills++;fx.push({k:'puff',x:u.pos_x,y:u.pos_y,t:0,d:.4})}}
 const n=Object.values(st.units).length;if(foes&&n>foes)halt(lead()?'両軍に新手が加わりました':'次の波が来ました','');foes=n;for(const u of lead()?mine().filter(u=>u.name==='hero'):mine())if(u.hp<u.max_hp*.3)halt(`${nm(u.name)}が危ない`,'hp'+u.name);for(const b of st.pending||[])if(st.units[b.unit]?.team&&b.startTick>=st.tick-1)if(b.fan)halt('赤い実線は溜め攻撃。倒せば消えます','windup');else halt(`点線の円に${b.weapon==='catapult'?'石':b.weapon==='cannon'?'砲弾':'爆弾'}が落ちます。撃った敵を倒しても消えません`,'shell');if(fx.length>240)fx.splice(0,fx.length-240)}
// 同じ理由では1回だけ止まる（波は毎回）
function halt(why,key){if(fast||(key&&warned.has(key)))return;if(key)warned.add(key);if(auto&&!musou()){paused=true;acc=0;say(why+'。命令したら「動かす」',60000);ui()}else say(why,key?4500:2500)}
const look=u=>{let l=looksOf.get(u.name);if(!l){l={id:looksOf.size};looksOf.set(u.name,l)}return l};
// 一番長く従っていた行
const most=u=>{const e=Object.entries(lineUse[u.name]||{}).sort((a,b)=>b[1]-a[1])[0],t=e&&u.tactics[e[0]];return t?`。主に${+e[0]+1}行目 ${PartyUI.USES[t.use][0]}`:''};
function finish(){if(shown)return;shown=true;const win=/勝利/.test(outcome),gate=spec.field.objects?.[0].hp;stat();
 const own=lead()?[hero()]:units().filter(u=>u.team===0);
 $('end').innerHTML=`<h2>${win?'勝ち':'負け'}</h2><p>${esc(outcome)}。${Math.round(st.tick/RATE)}秒、${total}体のうち${kills}体を倒した。${gate?`門は${Math.ceil((st.objects?.gate??gate)/gate*100)}%。`:''}</p>
 <h3>仲間</h3><ul>${own.map(u=>`<li><span>${nm(u.name)}</span><span>${alive(u)?`体力 ${Math.ceil(u.hp/u.max_hp*100)}%`:'倒れた'}${party()?most(u):''}</span></li>`).join('')}${lead()?`<li><span>隊</span><span>${squad().length}人</span></li><li><span>味方の軍</span><span>${mine().length}人が無事</span></li>`:''}</ul>
 <div class="row"><button class="go" id="again">${musou()||party()?'もう一度':'同じ配置でもう一度'}</button><button id="fresh" ${musou()?'hidden':''}>${party()?'作戦を見直す':'配置からやり直す'}</button></div>`;$('end').className='on';$('end').scrollTop=0;
 const keep=events.filter(e=>e.tick===1&&(e.command==='take_post'||e.command==='set_stance'));$('again').onclick=()=>{seed++;load(scene,keep)};$('fresh').onclick=()=>{if(party()){plans();return}seed++;load(scene)}}

function size(){const f=$('field'),w=f.clientWidth,h=f.clientHeight;W=lead()&&h?Math.round(Math.max(360,Math.min(MW,H*w/h))):360;scale=Math.min(w/W,h/H);const d=Math.min(devicePixelRatio||1,2.5);cv.style.width=W*scale+'px';cv.style.height=H*scale+'px';cv.width=Math.round(W*scale*d);cv.height=Math.round(H*scale*d);
 ground=document.createElement('canvas');const zoom=lead()?Math.min(cv.width/W,1600/MW):cv.width/W;ground.width=Math.round(MW*zoom);ground.height=Math.round(MH*zoom);const c=ground.getContext('2d');c.scale(ground.width/MW,ground.height/MH);$('field').classList.toggle('musou',musou());(scene==='bridge'?paint:lead()?paintWar:paintFort)(c)}
function paintFort(c){let a=11;const rnd=()=>(a=(a*16807)%2147483647)/2147483647;c.fillStyle='#8aa860';c.fillRect(0,0,W,H);c.fillStyle='#7a9853';for(let i=0;i<44;i++){c.beginPath();c.ellipse(rnd()*W,rnd()*H,16+rnd()*34,6+rnd()*12,0,0,7);c.fill()}
 c.lineCap='round';c.strokeStyle='#d3b780';c.lineWidth=40;c.beginPath();c.moveTo(180,600);c.bezierCurveTo(190,480,230,420,232,330);c.bezierCurveTo(234,250,150,260,160,170);c.bezierCurveTo(166,110,200,60,190,-10);c.stroke();c.strokeStyle='#e0c896';c.lineWidth=24;c.stroke();
 const rows=spec.field.cells,seen=new Set();rows.forEach((row,y)=>{if(y>=58)return;[...row].forEach((q,x)=>{if(q!=='#'||seen.has(x+','+y))return;let x1=x,y1=y;while(row[x1+1]==='#')x1++;while(y1<57&&rows[y1+1][x]==='#')y1++;for(let i=x;i<=x1;i++)for(let j=y;j<=y1;j++)seen.add(i+','+j);
  const X=x*10,Y=y*10,w=(x1-x+1)*10,h=(y1-y+1)*10;c.fillStyle='#3a4a2e66';c.fillRect(X+7,Y+8,w,h);c.fillStyle='#6f665c';c.fillRect(X,Y,w,h);c.fillStyle='#9b9085';c.fillRect(X,Y-9,w,h);c.fillStyle='#564d45';c.fillRect(X+6,Y-3,w-12,h-12);c.fillStyle='#75695d';for(let i=0;i<w/9;i++)c.fillRect(X+8+rnd()*(w-22),Y+rnd()*(h-18),4+rnd()*5,3+rnd()*3);c.fillStyle='#b5aa9d';for(let i=0;i<w;i+=11)c.fillRect(X+i,Y-9,8,4)})});
 for(let i=0;i<20;i++){const x=rnd()*W,y=rnd()*400,cx=x/10|0,cy=y/10|0;if([-2,-1,0,1,2].some(p=>[-2,-1,0,1,2].some(q=>rows[cy+q]?.[cx+p]==='#'))||Math.abs(x-190)<60)continue;c.fillStyle='#2f5a3466';c.beginPath();c.ellipse(x+4,y+8,11,5,0,0,7);c.fill();c.fillStyle='#4a7a40';c.beginPath();c.arc(x,y,9,0,7);c.fill();c.fillStyle='#679a50';c.beginPath();c.arc(x-2,y-3,6,0,7);c.fill()}
 if(musou()||party())return;
 c.fillStyle='#4e5358';c.fillRect(0,578,W,22);c.fillStyle='#8b9094';c.fillRect(0,572,W,14);for(let x=0;x<W;x+=16){c.fillStyle='#a4a9ab';c.fillRect(x,566,10,8)}c.fillStyle='#767b80';c.fillRect(118,556,16,44);c.fillRect(226,556,16,44)}
function paintRuins(c,rnd){const rows=spec.field.cells,seen=new Set();rows.forEach((row,y)=>[...row].forEach((q,x)=>{if(q!=='#'||seen.has(x+','+y))return;let x1=x,y1=y;while(row[x1+1]==='#')x1++;while(rows[y1+1]?.[x]==='#')y1++;for(let i=x;i<=x1;i++)for(let j=y;j<=y1;j++)seen.add(i+','+j);const X=x*10,Y=y*10,w=(x1-x+1)*10,h=(y1-y+1)*10;c.fillStyle='#3a4a2e66';c.fillRect(X+7,Y+8,w,h);c.fillStyle='#6f665c';c.fillRect(X,Y,w,h);c.fillStyle='#9b9085';c.fillRect(X,Y-9,w,h);c.fillStyle='#564d45';c.fillRect(X+6,Y-3,w-12,h-12);c.fillStyle='#75695d';for(let i=0;i<w/9;i++)c.fillRect(X+8+rnd()*(w-22),Y+rnd()*(h-18),4+rnd()*5,3+rnd()*3);c.fillStyle='#b5aa9d';for(let i=0;i<w;i+=11)c.fillRect(X+i,Y-9,8,4)}))}
function paintWar(c){let a=23;const rnd=()=>(a=(a*16807)%2147483647)/2147483647;c.fillStyle='#9aae66';c.fillRect(0,0,MW,MH);
 for(let i=0;i<130;i++){c.fillStyle=i%3?'#8a9f58':'#aabb78';c.beginPath();c.ellipse(rnd()*MW,rnd()*MH,18+rnd()*44,6+rnd()*14,0,0,7);c.fill()}
 if(scene==='tank')c.save(),c.scale(MW/640,MH/900);c.lineCap='round';for(const[w,q]of[[46,'#cdb582'],[28,'#dcc797']]){c.strokeStyle=q;c.lineWidth=w;c.beginPath();c.moveTo(330,MH);c.bezierCurveTo(300,640,350,560,320,430);c.bezierCurveTo(290,300,330,200,320,60);c.stroke()}
 if(scene==='tank'){c.restore();paintRuins(c,rnd);return}
 c.fillStyle='#b9a273';c.beginPath();c.ellipse(320,92,95,46,0,0,7);c.fill();for(const s of[-1,1])for(let i=0;i<4;i++){const x=320+s*(78+i*13),y=52+i*20;c.fillStyle='#e9e2cf';c.fillRect(x-7,y-13,14,22);c.fillStyle='#7d2230';c.fillRect(x-7,y-13,14,7)}
 const rows=spec.field.cells;for(let y=0;y<rows.length;y++)for(let x=0;x<rows[y].length;x++)if(rows[y][x]==='#'){c.fillStyle='#4f6b3a';c.fillRect(x*10,y*10,10,10)}
 for(let y=0;y<rows.length;y++)for(let x=0;x<rows[y].length;x++){if(rows[y][x]!=='#'||(x+y)%2)continue;const X=x*10+3+rnd()*5,Y=y*10+2+rnd()*5;c.fillStyle='#24452c88';c.beginPath();c.ellipse(X+4,Y+6,9,5,0,0,7);c.fill();c.fillStyle=rnd()>.5?'#3f7440':'#4a8048';c.beginPath();c.arc(X,Y-3,9,0,7);c.fill();c.fillStyle='#6aa258';c.beginPath();c.arc(X-3,Y-6,5,0,7);c.fill()}}
function paint(c){let a=7;const rnd=()=>(a=(a*16807)%2147483647)/2147483647,R=B.RIVER,P=B.BRIDGE;
 c.fillStyle='#7ba85a';c.fillRect(0,0,B.W,B.H);c.fillStyle='#6b984d';for(let i=0;i<46;i++){c.beginPath();c.ellipse(rnd()*B.W,rnd()*B.H,16+rnd()*34,6+rnd()*12,0,0,7);c.fill()}
 c.strokeStyle='#d9bd84';c.lineWidth=44;c.lineCap='round';c.beginPath();c.moveTo(180,600);c.bezierCurveTo(186,500,176,400,180,320);c.lineTo(180,250);c.bezierCurveTo(184,170,150,90,176,-10);c.stroke();c.strokeStyle='#e4cd99';c.lineWidth=26;c.stroke();
 c.fillStyle='#8a7a52';c.fillRect(0,R.y0-7,B.W,R.y1-R.y0+14);const w=c.createLinearGradient(0,R.y0,0,R.y1);w.addColorStop(0,'#2f7f92');w.addColorStop(.5,'#3f9fb0');w.addColorStop(1,'#2b7386');c.fillStyle=w;c.fillRect(0,R.y0,B.W,R.y1-R.y0);
 c.strokeStyle='#8fd0d6';c.lineWidth=1.4;for(let i=0;i<26;i++){const x=rnd()*B.W,y=R.y0+6+rnd()*(R.y1-R.y0-12);c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+7,y-3,x+15,y);c.stroke()}
 c.fillStyle='#17505f';c.fillRect(P.x0+4,R.y1-4,P.x1-P.x0,9);c.fillStyle='#a9713f';c.fillRect(P.x0,R.y0-9,P.x1-P.x0,R.y1-R.y0+18);for(let y=R.y0-9;y<R.y1+9;y+=8){c.fillStyle=rnd()>.5?'#b98050':'#9c6636';c.fillRect(P.x0+3,y,P.x1-P.x0-6,6.6)}
 c.fillStyle='#6d4424';for(const x of[P.x0-3,P.x1-3])c.fillRect(x,R.y0-12,6,R.y1-R.y0+24);c.fillStyle='#d8a066';for(const x of[P.x0-4,P.x1-4])for(const y of[R.y0-14,R.y0+18,R.y1-28,R.y1+4])c.fillRect(x,y,8,8);
 for(let i=0;i<26;i++){const x=rnd()*B.W,y=rnd()*560,road=Math.abs(x-178)<46;if(road||(y>R.y0-26&&y<R.y1+26)||(y>330&&x>70&&x<290))continue;c.fillStyle='#2f5a3466';c.beginPath();c.ellipse(x+4,y+9,14,6,0,0,7);c.fill();c.fillStyle='#3f7440';c.beginPath();c.arc(x,y,12,0,7);c.fill();c.fillStyle='#5b9450';c.beginPath();c.arc(x-3,y-4,8,0,7);c.fill()}
 c.fillStyle='#4e5358';c.fillRect(0,578,B.W,22);c.fillStyle='#8b9094';c.fillRect(0,572,B.W,14);for(let x=0;x<B.W;x+=16){c.fillStyle='#a4a9ab';c.fillRect(x,566,10,8)}c.fillStyle='#767b80';c.fillRect(118,556,16,44);c.fillRect(226,556,16,44);c.fillStyle='#b4b8b8';c.fillRect(116,552,20,7);c.fillRect(224,552,20,7)}
const looks={hero:['#c8452e','#3b2a22'],ace:['#c8452e','#3b2a22'],shield:['#3f6fae','#c79a4a'],bow:['#4d8a57','#7a4a2a'],healer:['#f1ead8','#d3895a'],grunt:['#5b4a63','#2f2833'],sapper:['#d0722a','#4a2c16'],spear:['#6b3f52','#2f2833'],archer:['#5a5a3c','#2f2833'],imp:['#8a5fa0','#b98fce'],catapult:['#6b5a48','#3a3028'],giant:['#8c7a68','#6d5c4c'],chief:['#2c2530','#8d1f2d'],hand:['#e58a35','#3b2a22'],foot:['#3f6fae','#2b3a55'],foot2:['#6a4668','#2f2833'],bow2:['#5a5a3c','#2f2833'],guard2:['#8d2f3a','#241c24'],officer:['#274b86','#d9b24a'],officer2:['#4a2a45','#d9b24a'],mage:['#5b4aa8','#d8dcea'],rogue:['#3a4a4e','#1f2526'],shaman:['#7a3f8a','#cfc6b0'],plate:['#7d4a44','#4a4f55']};
function person(u,x,y,now){const r=u.r,[body,hair]=looks[u.kind],foe=u.team,swing=Math.max(0,1-(s.tick-(u.swing??-99))/6),bob=(Math.abs(x-(u.lx??x))+Math.abs(y-(u.ly??y))>.05&&!calm)?Math.sin(now/70+u.id)*r*.12:0;u.lx=x;u.ly=y;
 g.save();g.translate(x,y);g.fillStyle='#1d3a2a55';g.beginPath();g.ellipse(2,r*.55,r*1.05,r*.45,0,0,7);g.fill();if(u.fallen>0)g.translate(0,r*.3);g.scale(u.face,u.fallen>0?.8:1);g.translate(0,bob);
 const skin=u.kind==='imp'?'#b98fce':u.kind==='giant'?'#b59c84':'#f3cfa6';g.fillStyle=u.hurt>s.tick-3?'#fff':body;g.beginPath();g.moveTo(-r*.72,r*.6);g.quadraticCurveTo(-r*.8,-r*.7,0,-r*.75);g.quadraticCurveTo(r*.8,-r*.7,r*.72,r*.6);g.closePath();g.fill();
 g.fillStyle=skin;g.beginPath();g.arc(0,-r*1.05,r*.62,0,7);g.fill();g.fillStyle=hair;g.beginPath();g.arc(-r*.06,-r*1.15,r*.64,Math.PI*.95,Math.PI*2.02);g.fill();
 if(u.kind==='imp'){g.beginPath();g.moveTo(-r*.6,-r*1.2);g.lineTo(-r*.9,-r*2);g.lineTo(-r*.1,-r*1.6);g.moveTo(r*.6,-r*1.2);g.lineTo(r*.9,-r*2);g.lineTo(r*.1,-r*1.6);g.fill()}
 g.fillStyle=foe?'#ffdf6b':'#33261f';g.fillRect(r*.12,-r*1.05,r*.14,r*.2);g.fillRect(r*.4,-r*1.05,r*.14,r*.2);g.lineCap='round';
 if(u.kind==='shield'||u.kind==='plate'){g.fillStyle='#dfe6ea';g.beginPath();g.moveTo(r*.05,-r*.7);g.lineTo(r*1.15,-r*.7);g.quadraticCurveTo(r*1.15,r*.5,r*.6,r*.85);g.quadraticCurveTo(r*.05,r*.5,r*.05,-r*.7);g.fill();g.fillStyle=foe?'#8d2f3a':'#3f6fae';g.fillRect(r*.48,-r*.55,r*.24,r*1.05)}
 else if(u.k.role==='ranged'){g.strokeStyle='#5d3a1e';g.lineWidth=1.8;g.beginPath();g.arc(r*.45,-r*.2,r*.8,-1.2,1.2);g.stroke()}
 else if(u.kind==='healer'||u.kind==='mage'||u.kind==='shaman'){g.strokeStyle='#8a5a30';g.lineWidth=2;g.beginPath();g.moveTo(r*.8,r*.7);g.lineTo(r*.8,-r*1.4);g.stroke();g.fillStyle='#f3c64f';g.beginPath();g.arc(r*.8,-r*1.5,2.6,0,7);g.fill()}
 else if(u.kind!=='imp'){g.save();g.translate(r*.65,-r*.1);g.rotate(-.5+swing*1.7);g.strokeStyle=u.kind==='giant'?'#5e4127':'#e8eef0';g.lineWidth=u.kind==='giant'?9:2.4;g.beginPath();g.moveTo(0,0);g.lineTo(0,-r*(u.kind==='spear'||u.kind.startsWith('foot')?2.3:1.5));g.stroke();g.restore()}
 if(u.kind==='chief'){g.fillStyle='#f3c64f';g.beginPath();g.moveTo(-r*.3,-r*1.7);g.lineTo(-r*.7,-r*2.4);g.lineTo(0,-r*1.95);g.lineTo(r*.7,-r*2.4);g.lineTo(r*.3,-r*1.7);g.fill()}
 g.restore();if(u.hp<u.max&&(!foe&&u.max>81||u.max>200)){const w=Math.max(16,r*1.7);g.fillStyle='#0b2229aa';g.fillRect(x-w/2,y-r*2.1-5,w,3.4);g.fillStyle=foe?'#f0653a':u.hp/u.max>.35?'#b7e07a':'#f3c64f';g.fillRect(x-w/2,y-r*2.1-5,w*u.hp/u.max,3.4)}}

// 撃てる範囲。射角の外、近すぎる所、建物の陰は塗らない
function reachShape(u,range,min,mid,half,seeThrough){const f=ctx.field,n=half>=Math.PI?96:Math.max(12,Math.ceil(half*24)),pts=[];for(let i=0;i<=n;i++){const a=mid-half+2*half*i/n;let r=range;if(!seeThrough&&f.opaque){r=u.radius;for(let q=u.radius+6;q<=range;q+=6){if(!Core.clearShot(f,{x:u.pos_x,y:u.pos_y},{x:u.pos_x+Math.cos(a)*q,y:u.pos_y+Math.sin(a)*q}))break;r=q}if(range-r<6)r=range}pts.push([a,r])}
 g.beginPath();pts.forEach(([a,r],i)=>g[i?'lineTo':'moveTo'](u.pos_x+Math.cos(a)*r,u.pos_y+Math.sin(a)*r));if(half>=Math.PI){g.closePath();if(min){g.moveTo(u.pos_x+min,u.pos_y);g.arc(u.pos_x,u.pos_y,min,0,TAU,true)}}else{for(let i=pts.length;i--;)g.lineTo(u.pos_x+Math.cos(pts[i][0])*(min||u.radius),u.pos_y+Math.sin(pts[i][0])*(min||u.radius));g.closePath()}}
function showReach(u,color){g.fillStyle=color+'22';g.strokeStyle=color+'cc';g.lineWidth=1.3;const face={x:u.face_x??0,y:u.face_y??(u.team?1:-1)};
 if(u.weapons?.length)for(const w of u.weapons){const m=Core.toWorld(face,Core.directionAt(w.mountDegrees||0));reachShape(u,u.radius+w.range,w.minRange?u.radius+w.minRange:0,Math.atan2(m.y,m.x),(w.arcDegrees??360)/360*Math.PI,w.arcing);g.fill('evenodd');g.stroke()}
 else{reachShape(u,u.radius+u.attack_range*(holders().get(u.name)?.reach??1),0,0,Math.PI,u.attack_range<30);g.fill();g.stroke()}}
const LIFT=20,holders=()=>Core.towerHolders(spec.field.towers||[],units(),st.objects);
// 櫓。空なら旗なし、弓がいれば青い旗
function drawTower(t,by){const left=t.hp?(st.objects?.[t.id]??t.hp)/t.hp:1;
 if(left<=0){g.strokeStyle='#4a3120';g.lineWidth=4;for(const[a,b,c,d]of[[-16,6,6,-3],[-8,-4,15,7],[-3,9,12,-5]]){g.beginPath();g.moveTo(t.x+a,t.y+b);g.lineTo(t.x+c,t.y+d);g.stroke()}return}
 if(left<1){g.fillStyle='#0b2229aa';g.fillRect(t.x-18,t.y+15,36,4);g.fillStyle='#f0653a';g.fillRect(t.x-18,t.y+15,36*left,4)}g.fillStyle='#0b222933';g.beginPath();g.ellipse(t.x,t.y+7,19,8,0,0,7);g.fill();g.strokeStyle='#5b3b22';g.lineWidth=4;for(const d of[-12,12]){g.beginPath();g.moveTo(t.x+d*1.15,t.y+9);g.lineTo(t.x+d,t.y-LIFT+7);g.stroke()}g.lineWidth=2;g.beginPath();g.moveTo(t.x-13,t.y+6);g.lineTo(t.x+12,t.y-8);g.moveTo(t.x+13,t.y+6);g.lineTo(t.x-12,t.y-8);g.stroke();g.fillStyle='#a8743f';g.strokeStyle='#5b3b22';g.beginPath();g.ellipse(t.x,t.y-LIFT+7,18,8,0,0,7);g.fill();g.stroke();
 if(by){g.strokeStyle='#3b2a1c';g.beginPath();g.moveTo(t.x+17,t.y-LIFT+7);g.lineTo(t.x+17,t.y-LIFT-24);g.stroke();g.fillStyle=by.team?'#a3263a':'#2f62a8';g.fillRect(t.x+17,t.y-LIFT-24,12,9)}else if(!started||st.tick%40<20){g.strokeStyle='#fff3b0';g.lineWidth=1.6;g.setLineDash([3,3]);g.beginPath();g.ellipse(t.x,t.y-LIFT+7,22,11,0,0,7);g.stroke();g.setLineDash([])}}
function engine(u,x,y,k){const l=look(u),kick=Math.max(0,1-(s.tick-(l.swing??-99))/7),aim=u._weapons?.[0],face={x:u.face_x??0,y:u.face_y??(u.team?1:-1)},d=aim?Core.toWorld(face,{x:aim.aimX,y:aim.aimY}):face,a=Math.atan2(d.y,d.x);
 g.save();g.translate(x,y);g.fillStyle='#1d3a2a55';g.beginPath();g.ellipse(3,6,17,9,0,0,7);g.fill();
 if(k==='catapult'){g.rotate(a);g.fillStyle='#4a3626';for(const q of[-9,9])for(const p of[-8,7]){g.beginPath();g.arc(p,q,4,0,7);g.fill()}g.fillStyle='#7c5a3a';g.fillRect(-13,-7,26,14);g.strokeStyle='#c79a5a';g.lineWidth=4;g.beginPath();g.moveTo(-10,0);g.lineTo(4+kick*10,0);g.stroke();g.fillStyle='#8d8a84';g.beginPath();g.arc(-9+kick*22,0,4.5,0,7);g.fill()}
 else{g.fillStyle='#6f7478';g.beginPath();g.arc(0,0,14,0,7);g.fill();g.fillStyle='#a5aaab';g.beginPath();g.arc(0,-3,12.5,0,7);g.fill();g.translate(0,-3);g.rotate(a);
  if(k==='mortar'){g.fillStyle='#3a4148';g.fillRect(-7-kick*3,-6,18,12);g.fillStyle='#15191c';g.beginPath();g.ellipse(11-kick*3,0,3,5,0,0,7);g.fill()}else{g.strokeStyle='#8a5a30';g.lineWidth=4;g.beginPath();g.moveTo(-9,0);g.lineTo(13,0);g.stroke();g.strokeStyle='#c8452e';g.lineWidth=3;g.beginPath();g.arc(1,0,11,-1.25,1.25);g.stroke();g.strokeStyle='#f7f1de';g.lineWidth=1;g.beginPath();g.moveTo(4.5,-10);g.lineTo(-5+kick*9,0);g.lineTo(4.5,10);g.stroke()}}
 g.restore();if(u.hp<u.max_hp){g.fillStyle='#0b2229aa';g.fillRect(x-14,y-22,28,3.4);g.fillStyle=u.team?'#f0653a':'#b7e07a';g.fillRect(x-14,y-22,28*Math.max(0,u.hp)/u.max_hp,3.4)}}
const shape=(b,r)=>{g.beginPath();if(b.fan&&b.fan.degrees<360){const a=Math.atan2(b.fan.dirY,b.fan.dirX),h=b.fan.degrees/360*Math.PI;g.moveTo(b.x,b.y);g.arc(b.x,b.y,r,a-h,a+h);g.closePath()}else g.arc(b.x,b.y,r,0,7)};
// 攻撃の予告。倒せば消える「溜め」は実線で、中から満ちる。倒しても落ちる「弾」は点線と斜線で、輪が縮む。色は種類ごと（仮決め）
const WARN={windup:'232,52,36',bomb:'255,150,20',stone:'225,232,240',magic:'190,90,255',ours:'70,205,255'};
const warnKind=b=>st.units[b.unit]?.team===0?'ours':b.fan?'windup':b.weapon==='catapult'?'stone':b.weapon==='bomb'||b.weapon==='cannon'?'bomb':'magic';
function warn(b,t){const k=warnKind(b),c=WARN[k];g.save();
 if(b.fan){g.fillStyle=`rgba(${c},.2)`;shape(b,b.radius);g.fill();g.fillStyle=`rgba(${c},.5)`;shape(b,b.radius*t);g.fill();g.strokeStyle=`rgb(${c})`;g.lineWidth=2.5;shape(b,b.radius);g.stroke()}
 else{const R=b.radius;g.fillStyle=`rgba(${c},.22)`;shape(b,R);g.fill();g.save();g.clip();g.strokeStyle=`rgba(${c},.55)`;g.lineWidth=2;g.beginPath();for(let q=-R*2;q<R*2;q+=9){g.moveTo(b.x+q-R,b.y+R);g.lineTo(b.x+q+R,b.y-R)}g.stroke();g.restore();
  for(const[w,s]of[[5,'#1d2a2ecc'],[2.5,`rgb(${c})`]]){g.strokeStyle=s;g.lineWidth=w;g.setLineDash([7,5]);shape(b,R);g.stroke();g.setLineDash([]);shape(b,Math.max(1,R*(1-t)));g.stroke()}
  g.translate(b.x,b.y);g.fillStyle=`rgb(${c})`;g.strokeStyle='#1d2a2e';g.lineWidth=2;g.beginPath();
  if(k==='stone'){g.moveTo(-8,3);g.lineTo(-5,-6);g.lineTo(3,-7);g.lineTo(8,-1);g.lineTo(5,6);g.lineTo(-4,7);g.closePath()}
  else if(k==='magic'){for(let i=0;i<10;i++)g.lineTo(Math.sin(i*Math.PI/5)*(i%2?4:9),-Math.cos(i*Math.PI/5)*(i%2?4:9));g.closePath()}
  else if(k==='bomb'){g.moveTo(3,-5);g.lineTo(7,-10);g.moveTo(6.5,1);g.arc(0,1,6.5,0,7)}
  else{g.moveTo(-8,0);g.lineTo(8,0);g.moveTo(0,-8);g.lineTo(0,8)}
  if(k==='ours'){g.lineWidth=5;g.stroke();g.strokeStyle=`rgb(${c})`;g.lineWidth=2.5;g.stroke()}else{g.stroke();g.fill()}}
 g.restore()}
// 包囲ゲージ: 足元の黄色い輪。近くの雑魚が多いほど速く溜まり、満タンで1回だけ痛い
function siegeRing(h,x,y,now){const v=h._siege||0;if(v<=.01)return;const hot=v>.7,R=22,Y=y+h.radius*.5;g.save();g.lineCap='butt';g.setLineDash([]);
 g.strokeStyle='#ffe23d55';g.lineWidth=1.5;g.beginPath();g.arc(x,y,h.radius+h.siege.reach,0,7);g.stroke();
 g.strokeStyle='#1d2a2ecc';g.lineWidth=8;g.beginPath();g.ellipse(x,Y,R,R*.62,0,0,7);g.stroke();
 g.strokeStyle=hot&&!calm&&now%240<120?'#fff':'#ffe23d';g.lineWidth=5;g.beginPath();g.ellipse(x,Y,R,R*.62,0,-Math.PI/2,-Math.PI/2+TAU*v);g.stroke();g.restore()}
const seen=u=>{const k=kindOf(u.name);if(!lead())return DRAWN[k]||k;if(k==='general')return'chief';if(u.name.startsWith('squad_')&&k==='bow')return'bow';return u.team&&looks[k+'2']?k+'2':k};
// 戦車。車体は向きのとおり、砲塔は計算側のねらいのとおりに描く。壊れた部位は黒くなる
function tank(u,x,y,now){const l=look(u),dead=!alive(u),a=Math.atan2(u.face_y??1,u.face_x??0),hp=k=>{const p=u.parts.find(p=>p.id===k);return(u._parts?.[k]??p.hp)/p.maxHp},tone=(k,c)=>dead||hp(k)<=0?'#26282a':c,hit=(l.hurt??-99)>s.tick-2&&!dead;
 g.save();g.translate(x,y);g.fillStyle='#1d2a2a66';g.beginPath();g.ellipse(6,10,44,34,0,0,7);g.fill();g.rotate(a);
 for(const[k,q]of[['track_right',1],['track_left',-1]]){g.fillStyle=tone(k,'#4b4a45');g.fillRect(-38,q>0?17:-31,76,14);g.fillStyle=tone(k,'#77746a');const o=dead||hp(k)<=0?0:((x*u.face_x+y*u.face_y)%8+8)%8;for(let i=-36+o;i<36;i+=8)g.fillRect(i,q>0?17:-31,3,14)}
 g.fillStyle=dead?'#3b3d3c':hit?'#c9cdb6':'#6f7a52';g.fillRect(-34,-20,68,40);g.fillStyle=tone('front','#94a06d');g.beginPath();g.moveTo(24,-22);g.lineTo(38,-14);g.lineTo(38,14);g.lineTo(24,22);g.fill();
 g.fillStyle=tone('engine','#565f3f');g.fillRect(-36,-14,14,28);if(!dead){g.strokeStyle='#f7f1de';g.lineWidth=3;g.beginPath();g.moveTo(26,-9);g.lineTo(34,0);g.lineTo(26,9);g.stroke();g.fillStyle='#ffe9a0';g.fillRect(34,-15,4,5);g.fillRect(34,10,4,5)}g.fillStyle='#2f3524';for(let i=-10;i<12;i+=6)g.fillRect(-34,i,10,2.5);
 const w=u._weapons?.[0],kick=Math.max(0,1-(s.tick-(l.swing??-99))/8)*5;g.rotate(w?Math.atan2(w.aimY,w.aimX):0);g.fillStyle=tone('turret','#7d6335');g.fillRect(8-kick,-4,44,8);g.fillRect(46-kick,-6,8,12);g.fillStyle=tone('turret','#c79f5a');g.beginPath();g.arc(0,0,17,0,7);g.fill();g.fillStyle=tone('turret','#e2c283');g.beginPath();g.arc(-4,-4,6,0,7);g.fill();g.restore();
 if(!calm)for(const k of Object.keys(PARTS))if((dead||hp(k)<=0)&&k!=='front'){const o={turret:[0,0],engine:[-30,0],track_right:[0,24],track_left:[0,-24]}[k],X=x+Math.cos(a)*o[0]-Math.sin(a)*o[1],Y=y+Math.sin(a)*o[0]+Math.cos(a)*o[1];for(let i=0;i<3;i++){const q=(now/1400+i/3)%1;g.fillStyle=`rgba(50,50,50,${.45*(1-q)})`;g.beginPath();g.arc(X+Math.sin(i*2+q*3)*5,Y-q*38,5+q*9,0,7);g.fill()}}
 if(dead)return;const bar=(X,Y,w,v,c)=>{g.fillStyle='#0b2229cc';g.fillRect(X,Y,w,4);g.fillStyle=c;g.fillRect(X,Y,w*v,4)};bar(x-34,y-58,68,Math.max(0,u.hp)/u.max_hp,'#f0653a');
 // 傷ついた部位だけ、その場所に残りを出す
 for(const[k,o]of Object.entries({turret:[0,0],front:[34,0],engine:[-34,0],track_right:[0,28],track_left:[0,-28]})){const v=hp(k);if(v<1&&v>0)bar(x+Math.cos(a)*o[0]-Math.sin(a)*o[1]-10,y+Math.sin(a)*o[0]+Math.cos(a)*o[1]-2,20,v,'#ffe23d')}}
function sights(u){const face={x:u.face_x??0,y:u.face_y??1},base=Math.atan2(face.y,face.x);u.weapons.forEach((w,i)=>{if(w.sweepDegrees||(w.part&&broken(u,w.part)))return;const o=u._weapons?.[i];
  if(w.turnDegrees&&w.part==='turret'){if(!o)return;const d=Core.toWorld(face,{x:o.aimX,y:o.aimY}),shell=(st.pending||[]).find(b=>b.unit===u.name&&b.weapon===w.id),far=shell?Math.hypot(shell.x-u.pos_x,shell.y-u.pos_y):u.radius+w.range;reachShape(u,far,54,Math.atan2(d.y,d.x),.03,w.arcing);g.fillStyle=shell||o.timer<=.8?'#ff5a3c88':'#ff5a3c3a';g.fill()}
  else{reachShape(u,u.radius+w.range,u.radius,base,(w.arcDegrees??360)/360*Math.PI,false);g.fillStyle='#ffe08a1c';g.strokeStyle='#ffe08a88';g.lineWidth=1.2;g.fill();g.stroke()}})}
const DRAWN={captain:'chief',pikeman:'spear',bomber:'imp',ogre:'giant',knight:'shield',fighter:'hero',ranger:'bow',cleric:'healer',sling:'archer',guard:'plate',brute:'giant'};
// 詠唱の残り、ひるみ、守りの膜
function marks(u,x,y,now){const top=y-u.radius*2.1-10,m=st.mechanicsStates?.[u.name];g.textAlign='center';g.font='700 11px sans-serif';
 if(m?.barrier?.amount>0){g.strokeStyle='#7fd0ffcc';g.lineWidth=2;g.beginPath();g.arc(x,y-5,u.radius*1.7,0,7);g.stroke()}
 if(u._taunt&&u._taunt.until>st.tick){g.fillStyle='#ff6b57';g.beginPath();g.moveTo(x-4,top-8);g.lineTo(x+4,top-8);g.lineTo(x,top);g.fill()}
 if(m?.statuses?.some(q=>q.id==='stun'&&q.remainingSeconds>0)){g.fillStyle='#ffe23d';for(let i=0;i<3;i++){const a=now/250+i*2.1;g.beginPath();g.arc(x+Math.cos(a)*u.radius,top+4+Math.sin(a)*3,2.2,0,7);g.fill()}}
 const c=u._cast;if(!c)return;const t=Math.min(1,(st.tick-c.startTick)/(c.endTick-c.startTick)),to=st.units[c.target],col=u.team?'#d08aff':'#ffe9a0',w=PartyUI.USES[c.skill]?.[0]||'';g.strokeStyle='#0b2229';g.lineWidth=3;g.strokeText(w,x,top-8);g.fillStyle=col;g.fillText(w,x,top-8);g.fillStyle='#0b2229cc';g.fillRect(x-16,top-4,32,4);g.fillStyle=col;g.fillRect(x-16,top-4,32*t,4);
 if(to&&to!==u){g.strokeStyle=col+'99';g.lineWidth=1.4;g.setLineDash([4,4]);g.beginPath();g.moveTo(x,y);g.lineTo(to.pos_x,to.pos_y);const R=u.skills.find(q=>q.id===c.skill)?.radius;if(R){g.moveTo(to.pos_x+R,to.pos_y);g.arc(to.pos_x,to.pos_y,R,0,7)}g.stroke();g.setLineDash([])}}
function draw(now,mix){g.setTransform(1,0,0,1,0,0);const eye=hero();if(lead()&&eye){const p=prev.get('hero')||[eye.pos_x,eye.pos_y],X=p[0]+(eye.pos_x-p[0])*mix,Y=p[1]+(eye.pos_y-p[1])*mix;cam={x:Math.max(0,Math.min(MW-W,X-W/2)),y:Math.max(0,Math.min(MH-H,Y-H*.58))}}else cam={x:0,y:0};
 const gz=ground.width/MW;g.drawImage(ground,cam.x*gz,cam.y*gz,W*gz,H*gz,0,0,cv.width,cv.height);const q=shake;shake*=.86;if(shake<.3)shake=0;g.setTransform(cv.width/W,0,0,cv.height/H,(q?Math.sin(now)*q:0)-cam.x*cv.width/W,(q?Math.cos(now*1.3)*q:0)-cam.y*cv.height/H);
 if(spec.field.objects){const full=spec.field.objects[0].hp,gate=(st.objects?.gate??full)/full;g.fillStyle=gate>.5?'#7a4c29':gate>0?'#6a3520':'#2a1d16';g.fillRect(134,564,92,36);if(gate>0){g.strokeStyle='#4a2c16';g.lineWidth=2;for(let x=146;x<224;x+=13){g.beginPath();g.moveTo(x,564);g.lineTo(x,600);g.stroke()}}if(gate<1){g.fillStyle='#0b2229aa';g.fillRect(140,557,80,4);g.fillStyle='#f0653a';g.fillRect(140,557,80*Math.max(0,gate),4)}}
 const picked=lead()?[]:chosen();if(ranges){for(const u of picked.length>3?[]:picked)showReach(u,'#fff3b0');const e=st.units[spy];if(alive(e))showReach(e,'#ff5a3c')}
 if(lead()&&alive(hero()))for(const u of squad()){const q=st.posts?.[u.name];if(!q?.squad)continue;if(st.tick<flash){g.fillStyle='#fff3b0cc';g.beginPath();g.arc(q.x,q.y,3,0,7);g.fill()}if(q.squad.resting){g.strokeStyle='#7fd0ff';g.lineWidth=2;g.beginPath();g.ellipse(u.pos_x,u.pos_y+5,u.radius+3,(u.radius+3)*.55,0,0,7);g.stroke()}}
 if(quarry0()&&alive(st.units.tank))sights(st.units.tank);
 for(const b of st.pending||[])warn(b,Math.min(1,(st.tick+(started&&!paused?mix:0)-b.startTick)/(b.impactTick-b.startTick)));
 if(musou()&&alive(hero())){const h=hero();if(tempo<.8&&!calm){trail.push([h.pos_x,h.pos_y]);if(trail.length>9)trail.shift()}else trail.shift();trail.forEach(([x,y],i)=>{g.fillStyle=`rgba(255,120,80,${i/40})`;g.beginPath();g.arc(x,y-4,h.radius,0,7);g.fill()})}
 if(lead()&&started&&!outcome&&alive(hero())){const R=rushing();
  for(const u of R){const p=prev.get(u.name);if(st.posts[u.name].squad.rush.run===undefined||!p)continue;const dx=u.pos_x-p[0],dy=u.pos_y-p[1],n=Math.hypot(dx,dy);if(n<.5)continue;g.strokeStyle='#ffb27acc';g.lineWidth=3;g.beginPath();g.moveTo(u.pos_x-dx/n*9,u.pos_y-dy/n*9);g.lineTo(u.pos_x-dx/n*24,u.pos_y-dy/n*24);g.stroke()}
  if(!R.length&&byHand&&squad().length){const p=planned(),men=squad(),x0=men.reduce((a,u)=>a+u.pos_x,0)/men.length,y0=men.reduce((a,u)=>a+u.pos_y,0)/men.length,{x,y}=p.to?{x:p.to.pos_x,y:p.to.pos_y}:p.point,n=Math.hypot(x-x0,y-y0);
   if(p.to&&n>8){const ux=(x-x0)/n,uy=(y-y0)/n,e=n-p.to.radius-6,c=p.ram?'#f0653a':'#dfe3dc';g.save();g.globalAlpha=.8;g.strokeStyle=g.fillStyle=c;g.lineWidth=4;g.setLineDash(p.ram?[]:[5,6]);if(e>14){g.beginPath();g.moveTo(x0+ux*8,y0+uy*8);g.lineTo(x0+ux*(e-9),y0+uy*(e-9));g.stroke();g.setLineDash([]);g.beginPath();g.moveTo(x0+ux*e,y0+uy*e);g.lineTo(x0+ux*(e-13)-uy*8,y0+uy*(e-13)+ux*8);g.lineTo(x0+ux*(e-13)+uy*8,y0+uy*(e-13)-ux*8);g.fill()}g.setLineDash([]);g.lineWidth=2.5;g.beginPath();g.arc(x,y,p.to.radius+5,0,7);g.stroke();g.restore()}}}
 if(flag){if(st.tick>flag.until||(st.tick>flag.until-Core.SQUAD_TUNING.rushSeconds*RATE+3&&!rushing().length))flag=null;else{g.strokeStyle='#f0653a';g.lineWidth=2.5;g.beginPath();g.moveTo(flag.x,flag.y);g.lineTo(flag.x,flag.y-30);g.stroke();g.fillStyle='#f0653a';g.beginPath();g.moveTo(flag.x,flag.y-30);g.lineTo(flag.x+18,flag.y-24);g.lineTo(flag.x,flag.y-17);g.fill()}}
 for(const u of picked){g.strokeStyle='#f7f1de';g.lineWidth=1.8;g.beginPath();g.ellipse(u.pos_x,u.pos_y+u.radius*.5,u.radius*1.25,u.radius*.62,0,0,7);g.stroke();const p=postOf(u.name);if(p&&Math.hypot(u.pos_x-p.x,u.pos_y-p.y)>8){g.setLineDash([3,4]);g.lineWidth=1.2;g.beginPath();g.moveTo(u.pos_x,u.pos_y);g.lineTo(p.x,p.y);g.stroke();g.setLineDash([]);g.beginPath();g.ellipse(p.x,p.y,9,5,0,0,7);g.stroke()}}
 const held=holders();for(const t of spec.field.towers||[])drawTower(t,units().find(u=>held.get(u.name)===t));
 for(const u of units().filter(u=>alive(u)||u.parts||!u.team&&!lead()).sort((a,b)=>a.pos_y-b.pos_y)){const k=seen(u),p=prev.get(u.name),x=p?p[0]+(u.pos_x-p[0])*mix:u.pos_x,y=p?p[1]+(u.pos_y-p[1])*mix:u.pos_y,l=look(u);
  if(lead()&&(x<cam.x-30||x>cam.x+W+30||y<cam.y-30||y>cam.y+H+50))continue;
  if(lead()&&alive(u)&&(st.posts?.[u.name]?.squad||u.name==='hero')){const run=st.posts?.[u.name]?.squad?.strayed;g.strokeStyle=run?'#ffffffaa':u.name==='hero'?'#fff3b0':'#ffb347';g.lineWidth=u.name==='hero'?2.5:1.6;g.beginPath();g.ellipse(x,y+u.radius*.5,u.radius*1.25,u.radius*.65,0,0,7);g.stroke()}
  if(alive(u)&&(u.officer||0)>0&&!u.parts){const c=u.team?'#a3263a':'#2f62a8';g.strokeStyle='#3b2a1c';g.lineWidth=2;g.beginPath();g.moveTo(x-u.radius,y+4);g.lineTo(x-u.radius,y-44);g.stroke();g.fillStyle=c;g.fillRect(x-u.radius,y-44,u.name==='general'?22:14,u.name==='general'?26:20);g.fillStyle='#f3e6bd';g.beginPath();g.arc(x-u.radius+(u.name==='general'?11:7),y-(u.name==='general'?31:34),u.name==='general'?6:4,0,7);g.fill()}
  if(u.parts){tank(u,x,y,now);continue}
  if(!alive(u)){g.save();g.globalAlpha=.75;g.translate(x,y);g.rotate(1.5);g.fillStyle=(looks[k]||['#555'])[0];g.beginPath();g.ellipse(0,0,u.radius*.6,u.radius,0,0,7);g.fill();g.restore();continue}
  if(k==='catapult'||k==='ballista'||k==='mortar'){engine(u,x,y,k);continue}
  if(u.siege)siegeRing(u,x,y,now);
  person(Object.assign(l,{r:u.radius,kind:k,team:u.team,hp:u.hp,max:u.max_hp,hurt:l.hurt??-99,face:(u.face_x??1)<0?-1:1,k:{role:(k==='hero'&&u.attack_range>60)||k==='bow'||k==='bow2'||k==='archer'?'ranged':k==='healer'?'healer':'melee'}}),x,held.has(u.name)?y-LIFT:y,now);if(party())marks(u,x,y,now)}
 for(const b of st.pending||[]){if(b.fan)continue;const t=Math.min(1,(st.tick+mix-b.startTick)/(b.impactTick-b.startTick)),flat=!st.units[b.unit]?.weapons?.find(w=>w.id===b.weapon)?.arcing,D=Math.hypot(b.x-b.fromX,b.y-b.fromY)||1,o=flat?Math.min(D,54):0,q=(o+(D-o)*t)/D,x=b.fromX+(b.x-b.fromX)*q,y=b.fromY+(b.y-b.fromY)*q,up=flat?0:Math.sin(t*Math.PI);if(flat){const k=Math.max(o/D,q-.12);g.strokeStyle='#fff3b088';g.lineWidth=4;g.beginPath();g.moveTo(b.fromX+(b.x-b.fromX)*k,b.fromY+(b.y-b.fromY)*k);g.lineTo(x,y);g.stroke()}g.fillStyle='#2b2b2e';g.beginPath();g.arc(x,y-up*70,5+up*3,0,7);g.fill()}
 if(stick&&musou()){const q=cv.getBoundingClientRect(),X=(stick.x0-q.left)/scale+cam.x,Y=(stick.y0-q.top)/scale+cam.y;g.strokeStyle='#ffffff88';g.lineWidth=2;g.beginPath();g.arc(X,Y,30,0,7);g.stroke();g.fillStyle='#ffffff88';g.beginPath();g.arc((stick.x-q.left)/scale+cam.x,(stick.y-q.top)/scale+cam.y,12,0,7);g.fill()}
 g.lineCap='round';for(const f of fx){const t=f.t/f.d;if(f.k==='arrow'){const x=f.x+(f.x2-f.x)*t,y=f.y+(f.y2-f.y)*t-(f.big?0:Math.sin(t*3.14)*9),a=Math.atan2(f.y2-f.y,f.x2-f.x),n=f.big?16:9;g.strokeStyle=f.team?'#3a2433':'#fffbe8';g.lineWidth=f.big?3:1.6;g.beginPath();g.moveTo(x,y);g.lineTo(x-Math.cos(a)*n,y-Math.sin(a)*n);g.stroke()}
  else if(f.k==='slash'){g.strokeStyle=`rgba(255,250,225,${.9*(1-t)})`;g.lineWidth=4;g.beginPath();g.arc(f.x,f.y,f.r*.85,f.a-1.6+t*1.6,f.a+t*1.6);g.stroke()}
  else if(f.k==='blast'){g.fillStyle=f.own?`rgba(255,236,150,${.6*(1-t)})`:`rgba(255,196,90,${.7*(1-t)})`;shape(f,f.r*(f.fan&&!f.own?1:Math.sqrt(t)));g.fill();g.strokeStyle=`rgba(90,50,30,${1-t})`;g.lineWidth=5*(1-t)+1;g.stroke()}
  else if(f.k==='puff'){g.fillStyle=`rgba(247,241,222,${.7*(1-t)})`;const r=9*(.5+t*.6);for(let i=0;i<4;i++){g.beginPath();g.arc(f.x+Math.cos(i*1.6)*r*.7,f.y+Math.sin(i*1.6)*r*.5-t*6,r*.45,0,7);g.fill()}}
  else if(f.k==='call'){g.strokeStyle=`rgba(255,179,71,${1-t})`;g.lineWidth=4;g.beginPath();g.arc(f.x,f.y,14+t*Core.SQUAD_TUNING.callReach,0,7);g.stroke()}
  else if(f.k==='clash'){g.strokeStyle=`rgba(255,250,225,${1-t})`;g.lineWidth=2.5;g.beginPath();for(let i=0;i<6;i++){const a=i*1.05,q=5+t*8;g.moveTo(f.x+Math.cos(a)*q,f.y+Math.sin(a)*q);g.lineTo(f.x+Math.cos(a)*(q+7),f.y+Math.sin(a)*(q+7))}g.stroke()}
  else if(f.k==='word'){g.globalAlpha=Math.min(1,2*(1-t));g.font='700 12px sans-serif';g.textAlign='center';g.strokeStyle='#0b2229';g.lineWidth=3;g.strokeText(f.w,f.x,f.y-t*12);g.fillStyle=f.c;g.fillText(f.w,f.x,f.y-t*12);g.globalAlpha=1}
  else if(f.k==='heal'){g.fillStyle=`rgba(200,245,150,${1-t})`;g.fillRect(f.x-1.5,f.y-24-t*10,3,9);g.fillRect(f.x-4.5,f.y-21-t*10,9,3)}
  else{g.strokeStyle=f.c;g.globalAlpha=1-t;g.lineWidth=2;g.beginPath();g.ellipse(f.x,f.y,6+t*14,3+t*7,0,0,7);g.stroke();g.globalAlpha=1}}
 if(lead())chart()}
// 右上の小さな地図と、画面の外にいる敵大将の向き
function chart(){const m=74/MW,mh=MH*m,x0=W-74-8,y0=44,v=(x,y)=>[x0+x*m,y0+y*m];g.setTransform(cv.width/W,0,0,cv.height/H,0,0);g.fillStyle='#0b2229b8';g.fillRect(x0-3,y0-3,80,mh+6);
 for(const u of units())if(alive(u)){const[a,b]=v(u.pos_x,u.pos_y),own=st.posts?.[u.name]?.squad,big=u.officer||u.name==='hero';g.fillStyle=u.name==='hero'?'#fff':own?'#ffb347':u.team?'#ff6b57':'#7fb4ff';const z=big?4:1.8;g.fillRect(a-z/2,b-z/2,z,z)}
 g.strokeStyle='#f7f1de88';g.lineWidth=1;g.strokeRect(x0+cam.x*m,y0+cam.y*m,W*m,H*m);
 const e=quarry(),x=e.pos_x-cam.x,y=e.pos_y-cam.y;if(alive(e)&&(x<0||y<0||x>W||y>H)){const X=Math.max(18,Math.min(W-100,x)),Y=Math.max(54,Math.min(H-18,y)),a=Math.atan2(y-Y,x-X);g.save();g.translate(X,Y);g.rotate(a);g.fillStyle='#ff6b57';g.strokeStyle='#0b2229';g.lineWidth=2;g.beginPath();g.moveTo(11,0);g.lineTo(-7,-8);g.lineTo(-3,0);g.lineTo(-7,8);g.closePath();g.stroke();g.fill();g.restore();g.fillStyle='#fff';g.font='700 12px sans-serif';g.textAlign='center';g.strokeStyle='#0b2229';g.lineWidth=3;g.strokeText(NAMES[e.name],X,Y+22);g.fillText(NAMES[e.name],X,Y+22)}}
function loop(now){const dt=Math.min(.1,(now-last)/1000||0);last=now;const run=started&&!paused&&!outcome;if(run){tempo+=((musou()&&!lead()&&slow&&byHand&&running()?.35:1)-tempo)*Math.min(1,dt*14);acc+=dt*(musou()?tempo:speed);let n=0;while(acc>=DT&&n++<10&&!outcome){step();acc-=DT;if(paused)break}if(n>=10||paused)acc=0;if(outcome)setTimeout(finish,700)}
 if(!paused){for(const f of fx)f.t+=dt;fx=fx.filter(f=>f.t<f.d)}if(hintUntil&&now>hintUntil){hintUntil=0;$('hint').textContent=''}draw(now,run?Math.min(1,acc/DT):1);stat();requestAnimationFrame(loop)}
load('party');const ro=new ResizeObserver(size);ro.observe($('field'));requestAnimationFrame(loop);window.__demo={get st(){return st},get events(){return events},get spec(){return spec},get outcome(){return outcome}};
}
