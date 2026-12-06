/**
 * The street map, as a small web page: MapLibre GL (open source) drawing
 * OpenFreeMap tiles (OpenStreetMap data; free, no key), tinted to the app's
 * graphite canvas when the style loads, with AWS Terrain Tiles (open data) for
 * 3D and elevation. Every line on it is local GeoJSON, so it still draws when
 * the tiles are slow.
 *
 * The app talks to the page through `window.fc.batch([[name, args], …])`
 * (several updates in one call, at most once a second while recording) and the
 * page answers with "ready", "fail:<why>" (then "error"), "warn:<why>" (the map
 * works but something is missing, e.g. tiles), "log:…" lines and JSON events:
 *   {t:'tap', p}            a tap on the map (planner)
 *   {t:'drag', i, p}        a waypoint was dragged (planner)
 *   {t:'moved'}             you panned away while it was following you
 *   {t:'replay', f, …}      3D replay progress (0–1), `done` at the end
 *   {t:'elev', id, v}       elevations in metres for the points asked for
 *   {t:'center', id, p, z, m, v}  the point under the middle of the clear area
 *                           (inside the padding), the zoom, metres per pixel
 *                           there and the clear area's shorter side in pixels
 */
import { MAP_SOURCES } from '@fitcraft/shared';

export type LngLat = [number, number];
export type CameraMode = 'fit' | 'follow' | 'free';
export type MapPadding = number | { top: number; right: number; bottom: number; left: number };

/** What the page needs before it starts; everything else arrives through `fc.batch`. */
export interface MapInit {
  /** Where to start; null starts on a quiet view of the world. */
  center: LngLat | null;
  zoom: number;
  camera: CameraMode;
  /** The route colour (apricot: movement). */
  color: string;
  /** Start and finish dots on the route. */
  markers: boolean;
  background: string;
  /** Animate camera moves (off with Reduce Motion). */
  motion: boolean;
  /** The "you are here" halo breathes (only on screens that are not recording). */
  pulse: boolean;
  /** Report taps (the route planner). */
  tap: boolean;
  /** Allow rotating and tilting by hand (3D views). */
  rotate: boolean;
  padding: MapPadding;
  /** Zoom while following you. */
  followZoom: number;
  /** A calm backdrop: darker, desaturated, labels dimmed (nothing of yours on it yet). */
  quiet: boolean;
}

/** One update for the page: a function name on `window.fc` and its arguments. */
export type MapCommand = [string, unknown[]];

/** The colours the page draws with (the app's tones; text stays white and grey). */
const INK = { here: '#8DBBFF', light: '#EEF3F9', canvas: '#141519', heatCore: '#FFD9C6', guide: '#EEF3F9' };

/** MapLibre from public CDNs, tried in order, so one slow or blocked CDN never blanks the map. */
const MAPLIBRE_CDNS = [
  'https://unpkg.com/maplibre-gl@4.7.1/dist',
  'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist',
  'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1',
];

/**
 * Elevation from AWS Terrain Tiles (terrarium PNGs: metres = R·256 + G + B/256 − 32768).
 * Shared by the map page and the tiny terrain page (no MapLibre needed).
 */
const ELEVATION_JS = `
var DEM=${JSON.stringify(MAP_SOURCES.terrain.url)};
function tileOf(p,z){var n=Math.pow(2,z),x=(p[0]+180)/360*n,la=p[1]*Math.PI/180,y=(1-Math.log(Math.tan(la)+1/Math.cos(la))/Math.PI)/2*n;
  var tx=Math.floor(x),ty=Math.floor(y);return{x:((tx%n)+n)%n,y:Math.max(0,Math.min(n-1,ty)),px:Math.min(255,Math.floor((x-tx)*256)),py:Math.min(255,Math.max(0,Math.floor((y-ty)*256)))}}
function elevation(id,pts){
  if(!pts||!pts.length){post({t:'elev',id:id,v:[]});return}
  var z=13,tiles,n;
  for(;;){tiles={};n=0;for(var i=0;i<pts.length;i++){var t=tileOf(pts[i],z),k=t.x+'/'+t.y;if(!tiles[k]){tiles[k]=t;n++}}if(n<=30||z<=8)break;z--}
  var keys=Object.keys(tiles),data={},left=keys.length;
  function done(){if(--left>0)return;
    post({t:'elev',id:id,v:pts.map(function(p){var t=tileOf(p,z),d=data[t.x+'/'+t.y];if(!d)return null;var j=(t.py*256+t.px)*4;
      return Math.round((d[j]*256+d[j+1]+d[j+2]/256-32768)*10)/10})})}
  keys.forEach(function(k){var img=new Image();img.crossOrigin='anonymous';
    img.onload=function(){try{var cv=document.createElement('canvas');cv.width=256;cv.height=256;var cx=cv.getContext('2d');cx.drawImage(img,0,0);data[k]=cx.getImageData(0,0,256,256).data}catch(e){post('log:terrain '+e.message)}done()};
    img.onerror=function(){post('log:terrain tile failed '+k);done()};
    img.src=DEM.replace('{z}',z).replace('{x}',tiles[k].x).replace('{y}',tiles[k].y)});
}`;

// In the app the bridge is ReactNativeWebView.postMessage(message): ONE argument. On Android it is a Java
// interface matched by argument count, so a second argument throws and nothing would ever reach the app.
// The web build's iframe needs window.parent.postMessage(message, origin).
const POST_JS = `function post(m){try{var s=typeof m==='string'?m:JSON.stringify(m);if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(s);else window.parent.postMessage(s,'*')}catch(e){}}
window.onerror=function(msg){post('log:script error '+msg)};`;

/** How long one CDN gets to deliver MapLibre before the next is tried, and the style before the map gives up (ms). */
const SCRIPT_TIMEOUT_MS = 8000;
const STYLE_TIMEOUT_MS = 15000;

/** A page with no map, only the terrain sampler: for elevation profiles where no map is showing. */
export function terrainHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"></head><body><script>
${POST_JS}
${ELEVATION_JS}
window.fc={batch:function(list){list.forEach(function(c){try{if(c[0]==='elevation')elevation(c[1][0],c[1][1])}catch(e){post('log:'+e.message)}})}};
post('ready');
</script></body></html>`;
}

export function mapHtml(init: MapInit): string {
  return `<!doctype html><html><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
html,body,#m{margin:0;height:100%;width:100%;background:${init.background};overflow:hidden;-webkit-tap-highlight-color:transparent}
#m{transition:filter .6s ease}
#m.quiet{filter:brightness(.7) saturate(.45)}
.km{min-width:26px;height:26px;padding:0 6px;box-sizing:border-box;border-radius:13px;background:${INK.canvas};border:1.5px solid ${init.color};
  color:${INK.light};font:600 13px/23px -apple-system,system-ui,Roboto,sans-serif;text-align:center;pointer-events:none}
.wp{width:44px;height:44px;display:flex;align-items:center;justify-content:center;cursor:grab}
.wp i{display:block;width:14px;height:14px;border-radius:50%;background:${INK.light};border:3px solid ${INK.canvas};box-shadow:0 1px 5px rgba(0,0,0,.55)}
.wp.first i{width:18px;height:18px}
.wp.last i{background:${init.color}}
</style></head><body><div id="m"></div>
<script>
${POST_JS}
${ELEVATION_JS}
var O=${JSON.stringify(init)};
var CDNS=${JSON.stringify(MAPLIBRE_CDNS)},STYLE=${JSON.stringify(MAP_SOURCES.tiles.style)};
var INK=${JSON.stringify(INK)},NONE='rgba(0,0,0,0)';
var EMPTY={type:'FeatureCollection',features:[]};
var map,S={ready:false,framed:false,pulsing:false,camera:O.camera,route:[],dashed:false,cum:null,here:null,acc:null,guide:[],heading:null,moved:false,zoomed:false,dragAt:0},pending=[];
window.fc={batch:function(list){if(!S.ready){pending=pending.concat(list);return}run(list)}};
function run(list){list.forEach(function(c){try{API[c[0]].apply(null,c[1]||[])}catch(e){post('log:'+c[0]+' '+(e&&e.message))}})}
var failed=false,tileErrors=0;
// One clear reason for the app (and the GPS details sheet), then the app shows its own drawing instead.
function fail(why){if(failed||S.ready&&why.indexOf('WebGL context')<0)return;failed=true;post('fail:'+why);post('error')}
function webgl(){try{var c=document.createElement('canvas');return !!(c.getContext('webgl2')||c.getContext('webgl')||c.getContext('experimental-webgl'))}catch(e){return false}}
var tried=[];
(function load(i){
  if(i>=CDNS.length){fail('MapLibre could not be loaded ('+tried.join('; ')+')');return}
  var host=CDNS[i].split('/')[2],done=false,s=document.createElement('script');s.src=CDNS[i]+'/maplibre-gl.js';
  var timer=setTimeout(function(){if(done)return;done=true;tried.push(host+' timed out');post('log:CDN timed out '+host);load(i+1)},${SCRIPT_TIMEOUT_MS});
  s.onload=function(){if(done)return;done=true;clearTimeout(timer);
    if(!window.maplibregl){tried.push(host+' gave no MapLibre');load(i+1);return}
    var l=document.createElement('link');l.rel='stylesheet';l.href=CDNS[i]+'/maplibre-gl.css';document.head.appendChild(l);post('log:MapLibre from '+host);start()};
  s.onerror=function(){if(done)return;done=true;clearTimeout(timer);tried.push(host+' failed');post('log:CDN failed '+host);load(i+1)};
  document.head.appendChild(s);
})(0);

function line(c){return{type:'Feature',geometry:{type:'LineString',coordinates:c&&c.length>1?c:[]},properties:{}}}
function pt(p){return p?{type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates:p},properties:{}}]}:EMPTY}
function ends(c){var f=[];if(O.markers&&c.length>1){f.push({type:'Feature',geometry:{type:'Point',coordinates:c[0]},properties:{k:'start'}});
  if(S.camera!=='follow')f.push({type:'Feature',geometry:{type:'Point',coordinates:c[c.length-1]},properties:{k:'end'}})}return{type:'FeatureCollection',features:f}}
function circle(c,r){var k=r/6378137*180/Math.PI,q=Math.cos(c[1]*Math.PI/180)||1,ring=[];
  for(var i=0;i<=48;i++){var a=i/48*2*Math.PI;ring.push([c[0]+k*Math.cos(a)/q,c[1]+k*Math.sin(a)])}
  return{type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Polygon',coordinates:[ring]},properties:{}}]}}
function r6(x){return Math.round(x*1e6)/1e6}
function hav(a,b){var R=6371008.8,d1=(b[1]-a[1])*Math.PI/180,d2=(b[0]-a[0])*Math.PI/180,
  h=Math.sin(d1/2)*Math.sin(d1/2)+Math.cos(a[1]*Math.PI/180)*Math.cos(b[1]*Math.PI/180)*Math.sin(d2/2)*Math.sin(d2/2);return 2*R*Math.asin(Math.min(1,Math.sqrt(h)))}
function bear(a,b){var l1=a[1]*Math.PI/180,l2=b[1]*Math.PI/180,dl=(b[0]-a[0])*Math.PI/180;
  return(Math.atan2(Math.sin(dl)*Math.cos(l2),Math.cos(l1)*Math.sin(l2)-Math.sin(l1)*Math.cos(l2)*Math.cos(dl))*180/Math.PI+360)%360}
function pad(extra){var p=O.padding,e=extra||0;if(typeof p==='number')return{top:p+e,right:p+e,bottom:p+e,left:p+e};
  return{top:p.top+e,right:p.right+e,bottom:p.bottom+e,left:p.left+e}}
function dur(ms){return O.motion&&S.framed?ms:0}
// The middle of the area not covered by panels (the planner's crosshair sits here), in page pixels.
function mid(){var c=map.getContainer(),P=pad(),w=c.clientWidth-P.left-P.right,h=c.clientHeight-P.top-P.bottom;
  return{x:P.left+w/2,y:P.top+h/2,v:Math.max(1,Math.min(w,h))}}
function bounds(pts){var b=new maplibregl.LngLatBounds(pts[0],pts[0]);for(var i=1;i<pts.length;i++)b.extend(pts[i]);return b}

function tint(){
  map.getStyle().layers.forEach(function(l){
    var id=l.id,p=function(k,v){try{map.setPaintProperty(id,k,v)}catch(e){}};
    if(l.type==='background')p('background-color','#17181C');
    else if(l.type==='fill'){
      if(/water/.test(id))p('fill-color','#0C0D10');
      else if(/park|wood|grass|landcover|landuse/.test(id))p('fill-color','#1A1C1F');
      else if(/building/.test(id)){p('fill-color','#1D1E23');p('fill-outline-color','#24252B')}
    }else if(l.type==='line'){
      if(/water|river|stream/.test(id))p('line-color','#0C0D10');
      else if(/motorway|trunk|highway_major|primary/.test(id))p('line-color','#33363D');
      else if(/road|street|path|track|minor|service|bridge|tunnel|secondary|tertiary|highway/.test(id))p('line-color','#272930');
      else if(/boundary|admin/.test(id))p('line-color','#30323A');
    }else if(l.type==='symbol'){
      if(/poi|transit|airport|rail|aerodrome/.test(id)){try{map.setLayoutProperty(id,'visibility','none')}catch(e){}}
      p('text-color','#8B97A8');p('text-halo-color','#141519');
    }
  });
}
function applyQuiet(){
  document.getElementById('m').className=O.quiet?'quiet':'';
  if(!S.ready)return;
  map.getStyle().layers.forEach(function(l){if(l.type==='symbol'){try{map.setPaintProperty(l.id,'text-opacity',O.quiet?0.35:1)}catch(e){}}});
}
function firstSymbol(){var ls=map.getStyle().layers;for(var i=0;i<ls.length;i++)if(ls[i].type==='symbol')return ls[i].id;return undefined}

function start(){
  if(!window.maplibregl){fail('MapLibre did not load');return}
  if(!webgl()){fail('WebGL is not available in this WebView');return}
  applyQuiet();
  try{
  map=new maplibregl.Map({container:'m',style:STYLE,attributionControl:false,center:O.center||[10,25],zoom:O.center?O.zoom:1.3,
    fadeDuration:0,maxPitch:70,dragRotate:O.rotate,pitchWithRotate:O.rotate,touchPitch:O.rotate});
  }catch(e){fail('The map could not start: '+(e&&e.message));return}
  setTimeout(function(){if(!S.ready)fail('The map style did not load in ${STYLE_TIMEOUT_MS / 1000} s (no connection to tiles.openfreemap.org?)')},${STYLE_TIMEOUT_MS});
  try{map.getCanvas().addEventListener('webglcontextlost',function(){fail('WebGL context lost')})}catch(e){}
  if(!O.rotate){map.touchZoomRotate.disableRotation();if(map.keyboard.disableRotation)map.keyboard.disableRotation()}
  map.once('style.load',setup);
  map.once('load',setup);
  map.on('dragstart',function(e){if(!e||!e.originalEvent)return;
    if(S.camera==='follow'&&!S.moved){S.moved=true;post({t:'moved'})}
    if(R.playing)pauseReplay()});
  map.on('click',function(e){if(!O.tap||Date.now()-S.dragAt<450)return;post({t:'tap',p:[r6(e.lngLat.lng),r6(e.lngLat.lat)]})});
  // A failed tile or glyph is not fatal; only a style that never arrives is.
  map.on('error',function(e){var msg=(e&&e.error&&e.error.message)||'unknown';post('log:'+msg);
    if(!S.ready){setTimeout(function(){if(!S.ready)fail('The map style failed: '+msg)},6000);return}
    if(e&&(e.tile||e.sourceId)){tileErrors++;if(tileErrors===3)post('warn:Map tiles are failing to load ('+msg+')')}});
}

function setup(){
  if(S.ready)return;S.ready=true;
  tint();applyQuiet();
  var lay={'line-cap':'round','line-join':'round'};
  map.addSource('heat',{type:'geojson',data:EMPTY});
  // Your routes as one warm glow: each line is faint, so streets you use often burn brighter.
  map.addLayer({id:'heat-glow',type:'line',source:'heat',layout:lay,paint:{'line-color':O.color,'line-opacity':0.14,
    'line-width':['interpolate',['linear'],['zoom'],4,3,10,7,15,14],'line-blur':['interpolate',['linear'],['zoom'],4,2,15,9]}});
  map.addLayer({id:'heat-core',type:'line',source:'heat',layout:lay,paint:{'line-color':INK.heatCore,'line-opacity':0.4,
    'line-width':['interpolate',['linear'],['zoom'],4,0.6,15,2.2]}});
  map.addSource('guide',{type:'geojson',data:line([])});
  map.addLayer({id:'guide',type:'line',source:'guide',layout:{'line-join':'round'},paint:{'line-color':INK.guide,'line-opacity':0.5,'line-width':4,'line-dasharray':[1.4,1.6]}});
  map.addSource('acc',{type:'geojson',data:EMPTY});
  map.addLayer({id:'acc-fill',type:'fill',source:'acc',paint:{'fill-color':INK.here,'fill-opacity':0.1}});
  map.addLayer({id:'acc-line',type:'line',source:'acc',paint:{'line-color':INK.here,'line-opacity':0.3,'line-width':1}});
  map.addSource('route',{type:'geojson',lineMetrics:true,data:line([])});
  map.addLayer({id:'route',type:'line',source:'route',layout:lay,paint:{'line-width':4.5,'line-color':O.color}});
  map.addLayer({id:'route-dash',type:'line',source:'route',layout:{'line-join':'round',visibility:'none'},paint:{'line-width':4,'line-color':O.color,'line-dasharray':[1.6,1.4]}});
  map.addLayer({id:'done',type:'line',source:'route',layout:{'line-cap':'round','line-join':'round',visibility:'none'},paint:{'line-width':5.5,'line-gradient':grad(0)}});
  map.addSource('ends',{type:'geojson',data:EMPTY});
  map.addLayer({id:'ends',type:'circle',source:'ends',paint:{'circle-radius':6,'circle-color':['match',['get','k'],'start',INK.light,O.color],
    'circle-stroke-width':3,'circle-stroke-color':['match',['get','k'],'start',INK.canvas,INK.light]}});
  map.addSource('here',{type:'geojson',data:EMPTY});
  map.addLayer({id:'here-halo',type:'circle',source:'here',paint:{'circle-radius':16,'circle-color':INK.here,'circle-opacity':0.22}});
  map.addLayer({id:'here',type:'circle',source:'here',paint:{'circle-radius':7,'circle-color':INK.light,'circle-stroke-width':3.5,'circle-stroke-color':INK.here}});
  map.addSource('at',{type:'geojson',data:EMPTY});
  map.addLayer({id:'at',type:'circle',source:'at',paint:{'circle-radius':7,'circle-color':INK.light,'circle-stroke-width':3.5,'circle-stroke-color':O.color}});
  if(O.pulse&&O.motion)pulse();
  post('ready');
  if(pending.length){var q=pending;pending=[];run(q)}
}

// The halo breathes, like a live location (never with Reduce Motion, never while recording, never off screen).
function pulse(){if(S.pulsing)return;S.pulsing=true;var t0=0;(function f(t){
  if(!O.motion||!O.pulse){S.pulsing=false;try{map.setPaintProperty('here-halo','circle-radius',16);map.setPaintProperty('here-halo','circle-opacity',0.22)}catch(e){}return}
  if(!t0)t0=t;
  try{var k=(Math.sin((t-t0)/450)+1)/2;map.setPaintProperty('here-halo','circle-radius',13+12*k);map.setPaintProperty('here-halo','circle-opacity',0.3-0.2*k)}catch(e){}
  requestAnimationFrame(f)})(0)}

function frame(animate){
  var d=animate?dur(600):0;
  if(S.camera==='free')return;
  if(S.camera==='follow'){
    if(S.moved)return;
    var p=S.here||(S.route.length?S.route[S.route.length-1]:null);if(!p)return;
    var o={center:p,bearing:S.heading==null?0:S.heading,duration:d,padding:pad()};
    if(!S.zoomed){o.zoom=O.followZoom;S.zoomed=true}
    S.framed=true;map.easeTo(o);return;
  }
  var pts=S.route.length>1?S.route:(S.guide.length>1?S.guide:null);
  if(pts){S.framed=true;fit(pts,d)}else if(S.here){S.framed=true;map.easeTo({center:S.here,zoom:15,duration:d})}
}
function fit(pts,d){
  if(pts.length===1){map.easeTo({center:pts[0],zoom:15,duration:d});return}
  map.fitBounds(bounds(pts),{padding:pad(36),duration:d,maxZoom:16,bearing:map.getBearing()});
}

var markEls=[],wpEls=[];
var API={
  route:function(c,dashed){S.route=c||[];S.dashed=!!dashed;S.cum=null;
    map.getSource('route').setData(line(S.route));
    map.setLayoutProperty('route','visibility',S.dashed?'none':'visible');
    map.setLayoutProperty('route-dash','visibility',S.dashed?'visible':'none');
    map.getSource('ends').setData(ends(S.route));
    frame(S.framed)},
  here:function(p,acc){S.here=p||null;S.acc=acc||null;
    map.getSource('here').setData(pt(S.here));
    map.getSource('acc').setData(S.here&&S.acc>4?circle(S.here,Math.min(S.acc,600)):EMPTY);
    if(S.camera==='follow'||(S.camera==='fit'&&S.route.length<2&&S.guide.length<2))frame(S.framed)},
  at:function(p){map.getSource('at').setData(pt(p))},
  guide:function(c){S.guide=c||[];map.getSource('guide').setData(line(S.guide));if(S.camera==='fit'&&S.route.length<2)frame(S.framed)},
  marks:function(list){markEls.forEach(function(m){m.remove()});
    markEls=(list||[]).map(function(k){var el=document.createElement('div');el.className='km';el.textContent=k.label;el.setAttribute('aria-hidden','true');
      return new maplibregl.Marker({element:el}).setLngLat(k.p).addTo(map)})},
  heading:function(deg){S.heading=deg;if(S.camera==='follow'&&!S.moved)frame(true);else if(deg==null)map.easeTo({bearing:0,duration:dur(400)})},
  camera:function(mode){S.camera=mode;S.moved=false;map.getSource('ends').setData(ends(S.route));frame(S.framed)},
  recenter:function(){S.moved=false;S.zoomed=false;if(S.camera==='free')S.camera='fit';frame(true)},
  center:function(p,z){if(p)map.easeTo({center:p,zoom:z==null?map.getZoom():z,duration:dur(700)});S.framed=true},
  fitTo:function(pts){if(pts&&pts.length)fit(pts,dur(600));S.framed=true},
  padding:function(p){O.padding=p},
  motion:function(on){O.motion=!!on;if(O.pulse&&O.motion)pulse()},
  pulse:function(on){O.pulse=!!on;if(O.pulse&&O.motion)pulse()},
  quiet:function(on){O.quiet=!!on;applyQuiet()},
  waypoints:function(list){wpEls.forEach(function(m){m.remove()});list=list||[];
    wpEls=list.map(function(p,i){var el=document.createElement('div');el.className='wp'+(i===0?' first':'')+(i>0&&i===list.length-1?' last':'');
      el.appendChild(document.createElement('i'));
      var m=new maplibregl.Marker({element:el,draggable:true}).setLngLat(p).addTo(map);
      m.on('dragstart',function(){S.dragAt=Date.now()});
      m.on('dragend',function(){S.dragAt=Date.now();var q=m.getLngLat();post({t:'drag',i:i,p:[r6(q.lng),r6(q.lat)]})});
      el.addEventListener('click',function(e){e.stopPropagation()});
      return m})},
  heat:function(lines){map.getSource('heat').setData({type:'FeatureCollection',features:(lines||[]).filter(function(l){return l&&l.length>1}).map(line)})},
  terrain:function(on){setTerrain(!!on)},
  replay:function(cmd,o){replay(cmd,o||{})},
  elevation:function(id,pts){elevation(id,pts)},
  // Screen-reader planning: read the point under the crosshair, put a point there, zoom around it.
  getCenter:function(id){var c=mid(),a=map.unproject([c.x,c.y]),b=map.unproject([c.x,c.y+100]);
    post({t:'center',id:id,p:[r6(a.lng),r6(a.lat)],z:Math.round(map.getZoom()*100)/100,m:hav([a.lng,a.lat],[b.lng,b.lat])/100,v:Math.round(c.v)})},
  centerAt:function(p,z,animate){if(!p)return;var c=mid(),cp=map.project(map.getCenter());
    map.easeTo({center:p,zoom:z==null?map.getZoom():z,offset:[c.x-cp.x,c.y-cp.y],duration:animate?dur(700):0});S.framed=true},
  zoomBy:function(d){var c=mid();map.easeTo({zoom:map.getZoom()+d,around:map.unproject([c.x,c.y]),duration:0});S.framed=true}
};

function setTerrain(on){
  if(on){
    if(!map.getSource('dem'))map.addSource('dem',{type:'raster-dem',tiles:[DEM],tileSize:256,encoding:'terrarium',maxzoom:14});
    if(!map.getSource('dem-hs'))map.addSource('dem-hs',{type:'raster-dem',tiles:[DEM],tileSize:256,encoding:'terrarium',maxzoom:14});
    if(!map.getLayer('hills'))map.addLayer({id:'hills',type:'hillshade',source:'dem-hs',paint:{'hillshade-shadow-color':'#000000',
      'hillshade-highlight-color':'rgba(255,255,255,0.10)','hillshade-accent-color':'rgba(0,0,0,0.25)','hillshade-exaggeration':0.5}},firstSymbol());
    try{map.setTerrain({source:'dem',exaggeration:1.4})}catch(e){post('log:terrain '+e.message)}
  }else{try{map.setTerrain(null)}catch(e){}if(map.getLayer('hills'))map.removeLayer('hills')}
}

// 3D replay: the camera flies along the route; the part already covered lights up.
var R={f:0,playing:false,last:0,dur:40000,raf:0,brg:null,sent:0,zoom:15,look:0.02};
function rcum(){if(!S.cum){S.cum=[0];for(var i=1;i<S.route.length;i++)S.cum.push(S.cum[i-1]+hav(S.route[i-1],S.route[i]))}return S.cum}
function along(f){var c=rcum(),m=Math.max(0,Math.min(1,f))*c[c.length-1],lo=0,hi=c.length-1;
  while(hi-lo>1){var mid=(lo+hi)>>1;if(c[mid]<=m)lo=mid;else hi=mid}
  var k=(m-c[lo])/((c[hi]-c[lo])||1),a=S.route[lo],b=S.route[hi];return[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k]}
function grad(f){return['step',['line-progress'],f>0?O.color:NONE,Math.max(f,0.000001),NONE]}
function setDone(f){try{map.setPaintProperty('done','line-gradient',grad(f))}catch(e){}}
function showDone(on){map.setLayoutProperty('done','visibility',on?'visible':'none');map.setPaintProperty('route','line-opacity',on?0.35:1)}
function overview(animate){
  if(S.route.length<2)return;
  var cam=map.cameraForBounds(bounds(S.route),{padding:pad(30),bearing:-20});
  if(!cam)return;
  map.easeTo({center:cam.center,zoom:Math.min(15,cam.zoom-0.35),bearing:-20,pitch:55,duration:animate&&O.motion?1500:0});
}
function stopRaf(){R.playing=false;if(R.raf)cancelAnimationFrame(R.raf);R.raf=0}
function pauseReplay(){if(!R.playing)return;stopRaf();post({t:'replay',f:R.f,paused:true})}
function replay(cmd,o){
  if(S.route.length<2)return;
  var tot=rcum()[S.cum.length-1];
  if(o.duration)R.dur=o.duration;
  R.zoom=15.4-Math.max(0,Math.min(2.4,Math.log(Math.max(1,tot/4000))/Math.LN2));
  R.look=Math.min(0.06,180/Math.max(1,tot));
  if(cmd==='still'){stopRaf();setTerrain(true);showDone(false);overview(false);return}
  if(cmd==='overview'){stopRaf();setTerrain(true);overview(true);return}
  if(cmd==='pause'){pauseReplay();return}
  if(cmd==='reset'){stopRaf();R.f=0;R.brg=null;setDone(0);API.at(null);post({t:'replay',f:0,paused:true});overview(true);return}
  if(cmd==='play'){
    setTerrain(true);if(R.f>=1){R.f=0;R.brg=null;setDone(0)}
    showDone(true);stopRaf();R.playing=true;
    var p=along(R.f),q=along(Math.min(1,R.f+R.look));if(R.brg==null)R.brg=bear(p,q);
    map.easeTo({center:p,zoom:R.zoom,pitch:62,bearing:R.brg,duration:1200});
    post({t:'replay',f:R.f,playing:true});
    setTimeout(function(){if(R.playing){R.last=performance.now();R.raf=requestAnimationFrame(step)}},1250);
  }
}
function step(now){
  if(!R.playing)return;
  var dt=Math.min(100,now-R.last);R.last=now;
  R.f=Math.min(1,R.f+dt/R.dur);
  var p=along(R.f),b=bear(p,along(Math.min(1,R.f+R.look))),diff=((b-R.brg+540)%360)-180;
  R.brg=(R.brg+diff*0.035+360)%360;
  map.jumpTo({center:p,bearing:R.brg,pitch:62,zoom:R.zoom});
  setDone(R.f);map.getSource('at').setData(pt(p));
  if(now-R.sent>250){R.sent=now;post({t:'replay',f:R.f,playing:true})}
  if(R.f>=1){stopRaf();post({t:'replay',f:1,done:true});setTimeout(function(){overview(true)},700);return}
  R.raf=requestAnimationFrame(step);
}
</script></body></html>`;
}

/** Route points as [lng, lat] pairs, as MapLibre expects. */
export function toLngLat(points: readonly { lat: number; lng: number }[]): LngLat[] {
  return points.map((p) => [p.lng, p.lat]);
}

/** Decode a stored polyline (or take raw points) into map coordinates; bad input gives none. */
export function routeCoords(polyline: string | null | undefined, points: readonly { lat: number; lng: number }[] | undefined, decode: (s: string) => { lat: number; lng: number }[]): LngLat[] {
  if (points) return toLngLat(points);
  if (!polyline) return [];
  try {
    return toLngLat(decode(polyline));
  } catch {
    return [];
  }
}

/** The point a fraction of the way along the route, by distance. */
export function pointAlong(coords: LngLat[], f: number): LngLat | null {
  if (coords.length < 2) return null;
  const seg = coords.slice(1).map((p, i) => Math.hypot(p[1] - coords[i]![1], (p[0] - coords[i]![0]) * Math.cos((p[1] * Math.PI) / 180)));
  const total = seg.reduce((a, b) => a + b, 0) || 1;
  let target = Math.max(0, Math.min(1, f)) * total;
  for (let i = 0; i < seg.length; i++) {
    if (target <= seg[i]! || i === seg.length - 1) {
      const k = seg[i] ? Math.min(1, target / seg[i]!) : 0;
      const a = coords[i]!;
      const b = coords[i + 1]!;
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    }
    target -= seg[i]!;
  }
  return null;
}
