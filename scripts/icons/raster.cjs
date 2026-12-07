// Rasterize the jobs written by build.py (argv[2] = output dir) and pack icon.ico.
const sharp=require('sharp');const fs=require('fs');const path=require('path');
const O=process.argv[2];const jobs=JSON.parse(fs.readFileSync(O+'/jobs.json'));
(async()=>{
 for(const [svg,px,out] of jobs){const dst=path.join(O,out);fs.mkdirSync(path.dirname(dst),{recursive:true});
  let img=sharp(svg,{density:72*px*4/1024}).resize(px,px,{kernel:'lanczos3'});
  if(out.startsWith('ios-')) img=img.flatten({background:'#0A0912'}).removeAlpha();
  await img.png().toFile(dst);}
 const sizes=[16,24,32,48,64,128,256];const bufs=sizes.map(s=>fs.readFileSync(`${O}/ico/${s}.png`));
 const head=Buffer.alloc(6+16*sizes.length);head.writeUInt16LE(0,0);head.writeUInt16LE(1,2);head.writeUInt16LE(sizes.length,4);
 let off=head.length;sizes.forEach((s,i)=>{const e=6+16*i;head.writeUInt8(s>=256?0:s,e);head.writeUInt8(s>=256?0:s,e+1);head.writeUInt16LE(1,e+4);head.writeUInt16LE(32,e+6);head.writeUInt32LE(bufs[i].length,e+8);head.writeUInt32LE(off,e+12);off+=bufs[i].length;});
 fs.writeFileSync(O+'/icon.ico',Buffer.concat([head,...bufs]));
})().catch(e=>{console.error(e);process.exit(1)});
