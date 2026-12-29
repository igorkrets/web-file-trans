const paths={
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.5 2.6Q12 12 12 14m0 3h.01',
 arrow:'M3 12h18m-7-7 7 7-7 7',
 shield:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6',
 clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
 users:'M14 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 3a4 4 0 0 1 0 8m1 3q5 1 5 7',
 x:'M5 5l14 14M19 5 5 19',
 copy:'M9 9h12v12H9zM5 15H3V3h12v2',
 file:'M5 2h9l5 5v15H5zM14 2v6h5M9 13h6m-6 4h4',
 down:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5'
}
export function icon(name){
 return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>'
}
document.querySelectorAll('i').forEach(el=>el.innerHTML=icon(el.dataset.icon))
const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d')
const reduced=matchMedia('(prefers-reduced-motion:reduce)')
function paint(ms=0){
 const w=innerWidth,h=innerHeight,r=Math.min(devicePixelRatio,2)
 if(canvas.width!==Math.floor(w*r)||canvas.height!==Math.floor(h*r)){
  canvas.width=w*r;canvas.height=h*r;ctx.scale(r,r)
 }
 ctx.clearRect(0,0,w,h)
 const t=ms/4000
 for(let j=0;j<68;j++){
  const k=j/68,step=5+k*2
  ctx.fillStyle='rgba(177,247,78,'+(.09+.65*Math.pow(1-k,3))+')'
  for(let x=(ms*.018+j*41)%step;x<w;x+=step){
   const u=x/w
   const y=h*(w<640?.54:.58)+Math.min(h,950)*(.102*Math.sin(10*u-2.9+k*2.7+.3*Math.sin(t))+.062*Math.sin(16*u+1+k*2+t*.4)+.21*(k-.5))
   const s=1+Math.pow(Math.cos(j*2.3+x*.007-t),6)*1.3
   ctx.globalAlpha=w<640?.45:Math.min(1,Math.abs(u-.5)*3);ctx.fillRect(x,y,s,s)
  }
 }
}
let last=-100
function animate(ms){
 if(ms-last>48){paint(ms);last=ms}
 if(!reduced.matches)requestAnimationFrame(animate)
}
requestAnimationFrame(animate)
window.addEventListener('resize',()=>paint())
