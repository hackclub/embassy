import { createRequire } from 'module';
const require = createRequire('/home/cloudglides/embassy/');
const sharp = require('sharp');
const img = await sharp('/tmp/card2.png').raw().toBuffer({ resolveWithObject: true });
const { data, info } = img;
const { width, height, channels } = info;
// backdrop is white-ish (#fff). The ticket paper is #e8dfcc (230ish). Find vertical lines.
const colCount = new Array(width).fill(0);
const colEnd = new Array(width).fill(0);
for(let x=0;x<width;x++){
  let run=0,maxRun=0;
  for(let y=0;y<height;y++){
    const b=data[(y*width+x)*channels];
    if(b<130){ run++; if(run>maxRun)maxRun=run; colCount[x]++; } else run=0;
  }
  colEnd[x]=maxRun;
}
// vertical lines = columns where a contiguous dark run spans a good portion of height
const lines=[];
let start=-1;
for(let x=0;x<width;x++){ const c=colCount[x]/(height); const m=colEnd[x]/height; if(m>0.5 && c>0.5){ if(start===-1)start=x;} else { if(start!==-1){lines.push([start,x-1]);start=-1;} } }
if(start!==-1)lines.push([start,width-1]);
console.log('W x H =', width, height);
console.log('vertical lines (x-range, covering >50% height):', JSON.stringify(lines));
