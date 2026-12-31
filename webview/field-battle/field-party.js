/*
 * The party's tactics sheet of the practice battlefield: who goes, and for each of
 * them a list of "whom, then what" that is read from the top. Choices are kept in
 * the browser only. Used by field-battle.js.
 */
'use strict';
const PartyUI=(()=>{
const $=i=>document.getElementById(i);
const NAMES={knight:'盾のゴウ',fighter:'剣のアキ',ranger:'弓のリン',mage:'魔術のセツ',cleric:'癒しのミオ',rogue:'斥候のカゲ',imp:'小鬼',sling:'石投げ',shaman:'呪い師',guard:'鎧の兵',brute:'大鬼'};
const SHORT={knight:'ゴウ',fighter:'アキ',ranger:'リン',mage:'セツ',cleric:'ミオ',rogue:'カゲ'};
const USES={attack:['攻撃','ふつうに攻撃'],dodge:['避ける','予告の範囲から出る'],back_off:['下がる','近い敵から離れる'],
 taunt:['挑発','近くの敵を6秒引きつける'],bash:['盾打ち','ひるませ、溜めや詠唱を止める'],cleave:['なぎ払い','まわりもまとめて斬る'],crush:['鎧砕き','守りを無視する重い一撃'],
 snipe:['狙い撃ち','遠くから強い一矢'],pin:['影縫い','遠くからひるませ、溜めや詠唱を止める'],fireball:['火の玉','まとめて焼く。詠唱あり'],lance:['氷の槍','守りを無視する。詠唱あり'],
 heal:['癒し','体力を戻す'],ward:['守りの膜','傷を60まで防ぐ'],raise:['蘇生','倒れた味方を起こす。詠唱が長い'],vital:['急所突き','ひるんだ相手に2.5倍'],trip:['足払い','ひるませ、溜めや詠唱を止める'],chant:['治しの呪文','']};
const SHARE=[[.9,'9割より下'],[.75,'7割5分より下'],[.7,'7割より下'],[.6,'6割より下'],[.5,'半分より下'],[.35,'3割5分より下'],[.2,'2割より下']];
const COUNT=[[1,'1体以上'],[2,'2体以上'],[3,'3体以上'],[4,'4体以上'],[5,'5体以上']],NEAR=[[20,'すぐそば'],[35,'近い'],[40,'近い（少し広め）'],[50,'やや近い'],[80,'遠め']];
const TARGETS={foe_nearest:['敵: 一番近い'],foe_weakest:['敵: 体力が一番少ない'],foe_toughest:['敵: 一番大きい'],foe_marked:['敵: みんなが狙っている'],foe_preparing:['敵: 溜めているか詠唱中'],foe_stunned:['敵: ひるんでいる'],
 foe_healer:['敵: 癒し手'],foe_shooter:['敵: 飛び道具を持つ'],foe_armoured:['敵: 守りが硬い'],foe_frail:['敵: 後衛'],foe_cluster:['敵: 固まっている',COUNT],foe_on_frail:['敵: 味方の後衛に迫る',NEAR],foe_close:['敵: 自分のそばにいる',NEAR],
 ally_hurt:['味方: 体力が減った',SHARE],ally_beset:['味方: 囲まれている',COUNT],ally_fallen:['味方: 倒れている'],self_hurt:['自分: 体力が減った',SHARE],self_beset:['自分: 敵が寄ってきた',COUNT]};
const ROLES=Core.PARTY_ROLES,copy=x=>JSON.parse(JSON.stringify(x));
let state={party:[...Core.PARTY_DEFAULT],hard:false,plans:copy(Core.PARTY_PLANS.balanced)},who='knight',changed=()=>{},closed=()=>{},usage={};
const fits=(role,target,use)=>Core.tacticFits(target,use,Core.PARTY_SKILLS[role]);
try{const s=JSON.parse(localStorage.getItem('party-1'));if(s&&Array.isArray(s.party)&&s.party.length>3&&s.party.every(r=>ROLES.includes(r))){const ok=ROLES.every(r=>Core.tacticsProblem(Core.PARTY_SKILLS[r],s.plans?.[r])===null);if(ok)state={party:ROLES.filter(r=>s.party.includes(r)),hard:!!s.hard,plans:s.plans}}}catch{}
const save=()=>{try{localStorage.setItem('party-1',JSON.stringify(state))}catch{}};
const select=(k,i,list,now,label)=>`<select data-k="${k}" data-i="${i}" aria-label="${label}">${list.map(([v,t])=>`<option value="${v}"${String(v)===String(now)?' selected':''}>${t}</option>`).join('')}</select>`;
const useList=(role,target)=>['attack',...Core.PARTY_SKILLS[role].map(s=>s.id),'dodge','back_off'].filter(u=>target===undefined||fits(role,target,u)).map(u=>[u,USES[u][0]]);
function row(role,t,i,all){const own=t.use==='dodge',params=TARGETS[t.target][1],used=usage[role]?.[i]||0,total=Object.values(usage[role]||{}).reduce((a,b)=>a+b,0);
 return`<li class="${t.off?'off':''}"><b>${i+1}</b><div class="lines">${own?'<span class="fixed">危ない範囲にいる</span>':`<span class="pair">${select('target',i,Object.entries(TARGETS).map(([k,v])=>[k,v[0]]),t.target,`${i+1}行目の相手`)}${params?select('param',i,params,t.param??Core.TACTIC_TARGETS[t.target].param,`${i+1}行目の条件`):''}</span>`}
 <span class="pair does"><em>→</em>${select('use',i,own?useList(role):useList(role,t.target),t.use,`${i+1}行目の行動`)}<small>${USES[t.use][1]}</small></span>${total?`<span class="used"><i style="width:${Math.round(used/total*100)}%"></i><small>${(used/30).toFixed(0)}秒</small></span>`:''}</div>
 <div class="tools"><button data-do="up" data-i="${i}" aria-label="上へ"${i?'':' disabled'}>▲</button><button data-do="down" data-i="${i}" aria-label="下へ"${i<all-1?'':' disabled'}>▼</button><button data-do="off" data-i="${i}" aria-pressed="${!t.off}">${t.off?'休み':'使う'}</button><button data-do="cut" data-i="${i}" aria-label="消す">×</button></div></li>`}
function draw(){const list=state.plans[who],going=state.party.includes(who);
 $('plan').innerHTML=`<div class="row tabs">${ROLES.map(r=>`<button data-who="${r}" aria-pressed="${r===who}" class="${state.party.includes(r)?'':'rest'}">${SHORT[r]}</button>`).join('')}</div>
 <div class="head"><h2>${NAMES[who]}</h2><button data-do="go" aria-pressed="${going}">${going?'出る':'休む'}</button></div><p>上から順に見て、相手がいて、技が使える最初の行を実行します。</p>
 <ol>${list.map((t,i)=>row(who,t,i,list.length)).join('')}</ol>
 <div class="row"><button data-do="add"${list.length>=12?' disabled':''}>行を足す</button><button data-do="best">おすすめに戻す</button><button data-do="plain">攻撃だけにする</button></div>
 <div class="row"><button data-do="hard" aria-pressed="${state.hard}">敵を強くする</button><button data-do="close" class="go grow">これで戦う</button></div>`}
function edit(f){const top=$('plan').scrollTop;f(state.plans[who]);save();draw();$('plan').scrollTop=top;changed(who)}
$('plan').addEventListener('change',e=>{const{k,i}=e.target.dataset;if(!k)return;const v=e.target.value;usage={};edit(l=>{const t=l[i];if(k==='param')t.param=+v;else if(k==='use')t.use=v;else{t.target=v;delete t.param;if(!fits(who,v,t.use))t.use=useList(who,v)[0][0]}
 if(k==='use'&&t.use!=='dodge'&&!fits(who,t.target,t.use))t.target='foe_nearest'})});
$('plan').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.who){who=b.dataset.who;draw();$('plan').scrollTop=0;return}const i=+b.dataset.i,d=b.dataset.do,swap=j=>edit(l=>{[l[i],l[j]]=[l[j],l[i]]});if(d&&!['close','go','hard'].includes(d))usage={};
 if(d==='up')swap(i-1);else if(d==='down')swap(i+1);else if(d==='off')edit(l=>{if(l[i].off)delete l[i].off;else l[i].off=true});else if(d==='cut')edit(l=>l.splice(i,1));
 else if(d==='add')edit(l=>l.push({target:'foe_nearest',use:'attack'}));else if(d==='best')edit(()=>{state.plans[who]=copy(Core.PARTY_PLANS.balanced[who])});else if(d==='plain')edit(()=>{state.plans[who]=copy(Core.PARTY_PLANS.brawl[who])});
 else if(d==='hard'){state.hard=!state.hard;save();draw();changed(null)}
 else if(d==='go'){const has=state.party.includes(who);if(has&&state.party.length<=4){$('plan').querySelector('p').textContent='4人より少なくはできません。先に、ほかの人を「出る」にしてください。';return}state.party=ROLES.filter(r=>r===who?!has:state.party.includes(r));save();draw();changed(null)}
 else if(d==='close')close()});
function open(role,on){if(role)who=role;changed=on.changed;closed=on.closed;usage=on.usage||{};draw();$('plan').className='on';$('plan').scrollTop=0}
function close(){$('plan').className='';closed()}
return{NAMES,SHORT,USES,open,close,isOpen:()=>$('plan').className==='on',role:()=>who,tacticsOf:r=>state.plans[r],spec:seed=>Core.partySpec(seed,undefined,{party:state.party,tactics:state.plans,...(state.hard?{hard:true}:{})}),tag:t=>TARGETS[t.target][0]};
})();
