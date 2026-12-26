// Writes art/build/rects.json: where the page has the parts of each set, for set.py. See README.md here.
// It needs the built site and Playwright: node scripts/build-site.mjs && NODE_PATH=$(npm root -g) node art/rects.mjs
import {serve} from '../scripts/serve.mjs';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const {chromium}=createRequire(process.env.NODE_PATH ? path.join(process.env.NODE_PATH, '/') : import.meta.url)('playwright');
const here=import.meta.dirname;
const {site,server:srv}=await serve();
const b=await chromium.launch();const out={};
for(const [lay,w,h] of [['wide',1920,1080],['phone',390,844]]) for(const era of ['70','80','90','00']){
 const c=await b.newContext({viewport:{width:w,height:h},isMobile:w<800,hasTouch:w<800,reducedMotion:'reduce'});const p=await c.newPage();
 await p.route(u=>u.origin!==new URL(site).origin,r=>r.fulfill({status:200,contentType:'text/html',body:''}));
 await p.goto(site+`#${era}/MA/1`);await p.waitForFunction(()=>document.querySelectorAll('#presets button').length>1);await p.waitForTimeout(700);
 out[lay+era]=await p.evaluate(()=>{const T=document.getElementById('tv').getBoundingClientRect(),u=T.width/100,r=e=>{const q=e.getBoundingClientRect();return q.width?[+((q.left-T.left)/u).toFixed(2),+((q.top-T.top)/u).toFixed(2),+(q.width/u).toFixed(2),+(q.height/u).toFixed(2)]:null};
 const o={H:T.height/u,w:T.width};for(const s of ['.cabinet','.grille-l','.grille-r','.bezel','.tube','.chin','.panel','.brand','.display','#channelDial','#channelKnob','#volumeDial','#volumeKnob','#volume','#chDown','#chUp','#volDown','#volUp','#muteBtn','#power','#led','.speaker','.legs','.ctl-channel .cap','.ctl-volume .cap']){const e=document.querySelector(s);const v=e&&r(e);if(v)o[s]=v}
 o.presets=[...document.querySelectorAll('#presets button')].map(r);return o});await c.close()}
fs.mkdirSync(path.join(here,'build'),{recursive:true});fs.writeFileSync(path.join(here,'build/rects.json'),JSON.stringify(out));await b.close();srv.close();
